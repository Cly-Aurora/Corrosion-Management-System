"""Excel 台账导入器（三表模板）。

支持的标准模板：
  1. 《原版腐蚀回路台账》——回路编号/名称/台账编号、回路成员（含“顶部/管程”等部件位号）、
     风险评价等级、PFD 节点、腐蚀/损伤机理、IOW 工艺控制、日常/大修检查手段、
     腐蚀案例（处理合并单元格）；不导入“开停车注意事项”与回路成员“备注”列。
  2. 《设备数据》——静设备规格；换热器按台账成员的“管程/壳程”取对应侧的温压、介质、余量与绝热层。
     同时按字段规则识别筒体/封头/列管/夹套/衬里五类部件，只为存在且数据可用的部件建档，
     并为带有效名义厚度的部件生成专属 CML（重复导入不重复追加）。
  3. 《管道数据》——管道规格、上次/下次检验日期、安全状况等级。

业务边界：仅保留 GB/T 30579-2022 第 5 章腐蚀减薄类机理，开裂/材质劣化/机械损伤类在导入时剔除并记录。
若文件中没有《原版腐蚀回路台账》，退化为按《设备数据》《管道数据》直接建档。
"""
from __future__ import annotations

import copy
import io
import math
import re
from datetime import date, datetime
from decimal import Decimal
from typing import Any

import openpyxl

from .condition_review import (
    CONFLICT_FINGERPRINT_VERSION,
    PART_UNIT_FIELDS,
    UNIT_FIELDS,
    compute_input_fingerprint,
    compute_values_fingerprint,
    new_condition_review,
    project_candidate_values,
    values_equal_strict,
)
from .condition_scope import task_condition_unit_resolution
from .contact_surfaces import (
    ELIGIBLE_PART_NAMES,
    active_surfaces_for_part,
    secondary_surface_id,
    secondary_surface_label,
)
from .legacy_member_fields import RETIRED_LOOP_MEMBER_FIELDS
from .loop_metadata import derive_loop_ids as _derive_loop_ids, recompute_loop_metadata
from .part_recognition import recognize_thinning_parts
from .side_model import (
    canonical_asset_id,
    classify_side_scheme,
    part_primary_side,
    scope_sides_for_part,
    strip_side_suffix,
)
from .temperature_value import parse_temperature_prefill
from .mechanism_catalog import same_mechanism
from .workspace_compat import LegacyWorkspaceError, inspect_legacy_workspace

LEDGER_SHEET = "原版腐蚀回路台账"
EQUIPMENT_SHEET = "设备数据"
PIPING_SHEET = "管道数据"

# 不属于腐蚀减薄（GB/T 30579-2022 第 5 章）的关键词：环境开裂 / 材质劣化 / 机械损伤
NON_THINNING_KEYWORDS = (
    "开裂", "裂纹", "SCC", "HIC", "SOHIC", "氢脆", "氢致", "脆化", "脆断",
    "疲劳", "球化", "石墨化", "蠕变", "渗碳", "渗氮", "冲蚀", "磨损", "过载",
)
COMPONENT_SUFFIXES = ("顶部", "底部", "管程", "壳程", "管箱", "筒体", "封头", "入口", "出口")
MECH_SPLIT = re.compile(r"[\s，,、;；]+")

# 《设备数据》中四组「材质 + 厚度」配对列：(部件名, 材质列, 厚度列, 部件所属程别)
EQUIPMENT_PART_COLUMNS: tuple[tuple[str, str, str, str], ...] = (
    ("筒体", "材料-筒体", "名义厚度(mm)-筒体", "shell"),
    ("封头", "材料-封头", "名义厚度(mm)--封头", "shell"),
    ("列管", "材料-列管", "厚度(mm)-列管", "tube"),
    ("夹套", "材料-夹套", "厚度(mm)-夹套", "shell"),
)


# ---------------------------------------------------------------- 基础解析工具

def _text(val: Any) -> str:
    """单元格 → 规范字符串（日期转 ISO，整数型浮点去掉 .0）。"""
    if val is None:
        return ""
    if isinstance(val, datetime):
        return val.date().isoformat()
    if isinstance(val, date):
        return val.isoformat()
    if isinstance(val, float) and val.is_integer():
        return str(int(val))
    return str(val).strip()


def _norm_header(val: Any) -> str:
    return re.sub(r"\s+", "", _text(val))


def _to_float(val: Any) -> float | None:
    s = _text(val)
    if not s:
        return None
    try:
        return float(s)
    except ValueError:
        m = re.search(r"-?\d+(?:\.\d+)?", s)
        return float(m.group()) if m else None


def _unique_number(val: Any) -> float | None:
    """仅当去除空白后完整是一个有限数（允许尾随单位、不得含第二个数）时返回数值。"""
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        try:
            num = float(val)
        except (TypeError, ValueError, OverflowError):
            return None
        return num if math.isfinite(num) else None
    text = _text(val).strip()
    if not text:
        return None
    match = re.fullmatch(r"([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)(.*)", text)
    if not match:
        return None
    rest = match.group(2)
    if any(ch.isdigit() for ch in rest):
        return None
    if rest.startswith(("/", "~", "～", "±", "-")):
        return None
    try:
        num = float(match.group(1))
    except ValueError:
        return None
    return num if math.isfinite(num) else None


_LINING_NUMBER_TOKEN = re.compile(r"[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?")
_LINING_MATERIAL_PLACEHOLDERS = {"", "无", "-", "—", "/", "不适用", "n/a", "none", "null"}


def _lining_thickness_candidate(raw: Any) -> float | None:
    """衬里厚度候选：全串恰有一个正有限数；多值/范围/非法/非正/布尔一律 None。"""
    if raw is None or isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float, Decimal)):
        try:
            number = float(raw)
        except (TypeError, ValueError, OverflowError):
            return None
        return number if math.isfinite(number) and number > 0 else None
    text = _text(raw)
    if not text or text.lower() in {"nan", "infinity", "+infinity", "-infinity", "nan."}:
        return None
    tokens = _LINING_NUMBER_TOKEN.findall(text)
    if len(tokens) != 1:
        return None
    try:
        number = float(tokens[0])
    except (TypeError, ValueError, OverflowError):
        return None
    return number if math.isfinite(number) and number > 0 else None


def _lining_candidate_from_row(rec: dict[str, Any]) -> dict[str, Any]:
    """设备行级衬里候选快照；仅材料/厚度预填，存在性永远不判定。"""
    material_raw = _text(_g(rec, "材料-衬里"))
    thickness_raw = _text(_g(rec, "衬里厚度-mm"))
    material = material_raw if material_raw.strip().lower() not in _LINING_MATERIAL_PLACEHOLDERS else None
    return {
        "material": material or None,
        "thicknessMm": _lining_thickness_candidate(_g(rec, "衬里厚度-mm")),
        "sourceText": {
            "liningMaterialRaw": material_raw,
            "liningThicknessRaw": thickness_raw,
        },
    }


def _normalize_medium(val: Any) -> str | None:
    """介质保留原文语义（不按 '/' 拆分、不截断），仅压缩排版空白。"""
    text = _text(val)
    if not text:
        return None
    normalized = re.sub(r"\s+", " ", text).strip()
    return normalized or None


_INSULATION_NEGATIVE = {
    "无", "无保温", "无隔热", "无保温层", "0", "0.0", "0mm", "/", "-", "none", "None",
}


def _insulated_flag(raw_material: Any) -> bool | None:
    text = _text(raw_material)
    if not text:
        return None
    compact = re.sub(r"\s+", "", text)
    if compact in _INSULATION_NEGATIVE or compact.lower() in {"none"}:
        return False
    return True


def _pwht_flag(raw: Any) -> bool | None:
    if isinstance(raw, bool):
        return raw
    text = re.sub(r"\s+", "", _text(raw))
    if text in ("有", "已做", "是"):
        return True
    if text in ("无", "未做", "否"):
        return False
    return None


def _medium_side(rec: dict[str, Any], side: str) -> Any:
    if side == "tube":
        return _g(rec, "介质-管程")
    # 壳程介质表头可能是“介质-壳程”或“介质-壳程（按物料平衡填写…）”
    direct = _g(rec, "介质-壳程（按物料平衡填写介质组分及百分比）")
    if _text(direct):
        return direct
    for key, value in rec.items():
        if str(key).startswith("介质-壳程") and _text(value):
            return value
    return direct if direct is not None else _g(rec, "介质-壳程")


def _insulation_text_side(rec: dict[str, Any], side: str) -> str:
    ins_mat = _text(_g(rec, "绝热层材料"))
    raw_thk = _g(rec, "绝热层厚度mm")
    thk = _text(_side_value_strict(raw_thk, side)) if _text(raw_thk) else ""
    return f"{ins_mat} {thk}mm".strip() if thk else ins_mat


def _insulated_side(rec: dict[str, Any], side: str) -> bool | None:
    flag = _insulated_flag(_g(rec, "绝热层材料"))
    if flag is not None:
        return flag
    raw_thk = _g(rec, "绝热层厚度mm")
    if _text(raw_thk):
        thk = _unique_number(_side_value_strict(raw_thk, side))
        if thk is not None and thk > 0:
            return True
    return None


def _jacket_insulation_text(rec: dict[str, Any]) -> str:
    ins_mat = _text(_g(rec, "绝热层材料"))
    raw_thk = _text(_g(rec, "绝热层厚度mm"))
    return f"{ins_mat} {raw_thk}mm".strip() if raw_thk else ins_mat


def _jacket_insulated(rec: dict[str, Any]) -> bool | None:
    flag = _insulated_flag(_g(rec, "绝热层材料"))
    if flag is False:
        return False
    raw_thk = _text(_g(rec, "绝热层厚度mm"))
    compact = re.sub(r"\s+", "", raw_thk)
    # 共享绝热厚度若按壳体/管程标注，夹套无法唯一分摊 -> 待工程师填写。
    if compact and any(tag in compact for tag in ("壳", "管", "夹套")):
        return None
    if flag is True:
        return True
    if compact:
        thk = _unique_number(raw_thk)
        if thk is not None and thk > 0:
            return True
    return None
    try:
        return float(s)
    except ValueError:
        m = re.search(r"-?\d+(?:\.\d+)?", s)
        return float(m.group()) if m else None


def _norm_date(val: Any) -> str:
    """统一日期为 YYYY-MM-DD；兼容 datetime、YYYY/MM/DD、M/D/YYYY、YYYY-MM-DD。"""
    if isinstance(val, (datetime, date)):
        return _text(val)
    s = _text(val)
    if not s:
        return ""
    s = s.split(" ")[0]
    for fmt in ("%Y/%m/%d", "%Y-%m-%d", "%m/%d/%Y", "%Y.%m.%d", "%Y%m%d"):
        try:
            return datetime.strptime(s, fmt).date().isoformat()
        except ValueError:
            continue
    return s


def _side_value(val: Any, side: str | None) -> str:
    """解析“壳体0 管程3”“管24 壳18”这类复合字段；side 取 'tube' / 'shell' / None。"""
    s = _text(val)
    if not s:
        return ""
    tube = re.search(r"管(?:程)?\s*([\d.]+)", s)
    shell = re.search(r"壳(?:体|程)?\s*([\d.]+)", s)
    if not tube and not shell:
        return s
    if side == "tube" and tube:
        return tube.group(1)
    if side == "shell" and shell:
        return shell.group(1)
    # 未指定侧：优先壳侧（设备本体）
    return (shell or tube).group(1)


def _side_value_strict(val: Any, side: str | None) -> str:
    """纯本侧解析：带分侧标注而请求侧缺失时返回空，绝不回落到另一侧；无标注公共值两侧可用。"""
    s = _text(val)
    if not s:
        return ""
    tube = re.search(r"管(?:程)?\s*([\d.]+)", s)
    shell = re.search(r"壳(?:体|程)?\s*([\d.]+)", s)
    if not tube and not shell:
        return s
    if side == "tube":
        return tube.group(1) if tube else ""
    if side == "shell":
        return shell.group(1) if shell else ""
    return (shell or tube).group(1)


def _annotated_side_values(val: Any) -> dict[str, float]:
    """读取带侧别标注的复合数值（如“管24 壳18”），保留可追溯的分侧结果。"""
    s = _text(val)
    result: dict[str, float] = {}
    for key, pattern in (("tube", r"管(?:程)?\s*([\d.]+)"), ("shell", r"壳(?:体|程)?\s*([\d.]+)")):
        m = re.search(pattern, s)
        if not m:
            continue
        try:
            result[key] = float(m.group(1))
        except ValueError:
            continue
    return result


def _part_nominal_tk(val: Any, side: str | None) -> float | None:
    """部件厚度解析：兼容“管24 壳18”“6（管板）”等带中文标注文本，仅接受正数。"""
    s = _text(val)
    if not s:
        return None
    value = _to_float(_side_value(s, side))
    return value if value is not None and value > 0 else None


def _part_ca(val: Any, part_side: str) -> float | None:
    """按部件所属程别取腐蚀余量；无法解析时留空，不用其他部件的数据补齐。"""
    s = _text(val)
    if not s:
        return None
    return _unique_number(_side_value_strict(s, part_side))


def _minimum_required_thickness(nominal: float, ca: float | None) -> float:
    """最小所需壁厚估算：优先扣除腐蚀余量，异常/无余量时退回名义厚度的 90%。"""
    if ca is not None and 0 < ca < nominal:
        return round(nominal - ca, 2)
    return round(nominal * 0.9, 2)


def _base_asset_id(tag: str) -> str:
    for suf in COMPONENT_SUFFIXES:
        if tag.endswith(suf) and len(tag) > len(suf):
            return tag[: -len(suf)]
    return tag


def _side_of(tag: str) -> str | None:
    if tag.endswith("管程"):
        return "tube"
    if tag.endswith("壳程"):
        return "shell"
    return None


def _split_mechs(raw: str) -> tuple[list[str], list[str]]:
    """拆分台账机理；保留腐蚀减薄类，剔除开裂/劣化/机械损伤类。"""
    kept: list[str] = []
    excluded: list[str] = []
    for part in MECH_SPLIT.split(raw or ""):
        p = part.strip()
        if not p:
            continue
        target = excluded if any(k in p for k in NON_THINNING_KEYWORDS) else kept
        if p not in target:
            target.append(p)
    return kept, excluded


def _parse_iows(text: str) -> list[dict[str, str]]:
    """'前端灰水PH控制,及Cl-控制' → [前端灰水 pH, 前端灰水 Cl⁻ 浓度]。"""
    if not text:
        return []
    frags = [f.strip() for f in re.split(r"[,，;；、]|及|和", text) if f.strip()]
    prefix = ""
    m = re.match(r"^([\u4e00-\u9fa5]+?)(?=pH|PH|Ph|Cl|CL|温度|压力|流速|含水|露点|$)", frags[0]) if frags else None
    if m:
        prefix = m.group(1)
    result: list[dict[str, str]] = []
    for f in frags:
        core = re.sub(r"控制$", "", f).strip()
        if re.search(r"p\s*h", core, re.I):
            var, unit = f"{prefix} pH".strip(), "pH"
        elif re.search(r"cl", core, re.I):
            var, unit = f"{prefix} Cl⁻ 浓度".strip(), "mg/L"
        else:
            var, unit = core, ""
        if var and all(r["variable"] != var for r in result):
            result.append({"variable": var, "unit": unit})
    return result


def _merged_value_map(ws) -> dict[tuple[int, int], Any]:
    """把合并单元格左上角的值填充到区域内所有坐标。"""
    filled: dict[tuple[int, int], Any] = {}
    for rng in ws.merged_cells.ranges:
        v = ws.cell(rng.min_row, rng.min_col).value
        for r in range(rng.min_row, rng.max_row + 1):
            for c in range(rng.min_col, rng.max_col + 1):
                filled[(r, c)] = v
    return filled


# ---------------------------------------------------------------- 三张表的读取

def _read_ledger(ws) -> dict[str, Any] | None:
    merged = _merged_value_map(ws)

    def val(r: int, c: int) -> Any:
        v = ws.cell(r, c).value
        return merged.get((r, c), v) if v is None else v

    header_row = None
    for r in range(1, min(ws.max_row, 15) + 1):
        if any(_norm_header(val(r, c)) == "腐蚀回路编号" for c in range(1, ws.max_column + 1)):
            header_row = r
            break
    if header_row is None:
        return None
    sub_row = header_row + 1

    title, seq = "", ""
    for r in range(1, header_row):
        t = _text(val(r, 1))
        if not t:
            continue
        m = re.search(r"编号[:：]\s*(\S+)", t)
        if m:
            seq = m.group(1)
        elif not title:
            title = t

    cols: dict[str, int] = {}
    groups: dict[str, list[tuple[int, str]]] = {"daily": [], "major": [], "case": [], "risk": []}
    for c in range(1, ws.max_column + 1):
        h = _norm_header(val(header_row, c))
        sub = _norm_header(ws.cell(sub_row, c).value)
        if not h:
            continue
        if h == "腐蚀回路序号":
            cols["loopSeq"] = c
        elif h == "腐蚀回路编号":
            cols["loopId"] = c
        elif h == "腐蚀回路名称":
            cols["loopName"] = c
        elif "设备清单" in h:
            cols["tag"] = c
        elif h == "设备名称":
            cols["name"] = c
        elif h == "材质":
            cols["material"] = c
        elif "操作温度" in h:
            cols["temp"] = c
        elif h == "风险等级":
            groups["risk"].append((c, sub))
        elif "PFD" in h.upper():
            cols["pfd"] = c
        elif "损伤机理" in h or "腐蚀机理" in h:
            cols["mech"] = c
        elif "IOW" in h.upper():
            cols["iow"] = c
        elif "日常检查" in h:
            groups["daily"].append((c, sub))
        elif "大修" in h:
            groups["major"].append((c, sub))
        elif "案例" in h:
            groups["case"].append((c, sub))

    rows: list[dict[str, Any]] = []
    for r in range(sub_row + 1, ws.max_row + 1):
        tag = _text(val(r, cols["tag"])) if "tag" in cols else ""
        if not tag:
            continue

        def g(key: str) -> str:
            return _text(val(r, cols[key])) if key in cols else ""

        risk_eval, risk_matrix = "", ""
        for c, sub in groups["risk"]:
            if "评价" in sub:
                risk_eval = _text(val(r, c))
            elif "矩阵" in sub:
                risk_matrix = _text(val(r, c))
        case = {sub: _text(val(r, c)) for c, sub in groups["case"]}
        daily = [{"name": sub, "freq": _text(val(r, c))} for c, sub in groups["daily"]
                 if sub and sub not in ("...", "…") and _text(val(r, c))]
        major = [{"name": sub, "freq": _text(val(r, c))} for c, sub in groups["major"]
                 if sub and sub not in ("...", "…") and _text(val(r, c))]
        kept, excluded = _split_mechs(g("mech"))
        rows.append({
            "row": r,
            "loopId": g("loopId"),
            "loopName": g("loopName"),
            "tag": tag,
            "name": g("name"),
            "material": g("material").replace("\n", " "),
            "temp": g("temp"),
            "riskEval": risk_eval,
            "riskMatrix": risk_matrix,
            "pfd": g("pfd"),
            "mechKept": kept,
            "mechExcluded": excluded,
            "iow": g("iow"),
            "daily": daily,
            "major": major,
            "caseTime": case.get("时间", ""),
            "caseIssue": case.get("问题描述", ""),
            "caseFix": case.get("处理方案", ""),
        })
    return {"title": title, "seq": seq, "rows": rows}


def _read_table(ws, key_col: str) -> dict[str, dict[str, Any]]:
    """读取《设备数据》《管道数据》：首行为表头，按主键列建立索引（保留原始单元格值）。"""
    result: dict[str, dict[str, Any]] = {}
    headers: list[str] = []
    for i, row in enumerate(ws.iter_rows(values_only=True)):
        if i == 0:
            headers = [_norm_header(h) for h in row]
            continue
        rec = {h: row[j] for j, h in enumerate(headers) if h and j < len(row)}
        key = _text(rec.get(_norm_header(key_col)))
        if key:
            result[key] = rec
    return result


def _g(rec: dict[str, Any], col: str) -> Any:
    return rec.get(_norm_header(col))


# ---------------------------------------------------------------- 资产建档

def _lining_prefill(candidate: dict[str, Any] | None) -> dict[str, Any]:
    value = candidate if isinstance(candidate, dict) else {}
    source = value.get("sourceText") if isinstance(value.get("sourceText"), dict) else {}
    return {
        "liningPresent": None,
        "liningMaterial": value.get("material"),
        "liningThicknessMm": value.get("thicknessMm"),
        "sourceText": {
            "liningMaterialRaw": str(source.get("liningMaterialRaw") or ""),
            "liningThicknessRaw": str(source.get("liningThicknessRaw") or ""),
        },
    }


def _part_condition_prefill(
    rec: dict[str, Any],
    part: dict[str, Any],
    *,
    lining_candidate: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """按部件自身程别预填八项工况，并附加设备级衬里候选；未选择衬里存在性。"""
    part_name = str(part.get("partName") or "")
    part_side = str(part.get("side") or "shell")
    device_pwht = _pwht_flag(_g(rec, "有无焊后热处理"))
    raw_life = _unique_number(_g(rec, "设计年限"))
    design_life = raw_life if raw_life is not None and raw_life > 0 else None
    if part_name == "夹套":
        medium = _normalize_medium(_g(rec, "介质-夹套"))
        raw_temp = _text(_g(rec, "工作温度(℃)-夹套"))
        temp = parse_temperature_prefill(raw_temp)
        pressure = _unique_number(_g(rec, "工作压力(Mpa)-夹套"))
        insulated = _jacket_insulated(rec)
        insulation_text = _jacket_insulation_text(rec)
        ca_raw = _unique_number(_g(rec, "腐蚀余量(mm)"))
        ca = ca_raw if ca_raw is not None and ca_raw >= 0 else None
        material = _text(part.get("material")) or None
    else:
        side = "tube" if part_side == "tube" else "shell"
        side_label = "管程" if side == "tube" else "壳程"
        medium = _normalize_medium(_medium_side(rec, side))
        raw_temp = _text(_g(rec, f"工作温度(℃)-{side_label}"))
        temp = parse_temperature_prefill(raw_temp)
        pressure = _unique_number(_g(rec, f"工作压力(Mpa)-{side_label}"))
        insulated = _insulated_side(rec, side)
        insulation_text = _insulation_text_side(rec, side)
        part_ca = part.get("ca")
        ca = part_ca if isinstance(part_ca, (int, float)) and not isinstance(part_ca, bool) and part_ca >= 0 else None
        material = _text(part.get("material")) or None
    lining = _lining_prefill(
        lining_candidate if isinstance(lining_candidate, dict) else _lining_candidate_from_row(rec)
    )
    return {
        "material": material,
        "medium": medium,
        "operatingTemperatureC": temp,
        "operatingPressureMpa": pressure,
        "insulated": insulated,
        "pwht": device_pwht,
        "corrosionAllowanceMm": float(ca) if ca is not None else None,
        "designLifeYears": float(design_life) if design_life is not None else None,
        "sourceText": {
            "insulation": insulation_text,
            "temperatureRaw": raw_temp,
            **lining["sourceText"],
        },
        "liningPresent": None,
        "liningMaterial": lining["liningMaterial"],
        "liningThicknessMm": lining["liningThicknessMm"],
    }


def _unit_condition_prefill(spec: dict[str, Any], rec: dict[str, Any] | None) -> dict[str, Any]:
    """无 parts 的设备/管道：整资产一个单元，只取已有字段的唯一可解析值。"""
    material_raw = _text(spec.get("material"))
    material = re.sub(r"\s+", " ", material_raw).strip() or None
    medium = _normalize_medium(spec.get("medium"))
    temp = parse_temperature_prefill(spec.get("workT"))
    pressure = _unique_number(spec.get("workP"))
    insulated: bool | None = None
    if rec is not None:
        insulated = _insulated_flag(_g(rec, "绝热层材料"))
        if insulated is None:
            raw_thk = _g(rec, "绝热层厚度mm")
            if raw_thk is None:
                raw_thk = _g(rec, "绝热层厚度")
            thk = _unique_number(raw_thk)
            if thk is not None and thk > 0:
                insulated = True
    else:
        insulated = _insulated_flag(spec.get("insulation"))
    ca = _unique_number(spec.get("ca"))
    design_life = _unique_number(spec.get("designLife"))
    if design_life is not None and design_life <= 0:
        design_life = None
    pwht = spec.get("pwhtSeed")
    return {
        "material": material,
        "medium": medium,
        "operatingTemperatureC": temp,
        "operatingPressureMpa": pressure,
        "insulated": insulated,
        "pwht": pwht if isinstance(pwht, bool) else None,
        "corrosionAllowanceMm": ca if ca is not None and ca >= 0 else None,
        "designLifeYears": design_life,
        "sourceText": {
            "insulation": str(spec.get("insulation") or ""),
            "temperatureRaw": _text(spec.get("workT")),
        },
    }


def _equipment_parts_from_row(
    rec: dict[str, Any],
    asset_id: str,
    side: str | None,
    *,
    lining_candidate: dict[str, Any] | None = None,
    scheme: str | None = None,
) -> list[dict[str, Any]]:
    """按识别报告中状态为「存在」的四类部件生成独立部件。

    只有解析到正的 nominalTk 时才分配专属 CML 名称。
    不再从回路台账复制设备级 mechs；每个部件建立独立的待确定工况核认单元。
    """
    candidate = lining_candidate if isinstance(lining_candidate, dict) else _lining_candidate_from_row(rec)
    components = {
        item["partName"]: item
        for item in recognize_thinning_parts(rec)["components"]
    }
    parts: list[dict[str, Any]] = []
    ca_raw = _g(rec, "腐蚀余量(mm)")
    for part_name, material_col, thickness_col, configured_side in EQUIPMENT_PART_COLUMNS:
        component = components.get(part_name)
        if (
            component is None
            or component.get("status") != "存在"
        ):
            continue
        evidence_fields = {item["field"] for item in component["evidence"]}
        material = (
            _text(_g(rec, material_col)).replace("\n", " ").strip()
            if material_col in evidence_fields
            else ""
        )
        part_side = part_primary_side(part_name, scheme, configured_side)
        raw_tk = _g(rec, thickness_col)
        raw_tk_text = _text(raw_tk) if thickness_col in evidence_fields else ""
        nominal = _part_nominal_tk(raw_tk, side) if raw_tk_text else None
        cml_name = f"CML-{asset_id}-{part_name}" if nominal is not None else ""
        part: dict[str, Any] = {
            "id": f"{asset_id}-{part_name}",
            "assetId": asset_id,
            "partName": part_name,
            "material": material,
            "nominalTk": nominal,
            "ca": _part_ca(ca_raw, part_side),
            "side": part_side,
            "mechs": [],
            "cmlName": cml_name,
            "recognizedMechanisms": [],
            "effectiveMechanisms": [],
            "identification": {
                "status": str(component["status"]),
                "evidence": [dict(item) for item in component["evidence"]],
                "conflicts": list(component["conflicts"]),
            },
        }
        part["conditionReview"] = new_condition_review(
            _part_condition_prefill(rec, part, lining_candidate=candidate),
            include_lining=True,
        )
        if raw_tk_text:
            part["nominalTkRaw"] = raw_tk_text
        by_side = _annotated_side_values(raw_tk)
        if by_side:
            part["nominalTkBySide"] = by_side
        parts.append(part)
    return parts


def _part_cml_record(
    part: dict[str, Any],
    spec: dict[str, Any],
    loop_seq: str,
    last_date: str,
    eva_col: int,
) -> dict[str, Any]:
    nominal = float(part["nominalTk"])
    part_name = part["partName"]
    asset_id = part["assetId"]
    return {
        "name": part["cmlName"],
        "desc": f"{asset_id} {spec['short']} {part_name}专属测点（台账名义厚度）",
        "type": "壁厚",
        "drain": "",
        "renewal": _minimum_required_thickness(nominal, part.get("ca")),
        "renewalEstimated": True,
        "method": "超声测厚",
        "measuredJit": "",
        "charTk": nominal,
        "position": part_name,
        "assetId": asset_id,
        "partName": part_name,
        "conditionUnitId": part["id"],
        "maxCr": 0.10,
        "lastDate": last_date,
        "lastValue": nominal,
        "drawing": loop_seq,
        "evaRow": 1,
        "evaCol": eva_col,
        "status": "待实测",
    }


def _equipment_from_row(rec: dict[str, Any], side: str | None, loop_id: str, plant: str, process: str) -> dict[str, Any]:
    is_tube = side == "tube"
    s = "管程" if is_tube else "壳程"
    eq_type = _text(_g(rec, "设备类型"))
    sub_type = _text(_g(rec, "设备子分类"))
    shell_mat = _text(_g(rec, "材料-筒体"))
    head_mat = _text(_g(rec, "材料-封头"))
    tube_mat = _text(_g(rec, "材料-列管"))
    lining = _text(_g(rec, "材料-衬里"))
    if is_tube:
        material = " · ".join(x for x in [f"管箱/封头 {head_mat}" if head_mat else "", f"换热管 {tube_mat}" if tube_mat else ""] if x)
    else:
        mats: list[str] = []
        for m in (shell_mat, head_mat, lining):
            if m and m not in mats and not any(m in x for x in mats):
                mats.append(m)
        material = " / ".join(mats)
    nominal = _side_value(_g(rec, "名义厚度(mm)-筒体"), side)
    if is_tube and not re.search(r"管", _text(_g(rec, "名义厚度(mm)-筒体"))):
        nominal = _text(_g(rec, "名义厚度(mm)--封头")) or nominal
    ins_mat = _text(_g(rec, "绝热层材料"))
    ins_thk = _side_value(_g(rec, "绝热层厚度mm"), side)
    medium = _text(_g(rec, f"介质-{s}" if is_tube else "介质-壳程（按物料平衡填写介质组分及百分比）"))
    side_note = ""
    if _text(_g(rec, "介质-管程")):
        other = "壳程" if is_tube else "管程"
        o_med = _text(_g(rec, "介质-壳程（按物料平衡填写介质组分及百分比）")) if is_tube else _text(_g(rec, "介质-管程"))
        side_note = (f"本回路取{s}参数；{other}：{o_med[:40]} · 工作温度 {_text(_g(rec, f'工作温度(℃)-{other}'))} ℃ · "
                     f"工作压力 {_text(_g(rec, f'工作压力(Mpa)-{other}'))} MPa")
    last_insp = _norm_date(_g(rec, "上次检验日期"))
    return {
        "group": eq_type or "容器类",
        "sapType": sub_type or eq_type or "静设备",
        "short": _text(_g(rec, "设备名称")),
        "material": material,
        "start": _norm_date(_g(rec, "投用日期")),
        "sap": _text(_g(rec, "PM设备编码")) or _text(_g(rec, "设备编码")),
        "hierarchy": f"{plant} / {process} / {_text(_g(rec, '主项')) or process}",
        "description": f"{_text(_g(rec, '设备名称'))}（{sub_type or eq_type or '设备'}）",
        "reason": f"容器类别 {_text(_g(rec, '容器类别'))}" if _text(_g(rec, "容器类别")) else "",
        "critical": f"容器 {_text(_g(rec, '容器类别'))} 类" if _text(_g(rec, "容器类别")) else "",
        "manufacturer": _text(_g(rec, "制造单位")),
        "mfr": _text(_g(rec, "制造单位")),
        "partNo": _text(_g(rec, "特检院使用登记证编号")),
        "serial": _text(_g(rec, "出厂编号")),
        "supplier": _text(_g(rec, "设计单位")),
        "jurisdiction": _text(_g(rec, "上次检验单位")),
        "lastModified": f"{last_insp} · Excel 导入" if last_insp else "Excel 导入",
        "lastInspection": last_insp,
        "nextInspection": "",
        "designP": _text(_g(rec, f"设计压力(Mpa)-{s}")) or _text(_g(rec, "设计压力(Mpa)-壳程")),
        "workP": _text(_g(rec, f"工作压力(Mpa)-{s}")) or _text(_g(rec, "工作压力(Mpa)-壳程")),
        "designT": _text(_g(rec, f"设计温度(℃)-{s}")) or _text(_g(rec, "设计温度(℃)-壳程")),
        "workT": _text(_g(rec, f"工作温度(℃)-{s}")) or _text(_g(rec, "工作温度(℃)-壳程")),
        "medium": medium,
        "ca": _side_value(_g(rec, "腐蚀余量(mm)"), side),
        "insulation": f"{ins_mat} {ins_thk}mm".strip() if ins_thk else (ins_mat or "无"),
        "nominalTk": _to_float(nominal),
        "sideNote": side_note,
        "isPipe": False,
        "section": _text(_g(rec, "主项")),
        "note": _text(_g(rec, "备注")),
        "designLife": _unique_number(_g(rec, "设计年限")),
        "pwhtSeed": _pwht_flag(_g(rec, "有无焊后热处理")),
    }


def _piping_from_row(rec: dict[str, Any], plant: str, process: str) -> dict[str, Any]:
    last_insp = _norm_date(_g(rec, "上次检验日期"))
    ins_mat = _text(_g(rec, "绝热层材料"))
    ins_thk = _text(_g(rec, "绝热层厚度"))
    level = _text(_g(rec, "管道级别")) or "GC1"
    frm, to = _text(_g(rec, "起始位置")), _text(_g(rec, "终止位置"))
    return {
        "group": "工艺管道",
        "sapType": level,
        "short": _text(_g(rec, "管道名称")),
        "material": _text(_g(rec, "管子材料牌号")) or _text(_g(rec, "管道材料")),
        "start": _norm_date(_g(rec, "投用日期")),
        "sap": _text(_g(rec, "PM设备编码")),
        "hierarchy": f"{plant} / {process} / {_text(_g(rec, '主项')) or process}",
        "description": f"{_text(_g(rec, '管道名称'))}（{frm} → {to}）" if frm or to else _text(_g(rec, "管道名称")),
        "reason": f"管道级别 {level}",
        "critical": f"压力管道 {level}",
        "partNo": _text(_g(rec, "使用登记证编号")),
        "jurisdiction": _text(_g(rec, "上次全面检验检验单位名称")),
        "lastModified": f"{last_insp} · Excel 导入" if last_insp else "Excel 导入",
        "lastInspection": last_insp,
        "nextInspection": _norm_date(_g(rec, "下次检验日期")),
        "safetyGrade": _text(_g(rec, "上次全面检验安全状况等级")),
        "dn": _text(_g(rec, "管径(公称DN)（mm）")),
        "designP": _text(_g(rec, "设计压力")),
        "workP": _text(_g(rec, "最高工作压力")),
        "designT": _text(_g(rec, "设计温度")),
        "workT": _text(_g(rec, "最高工作温度")),
        "medium": _text(_g(rec, "工作介质")),
        "ca": _text(_g(rec, "腐蚀余量")),
        "insulation": f"{ins_mat} {ins_thk}mm".strip() if ins_thk else (ins_mat or "无"),
        "nominalTk": _to_float(_g(rec, "公称壁厚（mm）")),
        "sideNote": "",
        "isPipe": True,
        "section": _text(_g(rec, "主项")),
        "note": _text(_g(rec, "备注")),
        "fromTo": f"{frm} → {to}".strip(" →"),
        "designLife": None,
        "pwhtSeed": None,
    }


def _risk_rank(r: str) -> int:
    return {"Ⅰ": 1, "Ⅱ": 2, "Ⅲ": 3, "Ⅳ": 4, "Ⅴ": 5}.get(r, 0)


def _infer_thinning_mechs(material: str, insulation: str, temp_str: str, medium: str) -> list[str]:
    """无台账时的兜底推断（仅腐蚀减薄类）。"""
    mechs: list[str] = []
    if "Cl" in medium or "灰水" in medium or "304" in material or "316" in material:
        mechs.append("Cl-点蚀")
    if insulation and insulation != "无":
        mechs.append("CUI")
    t_num = _to_float(re.split(r"[/,;，]", temp_str)[0]) if temp_str else None
    if "H2S" in medium and (t_num is None or t_num >= 200):
        mechs.append("高温H2S/H2腐蚀")
    return mechs or ["均匀腐蚀"]


# ====================================================================
# 设备主档与部件级回路挂载（v3 执行口径）
# ====================================================================

def _present(value: Any) -> bool:
    if value is None:
        return False
    if isinstance(value, str):
        return bool(value.strip())
    return True


def _snapshot_value(snapshots: dict[str, Any] | None, side: str, field: str) -> Any:
    entry = (snapshots or {}).get(side, {}).get(field)
    if isinstance(entry, dict) and "value" in entry:
        return entry.get("value")
    return entry


def _equipment_side_snapshot(rec: dict[str, Any], side: str) -> dict[str, Any]:
    """纯本侧快照：只读该侧列，缺失为空，严禁用另一侧兜底。"""
    real_side = side if side in ("tube", "shell") else "shell"
    is_tube = real_side == "tube"
    label = "管程" if is_tube else "壳程"
    head_mat = _text(_g(rec, "材料-封头"))
    tube_mat = _text(_g(rec, "材料-列管"))
    shell_mat = _text(_g(rec, "材料-筒体"))
    lining = _text(_g(rec, "材料-衬里"))
    if is_tube:
        material = " · ".join(
            x
            for x in [
                f"管箱/封头 {head_mat}" if head_mat else "",
                f"换热管 {tube_mat}" if tube_mat else "",
            ]
            if x
        )
    else:
        mats: list[str] = []
        for m in (shell_mat, head_mat, lining):
            if m and m not in mats and not any(m in x for x in mats):
                mats.append(m)
        material = " / ".join(mats)
    raw_temp = _text(_g(rec, f"工作温度(℃)-{label}"))
    return {
        "material": material,
        "medium": _normalize_medium(_medium_side(rec, real_side)),
        "workT": raw_temp,
        "workP": _text(_g(rec, f"工作压力(Mpa)-{label}")),
        "designT": _text(_g(rec, f"设计温度(℃)-{label}")),
        "designP": _text(_g(rec, f"设计压力(Mpa)-{label}")),
        "ca": _side_value_strict(_g(rec, "腐蚀余量(mm)"), real_side),
        "insulation": _insulation_text_side(rec, real_side),
        "insulated": _insulated_side(rec, real_side),
        "pwht": _pwht_flag(_g(rec, "有无焊后热处理")),
        "designLife": _unique_number(_g(rec, "设计年限")),
        "lastInspection": _norm_date(_g(rec, "上次检验日期")),
        # 夹套自有专用列；随快照一起保存，供夹套部件候选使用。
        "jacketMedium": _normalize_medium(_g(rec, "介质-夹套")),
        "jacketTemp": _text(_g(rec, "工作温度(℃)-夹套")),
        "jacketPressure": _text(_g(rec, "工作压力(Mpa)-夹套")),
        "jacketInsulated": _jacket_insulated(rec),
        "jacketInsulation": _jacket_insulation_text(rec),
        "jacketCa": _unique_number(_g(rec, "腐蚀余量(mm)")),
    }


def _snapshot_entries(raw: dict[str, Any], priority: str) -> dict[str, dict[str, Any]]:
    return {
        field: {"value": value, "priority": priority}
        for field, value in raw.items()
        if _present(value)
    }


def _merge_side_snapshots(
    existing: dict[str, Any] | None,
    incoming: dict[str, tuple[dict[str, Any], str]],
    asset_id: str,
) -> tuple[dict[str, Any], list[str]]:
    """A>B>C 的逐字段合并；同级冲突保留先入非空并告警，空白永不覆盖。"""
    rank = {"A": 3, "B": 2, "C": 1}
    merged = copy.deepcopy(existing) if isinstance(existing, dict) else {}
    warnings_out: list[str] = []
    for side, (raw, priority) in incoming.items():
        bucket = merged.setdefault(side, {})
        for field, entry in _snapshot_entries(raw, priority).items():
            value, incoming_priority = entry["value"], entry["priority"]
            old = bucket.get(field)
            if not isinstance(old, dict) or "value" not in old:
                bucket[field] = entry
                continue
            old_value, old_priority = old.get("value"), str(old.get("priority") or "C")
            same = old_value == value
            if same:
                if rank.get(incoming_priority, 0) > rank.get(old_priority, 0):
                    old["priority"] = incoming_priority
                continue
            if rank.get(incoming_priority, 0) > rank.get(old_priority, 0):
                bucket[field] = entry
            elif incoming_priority == old_priority:
                warnings_out.append(
                    f"资产 {asset_id} 快照 {side}.{field} 同优先级 {priority} 来源冲突："
                    f"保留先入值 {old_value!r}，忽略 {value!r}"
                )
    return merged, warnings_out


def _snapshot_display(merged: dict[str, Any], scheme: str, field: str, default: Any = None) -> Any:
    """主档兼容摘要：管壳式固定 tube 有值优先，其次 shell；不回写快照。"""
    if scheme == "tube_shell":
        for side in ("tube", "shell"):
            value = _snapshot_value(merged, side, field)
            if _present(value):
                return value
        return default
    value = _snapshot_value(merged, "main", field)
    return value if _present(value) else default


def _part_condition_prefill_from_snapshot(
    part: dict[str, Any],
    snapshots: dict[str, Any],
    scheme: str,
    *,
    lining_candidate: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """权威侧别快照 + 部件自身字段 + 同一资产衬里候选（不按 side 分叉）。"""
    part_name = str(part.get("partName") or "")
    part_side = str(part.get("side") or "shell")
    snapshot_side = part_side if scheme == "tube_shell" and part_side in ("tube", "shell") else "main"

    def snap(field: str) -> Any:
        return _snapshot_value(snapshots, snapshot_side, field)

    design_life = snap("designLife")
    design_life_num = _unique_number(design_life)
    if design_life_num is not None and design_life_num <= 0:
        design_life_num = None
    pwht_raw = snap("pwht")
    pwht = pwht_raw if isinstance(pwht_raw, bool) else None
    material = _text(part.get("material")) or None

    if part_name == "夹套":
        medium = _normalize_medium(snap("jacketMedium"))
        raw_temp = _text(snap("jacketTemp"))
        temp = parse_temperature_prefill(raw_temp)
        pressure = _unique_number(snap("jacketPressure"))
        insulated_raw = snap("jacketInsulated")
        insulated = insulated_raw if isinstance(insulated_raw, bool) else None
        insulation_text = _text(snap("jacketInsulation"))
        ca_raw = _unique_number(snap("jacketCa"))
        ca = ca_raw if ca_raw is not None and ca_raw >= 0 else None
    else:
        medium = _normalize_medium(snap("medium"))
        raw_temp = _text(snap("workT"))
        temp = parse_temperature_prefill(raw_temp)
        pressure = _unique_number(snap("workP"))
        insulated_raw = snap("insulated")
        insulated = insulated_raw if isinstance(insulated_raw, bool) else None
        insulation_text = _text(snap("insulation"))
        part_ca = part.get("ca")
        ca = (
            float(part_ca)
            if isinstance(part_ca, (int, float))
            and not isinstance(part_ca, bool)
            and math.isfinite(float(part_ca))
            and float(part_ca) >= 0
            else None
        )
    lining = _lining_prefill(lining_candidate)
    return {
        "material": material,
        "medium": medium,
        "operatingTemperatureC": temp,
        "operatingPressureMpa": pressure,
        "insulated": insulated,
        "pwht": pwht,
        "corrosionAllowanceMm": float(ca) if ca is not None else None,
        "designLifeYears": float(design_life_num) if design_life_num is not None else None,
        "sourceText": {
            "insulation": insulation_text,
            "temperatureRaw": raw_temp,
            **lining["sourceText"],
        },
        "liningPresent": None,
        "liningMaterial": lining["liningMaterial"],
        "liningThicknessMm": lining["liningThicknessMm"],
    }


def _attach_part_scope(part: dict[str, Any], scheme: str) -> None:
    sides = scope_sides_for_part(part, {"sideScheme": scheme})
    part["scopeSides"] = sides
    if scheme == "tube_shell":
        if sides:
            part["scopeCoverageStatus"] = "eligible"
            part.pop("scopeReason", None)
        else:
            part["scopeCoverageStatus"] = "unresolved"
            part["scopeReason"] = "无明确侧别证据，覆盖范围待工程师确认"
    else:
        part["scopeCoverageStatus"] = "not_applicable"
        part.pop("scopeReason", None)


def _best_snapshot_value(snapshots: dict[str, Any], sides: tuple[str, ...], field: str) -> Any:
    rank = {"A": 3, "B": 2, "C": 1}
    best: Any = None
    best_rank = -1
    for side in sides:
        entry = (snapshots or {}).get(side, {}).get(field)
        value = entry.get("value") if isinstance(entry, dict) and "value" in entry else entry
        if not _present(value):
            continue
        priority = str(entry.get("priority") or "C") if isinstance(entry, dict) else "C"
        score = rank.get(priority, 0)
        if score > best_rank:
            best, best_rank = value, score
    return best


def build_secondary_surface(asset: dict[str, Any], part: dict[str, Any]) -> dict[str, Any]:
    """仅从第二面来源快照 + 物理部件基材 + 设备衬里候选构造独立待确定面。"""
    part_name = _text(part.get("partName")) if isinstance(part, dict) else ""
    if part_name not in ELIGIBLE_PART_NAMES:
        raise ValueError("只有列管、筒体、封头可创建第二接触面")
    aid = _text(asset.get("id")) or _text(part.get("assetId"))
    pid = _text(part.get("id")) or f"{aid}-{part_name}"
    snapshots = asset.get("sideSnapshots") if isinstance(asset.get("sideSnapshots"), dict) else {}
    scheme = _text(asset.get("sideScheme"))
    lining = _lining_prefill(asset.get("liningCandidate") if isinstance(asset.get("liningCandidate"), dict) else None)
    material = _text(part.get("material")) or None

    if part_name == "列管":
        side = "shell"
        surface_label = secondary_surface_label(part_name)
        source_side = "shell"
        medium = _normalize_medium(_snapshot_value(snapshots, source_side, "medium"))
        raw_temp = _text(_snapshot_value(snapshots, source_side, "workT"))
        temp = parse_temperature_prefill(raw_temp)
        pressure = _unique_number(_snapshot_value(snapshots, source_side, "workP"))
        insulated_raw = _snapshot_value(snapshots, source_side, "insulated")
        insulated = insulated_raw if isinstance(insulated_raw, bool) else None
        insulation_text = _text(_snapshot_value(snapshots, source_side, "insulation"))
        ca_raw = _unique_number(_snapshot_value(snapshots, source_side, "ca"))
        ca = ca_raw if ca_raw is not None and ca_raw >= 0 else None
        owner_side = "shell"
        design_raw = _snapshot_value(snapshots, owner_side, "designLife")
        pwht_raw = _snapshot_value(snapshots, owner_side, "pwht")
    else:
        side = "jacket"
        surface_label = secondary_surface_label(part_name)
        jacket_sides = ("main", "shell", "tube")
        medium = _normalize_medium(_best_snapshot_value(snapshots, jacket_sides, "jacketMedium"))
        raw_temp = _text(_best_snapshot_value(snapshots, jacket_sides, "jacketTemp"))
        temp = parse_temperature_prefill(raw_temp)
        pressure = _unique_number(_best_snapshot_value(snapshots, jacket_sides, "jacketPressure"))
        insulated_raw = _best_snapshot_value(snapshots, jacket_sides, "jacketInsulated")
        insulated = insulated_raw if isinstance(insulated_raw, bool) else None
        insulation_text = _text(_best_snapshot_value(snapshots, jacket_sides, "jacketInsulation"))
        ca_raw = _unique_number(_best_snapshot_value(snapshots, jacket_sides, "jacketCa"))
        ca = ca_raw if ca_raw is not None and ca_raw >= 0 else None
        owner_side = str(part.get("side") or "shell") if scheme == "tube_shell" else "main"
        design_raw = _best_snapshot_value(snapshots, (owner_side, "main", "shell", "tube"), "designLife")
        pwht_raw = _best_snapshot_value(snapshots, (owner_side, "main", "shell", "tube"), "pwht")
    design_num = _unique_number(design_raw)
    if design_num is not None and design_num <= 0:
        design_num = None
    pwht = pwht_raw if isinstance(pwht_raw, bool) else None
    review = new_condition_review(
        {
            "values": {
                "material": material,
                "medium": medium,
                "operatingTemperatureC": temp,
                "operatingPressureMpa": pressure,
                "insulated": insulated,
                "pwht": pwht,
                "corrosionAllowanceMm": float(ca) if ca is not None else None,
                "designLifeYears": float(design_num) if design_num is not None else None,
                "liningPresent": None,
                "liningMaterial": lining["liningMaterial"],
                "liningThicknessMm": lining["liningThicknessMm"],
            },
            "sourceText": {
                "insulation": insulation_text,
                "temperatureRaw": raw_temp,
                **lining["sourceText"],
            },
        },
        include_lining=True,
    )
    return {
        "id": secondary_surface_id(pid),
        "parentPartId": pid,
        "assetId": aid,
        "partName": part_name,
        "surfaceKey": "outer",
        "surfaceLabel": surface_label,
        "side": side,
        "isSecondarySurface": True,
        "conditionReview": review,
        "recognizedMechanisms": [],
        "effectiveMechanisms": [],
    }


def _clear_unit_recognition(unit: dict[str, Any]) -> None:
    unit.pop("recognition", None)
    unit["recognizedMechanisms"] = []
    unit["effectiveMechanisms"] = []


def _review_fingerprint(review: Any) -> str | None:
    if not isinstance(review, dict):
        return None
    fp = review.get("inputFingerprint")
    if isinstance(fp, str) and fp:
        return fp
    values = review.get("values")
    return compute_input_fingerprint(values) if isinstance(values, dict) else None


def _update_unit_review(
    unit: dict[str, Any],
    candidate_review: dict[str, Any],
    warnings: list[str],
    label: str,
) -> None:
    old = unit.get("conditionReview")
    if isinstance(old, dict) and old.get("status") == "已确认":
        # 已确认是用户历史：后续导入只检查候选差异并记录 sourceConflict。
        _mark_confirmed_source_conflict(unit, old, candidate_review, warnings, label)
        return
    if isinstance(old, dict) and old.get("status") == "待确定" and old == candidate_review:
        return
    if isinstance(old, dict):
        _clear_unit_recognition(unit)
    unit["conditionReview"] = copy.deepcopy(candidate_review)


def _mark_confirmed_source_conflict(
    unit: dict[str, Any],
    old: dict[str, Any],
    candidate_review: dict[str, Any],
    warnings: list[str],
    label: str,
) -> None:
    """已确认历史不覆盖；四类部件按衬里选择投影候选并记录完整 v2 sourceConflict。"""
    old_fp = _review_fingerprint(old)
    old_values = old.get("values") if isinstance(old.get("values"), dict) else {}
    new_values = candidate_review.get("values") if isinstance(candidate_review.get("values"), dict) else {}
    part_scope = bool(str(unit.get("partName") or "").strip())
    if part_scope:
        projected = project_candidate_values(old_values, new_values, part_scope=True)
        new_fp = compute_input_fingerprint(projected)
        changed = [
            field for field in PART_UNIT_FIELDS
            if not values_equal_strict(
                {field: old_values.get(field)},
                {field: projected.get(field)},
                part_scope=True,
            )
        ]
        if not changed:
            unit.pop("sourceConflict", None)
            return
        old_full = compute_values_fingerprint(old_values, part_scope=True)
        raw_values = copy.deepcopy(new_values)
        raw_full = compute_values_fingerprint(raw_values, part_scope=True)
        previous = unit.get("sourceConflict")
        if (
            isinstance(previous, dict)
            and previous.get("kind") == "condition"
            and previous.get("fingerprintVersion") == CONFLICT_FINGERPRINT_VERSION
            and previous.get("candidateValues") == raw_values
            and previous.get("projectedCandidateValues") == projected
            and previous.get("candidateValuesFingerprint") == raw_full
            and previous.get("existingValuesFingerprint") == old_full
            and previous.get("candidateFingerprint") == new_fp
            and previous.get("existingFingerprint") == old_fp
            and previous.get("changedFields") == changed
        ):
            conflict = previous  # 同候选、同确认重复导入：detectedAt 与对象整体保持。
        else:
            conflict = {
                "kind": "condition",
                "fingerprintVersion": CONFLICT_FINGERPRINT_VERSION,
                "candidateValues": raw_values,
                "projectedCandidateValues": projected,
                "candidateValuesFingerprint": raw_full,
                "existingValuesFingerprint": old_full,
                "candidateFingerprint": new_fp,
                "existingFingerprint": old_fp,
                "changedFields": changed,
                "detectedAt": datetime.now().astimezone().isoformat(timespec="seconds"),
                "source": "导入",
            }
        unit["sourceConflict"] = conflict
        warnings.append(
            f"{label}：权威工况候选与已确认版本不一致（差异字段：{', '.join(changed)}），"
            "已保留旧确认/识别/人工核认，仅记录 sourceConflict 待工程师复核"
        )
        return

    new_fp = _review_fingerprint(candidate_review)
    changed = [
        field for field in UNIT_FIELDS
        if not values_equal_strict(
            {field: old_values.get(field)},
            {field: new_values.get(field)},
            part_scope=False,
        )
    ]
    if (old_fp and new_fp and old_fp != new_fp) or changed:
        old_full = compute_values_fingerprint(old_values)
        new_full = compute_values_fingerprint(new_values)
        previous = unit.get("sourceConflict")
        if (
            isinstance(previous, dict)
            and previous.get("kind") == "condition"
            and previous.get("candidateFingerprint") == new_fp
            and previous.get("existingFingerprint") == old_fp
            and previous.get("candidateValuesFingerprint") == new_full
            and previous.get("existingValuesFingerprint") == old_full
        ):
            conflict = previous  # 同一冲突重复导入：连 detectedAt 一起原样保留。
        else:
            conflict = {
                "kind": "condition",
                "candidateFingerprint": new_fp,
                "existingFingerprint": old_fp,
                "candidateValuesFingerprint": new_full,
                "existingValuesFingerprint": old_full,
                "changedFields": changed,
                "detectedAt": datetime.now().astimezone().isoformat(timespec="seconds"),
                "source": "导入",
            }
        unit["sourceConflict"] = conflict
        warnings.append(
            f"{label}：权威工况候选与已确认版本不一致（差异字段：{', '.join(changed)}），"
            "已保留旧确认/识别/人工核认，仅记录 sourceConflict 待工程师复核"
        )
    else:
        unit.pop("sourceConflict", None)


def _merge_part_source_fields(target: dict[str, Any], candidate: dict[str, Any]) -> None:
    for field in (
        "assetId", "partName", "material", "nominalTk", "ca", "side", "cmlName",
        "nominalTkRaw", "nominalTkBySide", "identification",
    ):
        if field in candidate and _present(candidate[field]):
            target[field] = copy.deepcopy(candidate[field])


def _is_positive(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(float(value)) and float(value) > 0


def _pipe_cml_record(asset_id: str, spec: dict[str, Any], drawing: str, last_date: str, eva_col: int, nominal: float) -> dict[str, Any]:
    ca = _to_float(spec.get("ca"))
    return {
        "name": f"CML-{asset_id}-01",
        "desc": f"{asset_id} {spec.get('short') or asset_id} 初始测点（台账名义厚度）",
        "type": "壁厚", "drain": "",
        "renewal": _minimum_required_thickness(float(nominal), ca),
        "renewalEstimated": True,
        "method": "超声测厚", "measuredJit": "",
        "charTk": float(nominal),
        "position": "直管段",
        "assetId": asset_id,
        "conditionUnitId": asset_id,
        "maxCr": 0.10,
        "lastDate": last_date,
        "lastValue": float(nominal),
        "drawing": drawing,
        "evaRow": 1, "evaCol": eva_col,
        "status": "待实测",
    }


def _piping_main_snapshot(rec: dict[str, Any], spec: dict[str, Any]) -> dict[str, Any]:
    return {
        "material": _text(spec.get("material")),
        "medium": _normalize_medium(spec.get("medium")),
        "workT": _text(spec.get("workT")),
        "workP": _text(spec.get("workP")),
        "designT": _text(spec.get("designT")),
        "designP": _text(spec.get("designP")),
        "ca": _text(spec.get("ca")),
        "insulation": _text(spec.get("insulation")),
        "insulated": _insulated_flag(_g(rec, "绝热层材料")),
        "lastInspection": _norm_date(_g(rec, "上次检验日期")),
    }


def _read_table_with_duplicates(ws, key_col: str) -> tuple[dict[str, dict[str, Any]], list[str]]:
    result: dict[str, dict[str, Any]] = {}
    duplicates: list[str] = []
    headers: list[str] = []
    for i, row in enumerate(ws.iter_rows(values_only=True)):
        if i == 0:
            headers = [_norm_header(h) for h in row]
            continue
        rec = {h: row[j] for j, h in enumerate(headers) if h and j < len(row)}
        key = _text(rec.get(_norm_header(key_col)))
        if not key:
            continue
        if key in result:
            duplicates.append(key)
        result[key] = rec
    return result, duplicates


def expand_scope_members(
    asset: dict[str, Any],
    row: dict[str, Any],
    scope_side: str | None,
    scope_status: str,
    *,
    origin: str = "ledger",
) -> tuple[list[dict[str, Any]], list[str]]:
    """把一条台账/fallback 行按侧展开为范围成员（部件或管道/无部件资产）。"""
    asset_id = str(asset.get("id") or "")
    warnings_out: list[str] = []
    ledger_tag = str(row.get("ledgerTag") or row.get("tag") or asset_id)
    ledger_row = row.get("row") if row.get("row") is not None else row.get("ledgerRow")
    base_meta: dict[str, Any] = {
        "riskEval": row.get("riskEval", ""),
        "riskMatrix": row.get("riskMatrix", ""),
        "pfd": row.get("pfd", ""),
        "mech": " ".join(row.get("mechKept", []) or []),
        "mechExcluded": list(row.get("mechExcluded", []) or []),
        "iow": row.get("iow", ""),
        "daily": list(row.get("daily", []) or []),
        "major": list(row.get("major", []) or []),
        "caseTime": row.get("caseTime", ""),
        "caseIssue": row.get("caseIssue", ""),
        "caseFix": row.get("caseFix", ""),
        "origin": origin,
        "ledgerTag": ledger_tag,
        "ledgerRow": ledger_row,
        "dataIncomplete": False,
    }

    def common(part: dict[str, Any] | None) -> dict[str, Any]:
        material = ""
        if part is not None:
            material = _text(part.get("material"))
        material = material or row.get("material") or asset.get("material") or ""
        temp = row.get("temp") or asset.get("workT") or ""
        return {
            **copy.deepcopy(base_meta),
            "name": (
                f"{asset.get('short') or asset_id} · {part.get('partName')}"
                if part is not None
                else row.get("name") or asset.get("short") or asset_id
            ),
            "material": material,
            "temp": temp,
        }

    if asset.get("isPipe"):
        return [{
            **common(None),
            "tag": asset_id,
            "assetId": asset_id,
            "partId": "",
            "partName": "",
            "memberKind": "pipe",
            "scopeSide": None,
            "scopeLabel": "",
            "scopeStatus": "not_applicable",
        }], warnings_out

    parts = [p for p in asset.get("parts", []) or [] if isinstance(p, dict) and p.get("id")]
    if not parts:
        return [{
            **common(None),
            "tag": asset_id,
            "assetId": asset_id,
            "partId": "",
            "partName": "",
            "memberKind": "asset",
            "scopeSide": None,
            "scopeLabel": "",
            "scopeStatus": "not_applicable",
        }], warnings_out

    scheme = asset.get("sideScheme")
    selected: list[tuple[dict[str, Any], str | None, str]] = []
    if scheme == "tube_shell":
        if scope_side in ("tube", "shell"):
            for part in parts:
                if scope_side in (part.get("scopeSides") or []):
                    selected.append((part, scope_side, "resolved"))
            if not selected:
                warnings_out.append(f"{asset_id} 在 {ledger_tag} 的 {scope_side} 侧没有可挂载部件")
        else:
            for part in parts:
                if part.get("scopeSides"):
                    selected.append((part, None, scope_status))
            warnings_out.append(f"{asset_id} 台账行 {ledger_tag} 未声明有效侧别，相关部件以未声明范围列出")
    else:
        for part in parts:
            selected.append((part, None, "not_applicable"))

    members: list[dict[str, Any]] = []
    for part, side, status in selected:
        part_id = str(part["id"])
        tag = f"{part_id}@{side}" if side else part_id
        label = {"tube": "管程", "shell": "壳程"}.get(side or "", "")
        members.append({
            **common(part),
            "tag": tag,
            "assetId": asset_id,
            "partId": part_id,
            "partName": part.get("partName", ""),
            "memberKind": "part",
            "scopeSide": side,
            "scopeLabel": label,
            "scopeStatus": status,
        })
    return members, warnings_out


def _merge_physical_fields(existing: dict[str, Any], record: dict[str, Any]) -> None:
    skip = {
        "id", "loopId", "loopIds", "parts", "partRecognition", "conditionReview",
        "recognition", "recognizedMechanisms", "effectiveMechanisms", "riskEval",
        "sideScheme", "sideEvidence", "sideSnapshots", "riskMatrix", "liningCandidate",
    }
    for field, value in record.items():
        if field in skip:
            continue
        if _present(value):
            existing[field] = copy.deepcopy(value)


def _part_is_task_referenced(state: dict[str, Any], part: dict[str, Any]) -> bool:
    """唯一口径复用 canonical task resolver；全部回路、全部状态均保护。"""
    target_ids = {
        str(surface.get("id") or "")
        for surface in active_surfaces_for_part(part)
        if isinstance(surface, dict) and surface.get("id")
    }
    if not target_ids:
        return False
    loops = state.get("loops")
    if not isinstance(loops, dict):
        return False
    for loop in loops.values():
        if not isinstance(loop, dict):
            continue
        for task in loop.get("tasks", []) or []:
            if not isinstance(task, dict):
                continue
            resolution = task_condition_unit_resolution(state, task)
            if target_ids.intersection(str(uid) for uid in (resolution.get("unitIds") or [])):
                return True
    return False


def _part_has_protected_history(state: dict[str, Any], part: dict[str, Any]) -> bool:
    review = part.get("conditionReview")
    if isinstance(review, dict) and review.get("status") == "已确认":
        return True
    if isinstance(part.get("recognition"), dict):
        return True
    for key in ("recognizedMechanisms", "effectiveMechanisms"):
        values = part.get(key)
        if isinstance(values, list) and values:
            return True
    if isinstance(part.get("multiMediumReview"), dict) or isinstance(part.get("secondarySurface"), dict):
        return True
    return _part_is_task_referenced(state, part)


def import_excel_bytes(
    raw_bytes: bytes,
    target_loop_id: str = "",
    state: dict[str, Any] | None = None,
    persist: bool = True,
) -> dict[str, Any]:  # type: ignore[no-redef]
    """设备主档 + 部件级范围挂载导入。

    Stage A 全量资产/部件/CML；Stage B 台账范围（或 fallback）；最后派生 loopIds。
    """
    if state is None:
        raise ValueError("import_excel_bytes requires explicit state dict")
    ws_state = state
    legacy_report = inspect_legacy_workspace(ws_state)
    if legacy_report.get("legacy"):
        raise LegacyWorkspaceError(legacy_report)
    wb = openpyxl.load_workbook(io.BytesIO(raw_bytes), data_only=True)
    names = wb.sheetnames
    target = target_loop_id.strip().upper()
    warnings: list[str] = []

    eq_tbl, eq_raw_dupes = (
        _read_table_with_duplicates(wb[EQUIPMENT_SHEET], "设备位号") if EQUIPMENT_SHEET in names else ({}, [])
    )
    pipe_tbl, pipe_raw_dupes = (
        _read_table_with_duplicates(wb[PIPING_SHEET], "管道编号") if PIPING_SHEET in names else ({}, [])
    )
    ledger = _read_ledger(wb[LEDGER_SHEET]) if LEDGER_SHEET in names else None

    # ---- 只读预检与分类（在写入 state 前 fail-fast）
    eq_rows: list[tuple[str, dict[str, Any]]] = []
    eq_seen: dict[str, str] = {}
    canonical_dupes: list[str] = []
    for raw_key, rec in eq_tbl.items():
        raw_id = _text(_g(rec, "设备位号")) or raw_key
        aid = canonical_asset_id({"设备位号": raw_id})
        if aid in eq_seen:
            canonical_dupes.append(f"{aid}（{eq_seen[aid]} / {raw_id}）")
        else:
            eq_seen[aid] = raw_id
        eq_rows.append((aid, rec))
    pipe_rows: list[tuple[str, dict[str, Any]]] = []
    pipe_seen: set[str] = set()
    for raw_key, rec in pipe_tbl.items():
        pid = _text(_g(rec, "管道编号")) or raw_key
        if pid in pipe_seen:
            canonical_dupes.append(f"管道 {pid}")
        pipe_seen.add(pid)
        pipe_rows.append((pid, rec))
    conflicts = sorted(set(eq_seen) & pipe_seen)
    if eq_raw_dupes or pipe_raw_dupes or canonical_dupes or conflicts:
        detail = list(dict.fromkeys([*eq_raw_dupes, *pipe_raw_dupes, *canonical_dupes]))
        if conflicts:
            detail.append("设备/管道主键类型冲突：" + "、".join(conflicts))
        raise ValueError("资产主表存在重复或冲突主键，拒绝导入：" + "；".join(detail))

    classification = {
        aid: classify_side_scheme(rec) for aid, rec in eq_rows
    }
    declared_sides: dict[str, set[str]] = {}
    if ledger and ledger.get("rows"):
        for row in ledger["rows"]:
            tag_text = _text(row.get("tag"))
            base, side = strip_side_suffix(tag_text)
            if side and base in classification and classification[base]["sideScheme"] == "tube_shell":
                declared_sides.setdefault(base, set()).add(side)
    seq = ledger.get("seq", "") if ledger else ""
    plant, process = "", ""
    for rec in [rec for _, rec in eq_rows] + [rec for _, rec in pipe_rows]:
        plant = plant or _text(_g(rec, "装置"))
        process = process or _text(_g(rec, "工序"))

    # ---- 回路 → 行（台账或 fallback），仅决定成员，不决定主档存在。
    loop_rows: dict[str, list[dict[str, Any]]] = {}
    loop_names: dict[str, str] = {}
    fallback_mode = not bool(ledger and ledger.get("rows"))
    if not fallback_mode:
        for row in ledger["rows"]:
            lid = (row["loopId"] or target or "C006").upper()
            loop_rows.setdefault(lid, []).append(row)
            if row["loopName"]:
                loop_names.setdefault(lid, row["loopName"])
        if target:
            if target in loop_rows:
                loop_rows = {target: loop_rows[target]}
            elif len(loop_rows) == 1:
                only = next(iter(loop_rows))
                loop_rows = {target: loop_rows[only]}
                loop_names[target] = loop_names.get(only, "")
                warnings.append(f"台账回路编号 {only} 已按指定目标导入为 {target}")
            else:
                raise ValueError(f"台账中包含多个回路 {list(loop_rows)}，未找到指定的 {target}")
    else:
        warnings.append(f"未找到《{LEDGER_SHEET}》，按《设备数据》《管道数据》直接建档，机理为规则推断")
        if target:
            lid = target
        else:
            ids = sorted({
                _text(_g(rec, "所在腐蚀回路编号")).strip().upper()
                for _, rec in eq_rows
                if _text(_g(rec, "所在腐蚀回路编号")).strip()
            })
            lid = ids[0] if ids else "C006"
        rows: list[dict[str, Any]] = []
        for raw_key, rec in eq_tbl.items():
            loop_decl = _text(_g(rec, "所在腐蚀回路编号")).strip().upper()
            if loop_decl != lid:
                continue
            raw_id = _text(_g(rec, "设备位号")) or raw_key
            rows.append({
                "tag": raw_id,
                "ledgerTag": raw_id,
                "name": _text(_g(rec, "设备名称")),
                "fallback": True,
                "_rawId": raw_id,
            })
        if not rows and not any(_text(_g(rec, "所在腐蚀回路编号")).strip() for _, rec in eq_rows):
            warnings.append(f"设备表没有回路编号，主档全部保留；仅管道挂入 fallback 回路 {lid}")
        for raw_key, rec in pipe_tbl.items():
            pid = _text(_g(rec, "管道编号")) or raw_key
            rows.append({"tag": pid, "ledgerTag": pid, "name": _text(_g(rec, "管道名称")), "fallback": True})
        loop_rows[lid] = rows

    loops = ws_state.setdefault("loops", {})
    eq_list = ws_state.setdefault("equipment", [])
    cml_list = ws_state.setdefault("cmls", [])
    ws_state.setdefault("echs", [])
    eq_map = {e["id"]: e for e in eq_list if isinstance(e, dict) and e.get("id")}
    totals = {
        "equipmentAdded": 0,
        "pipingAdded": 0,
        "partsAdded": 0,
        "assetsUpdated": 0,
        "cmlAdded": 0,
        "iowsAdded": 0,
    }
    today = date.today().isoformat()
    new_parts_by_asset: dict[str, int] = {}

    # ---- Stage A1：设备主档（全部设备行，含未引用资产）
    for aid, rec in eq_rows:
        cls = classification[aid]
        scheme = cls["sideScheme"]
        existing = eq_map.get(aid)
        incoming: dict[str, tuple[dict[str, Any], str]] = {}
        if scheme == "tube_shell":
            for side in ("tube", "shell"):
                incoming[side] = (
                    _equipment_side_snapshot(rec, side),
                    "A" if side in declared_sides.get(aid, set()) else "B",
                )
        else:
            incoming["main"] = (_equipment_side_snapshot(rec, "main"), "B")
        merged_snapshots, snap_warnings = _merge_side_snapshots(
            (existing or {}).get("sideSnapshots"), incoming, aid
        )
        warnings.extend(snap_warnings)

        has_tube_info = any(_present(v) for v in (merged_snapshots.get("tube") or {}).values())
        display_side = "tube" if scheme == "tube_shell" and has_tube_info else "shell"
        base_spec = _equipment_from_row(rec, display_side, "", plant, process)
        raw_short = _text(_g(rec, "设备名称"))
        if scheme == "tube_shell":
            raw_short = strip_side_suffix(raw_short)[0]
        sub_type = _text(_g(rec, "设备子分类"))
        eq_type = _text(_g(rec, "设备类型"))
        base_spec["short"] = raw_short
        base_spec["description"] = f"{raw_short}（{sub_type or eq_type or '设备'}）"
        for field, raw_value in (
            ("material", _snapshot_display(merged_snapshots, scheme, "material", "")),
            ("medium", _snapshot_display(merged_snapshots, scheme, "medium", "")),
            ("workT", _snapshot_display(merged_snapshots, scheme, "workT", "")),
            ("workP", _snapshot_display(merged_snapshots, scheme, "workP", "")),
            ("designT", _snapshot_display(merged_snapshots, scheme, "designT", "")),
            ("designP", _snapshot_display(merged_snapshots, scheme, "designP", "")),
            ("ca", _snapshot_display(merged_snapshots, scheme, "ca", "")),
            ("insulation", _snapshot_display(merged_snapshots, scheme, "insulation", "无")),
        ):
            base_spec[field] = _text(raw_value)
        last_insp = _text(_snapshot_display(merged_snapshots, scheme, "lastInspection", "")) or base_spec.get("lastInspection", "")
        base_spec["lastInspection"] = last_insp
        base_spec["lastModified"] = f"{last_insp} · Excel 导入" if last_insp else "Excel 导入"
        lining_candidate = _lining_candidate_from_row(rec)
        part_recognition = recognize_thinning_parts(rec)
        candidate_parts = _equipment_parts_from_row(
            rec, aid, "tube" if scheme == "tube_shell" else None,
            lining_candidate=lining_candidate, scheme=scheme,
        )
        record = {
            "id": aid, "active": True, "status": "在役", "hemp": True, "performRbi": True,
            "spare": False, "loopId": "", "riskEval": "", "recognizedMechanisms": [],
            "effectiveMechanisms": [], **base_spec,
            "parts": [], "partRecognition": part_recognition,
            "sideScheme": scheme, "sideEvidence": cls["evidence"],
            "sideSnapshots": merged_snapshots, "liningCandidate": copy.deepcopy(lining_candidate),
        }

        old_parts = {
            p["id"]: p for p in ((existing or {}).get("parts") or [])
            if isinstance(p, dict) and p.get("id")
        }
        candidate_by_id = {p["id"]: p for p in candidate_parts}
        updated_parts: list[dict[str, Any]] = []
        new_count = 0
        for pid, candidate in candidate_by_id.items():
            if pid in old_parts:
                target = old_parts.pop(pid)
                if (
                    candidate.get("side") != target.get("side")
                    and _part_has_protected_history(ws_state, target)
                ):
                    warnings.append(
                        f"{aid}/{pid}：暂定侧别规则未自动应用，需人工决定"
                        f"（保留旧侧别 {target.get('side') or '未定'}，候选侧别 {candidate.get('side') or '未定'}）"
                    )
                    updated_parts.append(target)
                    continue
                _merge_part_source_fields(target, candidate)
            else:
                target = candidate
                new_count += 1
            snapshot_prefill = _part_condition_prefill_from_snapshot(
                candidate, merged_snapshots, scheme, lining_candidate=lining_candidate
            )
            candidate_review = new_condition_review(snapshot_prefill, include_lining=True)
            _update_unit_review(target, candidate_review, warnings, f"{aid}/{pid}")
            _attach_part_scope(target, scheme)
            updated_parts.append(target)
        # 本次识别不再列出、但已由工程师确认的部件仍属于用户历史：不得删除或让 CML 成为孤儿。
        # 仅无确认历史的旧残余（例如旧测试注入的伪部件）才随本次候选清理。
        for pid, leftover in old_parts.items():
            review = leftover.get("conditionReview")
            multi_history = (
                isinstance(leftover.get("multiMediumReview"), dict)
                or isinstance(leftover.get("secondarySurface"), dict)
            )
            if (isinstance(review, dict) and review.get("status") == "已确认") or multi_history:
                updated_parts.append(leftover)
                warnings.append(
                    f"{aid}/{pid}：本次识别未再列出该已确认/多介质历史部件，按历史保留，待工程师复核"
                )
        # 部件结构以本次识别候选为准；未在本表的其他独立资产不进入本循环，其部件与历史完整保留。
        record["parts"] = updated_parts

        if existing is None:
            eq_list.append(record)
            eq_map[aid] = record
            totals["equipmentAdded"] += 1
        else:
            _merge_physical_fields(existing, record)
            existing["sideScheme"] = scheme
            existing["sideEvidence"] = cls["evidence"]
            existing["sideSnapshots"] = merged_snapshots
            existing["liningCandidate"] = copy.deepcopy(lining_candidate)
            existing["partRecognition"] = part_recognition
            existing["parts"] = updated_parts
            for compat in ("conditionReview", "recognition"):
                existing.pop(compat, None)
            totals["assetsUpdated"] += 1
            record = existing
        totals["partsAdded"] += new_count
        new_parts_by_asset[aid] = new_count

        drawing_base = seq or f"MASTER-{aid}"
        for part in updated_parts:
            cml_name = part.get("cmlName")
            if not cml_name or not _is_positive(part.get("nominalTk")):
                continue
            existing_cml = next((c for c in cml_list if isinstance(c, dict) and c.get("name") == cml_name), None)
            if existing_cml is not None:
                # 只校正结构归属；charTk/lastValue/lastDate/maxCr/历史一律不动。
                if existing_cml.get("assetId") != aid:
                    existing_cml["assetId"] = aid
                if existing_cml.get("partName") != part["partName"]:
                    existing_cml["partName"] = part["partName"]
                if existing_cml.get("position") != part["partName"]:
                    existing_cml["position"] = part["partName"]
                if existing_cml.get("conditionUnitId") != part["id"]:
                    existing_cml["conditionUnitId"] = part["id"]
                continue
            cml = _part_cml_record(
                part, record, drawing_base,
                _text(record.get("lastInspection")) or today,
                len(cml_list) + 1,
            )
            cml_list.append(cml)
            totals["cmlAdded"] += 1

    # ---- Stage A2：管道主档（全部管道，含未引用）
    for pid, rec in pipe_rows:
        existing = eq_map.get(pid)
        spec = _piping_from_row(rec, plant, process)
        spec["nominalTk"] = _to_float(spec.get("nominalTk"))
        raw_snap = _piping_main_snapshot(rec, spec)
        merged_snapshots, snap_warnings = _merge_side_snapshots(
            (existing or {}).get("sideSnapshots"), {"main": (raw_snap, "B")}, pid
        )
        warnings.extend(snap_warnings)
        candidate_review = new_condition_review(_unit_condition_prefill(spec, rec))
        record = {
            "id": pid, "active": True, "status": "在役", "hemp": True, "performRbi": True,
            "spare": False, "loopId": "", "riskEval": "", "recognizedMechanisms": [],
            "effectiveMechanisms": [], **spec,
            "parts": [], "sideScheme": "not_applicable", "sideEvidence": [],
            "sideSnapshots": merged_snapshots, "conditionReview": candidate_review,
        }
        record.pop("partRecognition", None)
        if existing is None:
            eq_list.append(record)
            eq_map[pid] = record
            totals["pipingAdded"] += 1
        else:
            _merge_physical_fields(existing, record)
            existing["parts"] = []
            existing.pop("partRecognition", None)
            existing["sideScheme"] = "not_applicable"
            existing["sideEvidence"] = []
            existing["sideSnapshots"] = merged_snapshots
            _update_unit_review(existing, candidate_review, warnings, f"管道/{pid}")
            totals["assetsUpdated"] += 1
            record = existing
        new_parts_by_asset[pid] = 0

        drawing_base = seq or f"MASTER-{pid}"
        owned = [
            c for c in cml_list
            if isinstance(c, dict) and (
                c.get("assetId") == pid
                or c.get("name") == f"CML-{pid}-01"
                or (not c.get("assetId") and pid in f"{c.get('name','')} {c.get('desc','')}")
            )
        ]
        if owned:
            for cml in owned:
                if cml.get("assetId") != pid:
                    cml["assetId"] = pid
                if cml.get("conditionUnitId") != pid:
                    cml["conditionUnitId"] = pid
        elif _is_positive(spec.get("nominalTk")):
            cml = _pipe_cml_record(
                pid, spec, drawing_base,
                _text(spec.get("lastInspection")) or today,
                len(cml_list) + 1, float(spec["nominalTk"]),
            )
            cml_list.append(cml)
            totals["cmlAdded"] += 1

    # ---- Stage B：台账/fallback 范围成员
    report_loops: list[dict[str, Any]] = []
    all_excluded: list[str] = []
    for lid, rows in loop_rows.items():
        loop_obj = loops.get(lid) or {
            "id": lid, "description": "", "processDesc": "", "corrosion": "",
            "members": [], "iows": [], "tasks": [], "mechanisms": [],
            "effective": today, "ledger": True,
        }
        loop_obj["name"] = loop_names.get(lid) or loop_obj.get("name") or f"导入腐蚀回路 {lid}"
        loop_obj["seq"] = seq or loop_obj.get("seq") or f"IMP-{lid}"
        loop_obj["plant"] = plant or loop_obj.get("plant", "")
        loop_obj["process"] = process or loop_obj.get("process", "")
        loop_obj["source"] = (
            f"{ledger.get('title') or LEDGER_SHEET} · {seq or lid}（Excel 三表导入）"
            if ledger and not fallback_mode else f"Excel 设备/管道表导入（{lid}）"
        )
        # 统一生命周期：先移除本回路全部机器成员，保留 manual。
        members = loop_obj.setdefault("members", [])
        preserved_manual = [
            m for m in members if isinstance(m, dict) and m.get("origin") == "manual"
        ]
        members[:] = preserved_manual
        loop_excluded: list[str] = []
        iow_texts: list[str] = []
        asset_risk: dict[str, str] = {}
        imported_count = 0
        touched: set[str] = set()
        for row in rows:
            tag = _text(row.get("tag"))
            if row.get("fallback"):
                raw_id = _text(row.get("_rawId") or tag)
                aid = canonical_asset_id({"设备位号": raw_id})
                asset = eq_map.get(aid)
                if asset is not None and not asset.get("isPipe"):
                    spec_for_row = asset
                    mechs = _infer_thinning_mechs(
                        _text(asset.get("material")), _text(asset.get("insulation")),
                        _text(asset.get("workT")), _text(asset.get("medium")),
                    )
                    row = {
                        **row, "material": asset.get("material", ""), "temp": asset.get("workT", ""),
                        "riskEval": "", "pfd": "", "mechKept": mechs, "mechExcluded": [], "iow": "",
                        "daily": [], "major": [], "caseTime": "", "caseIssue": "", "caseFix": "",
                    }
            else:
                asset = None
                aid = ""
                base_candidates = [tag, strip_side_suffix(tag)[0], _base_asset_id(tag)]
                for candidate_aid in base_candidates:
                    if candidate_aid in eq_map:
                        aid, asset = candidate_aid, eq_map[candidate_aid]
                        break
                if asset is None:
                    warnings.append(
                        f"台账成员 {tag}（第 {row.get('row', '?')} 行）在《设备数据》《管道数据》中未找到规格，未生成范围成员"
                    )
                    continue

            if asset is None:
                continue
            asset_id = str(asset["id"])
            touched.add(asset_id)
            side_hint: str | None
            if row.get("fallback"):
                side_hint = _side_of(_text(row.get("_rawId") or tag))
            else:
                side_hint = _side_of(tag)
            scheme = asset.get("sideScheme")
            if asset.get("isPipe"):
                scope_side = None
                scope_status = "not_applicable"
            elif scheme == "tube_shell":
                if side_hint is None:
                    scope_side, scope_status = None, "side_not_declared"
                    warnings.append(f"台账行 {tag} 对管壳式设备 {asset_id} 未声明管程/壳程，不猜测侧别")
                else:
                    scope_side, scope_status = side_hint, "resolved"
            else:
                scope_side, scope_status = None, "not_applicable"
                if side_hint in ("tube", "shell"):
                    warnings.append(
                        f"台账行 {tag} 的侧别后缀不适用于已判定为 {scheme} 的设备 {asset_id}，已忽略侧别"
                    )
            origin = "fallback" if (fallback_mode or row.get("fallback")) else "ledger"
            generated, gen_warnings = expand_scope_members(
                asset, row, scope_side, scope_status, origin=origin
            )
            warnings.extend(gen_warnings)
            members.extend(generated)
            imported_count += len(generated)
            if row.get("riskEval") and _risk_rank(row["riskEval"]) > _risk_rank(asset_risk.get(asset_id, "")):
                asset_risk[asset_id] = row["riskEval"]
            for x in row.get("mechExcluded", []) or []:
                if x not in loop_excluded:
                    loop_excluded.append(x)
            if row.get("iow"):
                iow_texts.append(row["iow"])

        for asset_id, risk in asset_risk.items():
            if asset_id in eq_map:
                old_risk = eq_map[asset_id].get("riskEval") or ""
                if _risk_rank(risk) >= _risk_rank(old_risk):
                    eq_map[asset_id]["riskEval"] = risk

        iows = loop_obj.setdefault("iows", [])
        loop_mechs: list[str] = []
        for m in members:
            for x in MECH_SPLIT.split(m.get("mech", "")):
                if x and x not in loop_mechs:
                    loop_mechs.append(x)
        for text in dict.fromkeys(iow_texts):
            for item in _parse_iows(text):
                if any(i.get("variable") == item["variable"] for i in iows):
                    continue
                linked = [m for m in loop_mechs if "Cl" in m] if item["unit"] in ("pH", "mg/L") else []
                iows.append({
                    "id": f"IOW-{lid}-{len(iows) + 1:02d}",
                    "variable": item["variable"], "unit": item["unit"], "tag": "",
                    "value": "", "tMin": "", "tMax": "", "iMin": "", "iMax": "",
                    "exceedCount": 0, "cumHours": "0 小时", "status": "未知",
                    "linkedDms": linked, "source": text,
                })
                totals["iowsAdded"] += 1

        loop_obj["excludedMechanisms"] = loop_excluded
        loop_obj["origin"] = "fallback" if fallback_mode else "ledger"
        recompute_loop_metadata(loop_obj)
        loop_obj["modified"] = f"{today} Excel 导入"
        loops[lid] = loop_obj
        all_excluded.extend(x for x in loop_excluded if x not in all_excluded)
        report_loops.append({
            "loopId": lid,
            "loopName": loop_obj["name"],
            "seq": loop_obj["seq"],
            "memberCount": len(members),
            "importedMembers": imported_count,
            "partsAdded": sum(new_parts_by_asset.get(aid, 0) for aid in touched),
            "partCount": sum(len(eq_map[aid].get("parts", [])) for aid in eq_map),
            "mechanisms": loop_obj.get("mechanisms", []),
            "excludedMechanisms": loop_excluded,
            "iowCount": len(iows),
        })

    # ---- 最终派生：loopIds=sorted(set)，loopId=首排序回路；任何旧绑定均重算。
    _derive_loop_ids(ws_state)
    _ = persist
    first = report_loops[0] if report_loops else {"loopId": "", "loopName": "", "memberCount": 0}
    part_count = sum(
        len(a.get("parts", []) or []) for a in eq_list if isinstance(a, dict) and not a.get("isPipe")
    )
    mounted_part_ids = {
        str(m.get("partId"))
        for lp in loops.values() if isinstance(lp, dict)
        for m in (lp.get("members", []) or [])
        if isinstance(m, dict) and m.get("memberKind") == "part" and m.get("partId")
    }
    unmounted_part_count = sum(
        1
        for a in eq_list if isinstance(a, dict) and not a.get("isPipe")
        for p in (a.get("parts", []) or [])
        if isinstance(p, dict) and str(p.get("id") or "") not in mounted_part_ids
    )
    unreferenced_asset_count = sum(
        1 for a in eq_list if isinstance(a, dict) and not a.get("loopIds")
    )
    return {
        "ok": True,
        "loopId": first["loopId"],
        "loopName": first["loopName"],
        "memberCount": first["memberCount"],
        **totals,
        "partCount": part_count,
        "unmountedPartCount": unmounted_part_count,
        "unreferencedAssetCount": unreferenced_asset_count,
        "excludedMechanisms": all_excluded,
        "warnings": warnings,
        "loops": report_loops,
    }
