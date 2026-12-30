"""六因素只读辅助解释层（固定判定表，不参与引擎候选/状态/排序）。"""
from __future__ import annotations

from decimal import Decimal, InvalidOperation
from typing import Any

from .temperature_value import temperature_pair

try:  # damage_core 为既有运行时；缺失时退化为无直接证据，不猜测。
    from damage_core.mechanism_specs import MECHANISM_SPECS
except Exception:  # pragma: no cover - 仅在依赖异常时触发
    MECHANISM_SPECS = {}

FACTORS: tuple[tuple[str, str], ...] = (
    ("material", "材质"),
    ("medium", "介质"),
    ("operatingTemperatureC", "操作温度"),
    ("operatingPressureMpa", "操作压力"),
    ("insulated", "保温"),
    ("pwht", "焊后热处理（PWHT）"),
)

PWHT_SENSITIVE_KEYWORDS = (
    "碱应力腐蚀",
    "胺应力腐蚀",
    "湿硫化氢",
    "碳酸盐应力腐蚀",
    "氨应力腐蚀",
)

NO_DIRECT_NOTE = "引擎本次候选证据未单独给出该因素的吻合或反对结论；辅助解释，待结合条款原文复核"
MISSING_NOTE = "工况未确认，无法解释"
NOT_APPLICABLE_NOTE = "该机理不以此项作为规则门槛"
MEDIUM_MATCH_KEYWORDS = ("前提", "环境", "介质", "NaOH", "氯", "Cl", "IOW", "水", "酸", "碱", "硫", "氢")


def _spec_for(name: str) -> dict[str, Any]:
    if not isinstance(MECHANISM_SPECS, dict):
        return {}
    direct = MECHANISM_SPECS.get(name)
    if direct:
        return direct
    # 目录展示名用半角括号，引擎原名为全角括号；统一后再查。
    normalized = (name or "").strip().replace("（", "(").replace("）", ")")
    for key, value in MECHANISM_SPECS.items():
        if (key or "").strip().replace("（", "(").replace("）", ")") == normalized:
            return value
    return {}


def _is_cui_mode(name: str, spec: dict[str, Any]) -> bool:
    if "保温层下" in (name or "") or "CUI" in (name or "").upper():
        # 名称含 CUI 仅作识别提示；是否 N/A 仍取决于是否 CUI 模式本身。
        return True
    for group in spec.get("req") or ():
        try:
            if any(str(item).strip() == "flag:insulated" for item in group):
                return True
        except TypeError:
            if str(group).strip() == "flag:insulated":
                return True
    return False


def _fmt_minimal(value: Any) -> str:
    try:
        dec = Decimal(str(value))
    except (InvalidOperation, ValueError):
        return str(value)
    if dec == 0:
        return "0"
    return format(dec.normalize(), "f")


def _fmt_pressure(value: Any) -> str:
    text = _fmt_minimal(value)
    if "." not in text:
        text += ".0"
    return text


def _fmt_temperature(value: Any) -> str:
    pair = temperature_pair(value)
    if pair is not None:
        return f"进{_fmt_minimal(pair[0])}/出{_fmt_minimal(pair[1])}"
    return _fmt_minimal(value)


def _text_value(value: Any, missing_note: str) -> tuple[str, bool]:
    if isinstance(value, str):
        text = value.strip()
        if text:
            return text, False
    return missing_note, True


def _engine_lists(evaluation: dict[str, Any] | None) -> tuple[list[str], list[str]]:
    ev = evaluation if isinstance(evaluation, dict) else {}
    triggers = [str(x) for x in (ev.get("matched_triggers") or ev.get("matchedTriggers") or []) if str(x).strip()]
    contradictions = [str(x) for x in (ev.get("contradictions") or []) if str(x).strip()]
    return triggers, contradictions


def _cell(key: str, label: str, value: str, verdict: str, note: str) -> dict[str, str]:
    return {"key": key, "label": label, "value": value, "verdict": verdict, "note": note}


def build_factor_matrix(
    raw_mode_name: str,
    values: dict[str, Any] | None,
    evaluation: dict[str, Any] | None,
) -> list[dict[str, str]]:
    """对本次引擎候选生成固定顺序六格；不读 spec.temp 窗口，不改变候选结果。"""
    vals = values if isinstance(values, dict) else {}
    name = str(raw_mode_name or "")
    spec = _spec_for(name)
    triggers, contradictions = _engine_lists(evaluation)
    is_cui = _is_cui_mode(name, spec)
    cells: list[dict[str, str]] = []

    def add(key: str, label: str, value: str, verdict: str, note: str) -> None:
        cells.append(_cell(key, label, value, verdict, note))

    def first_containing(items: list[str], needles: tuple[str, ...]) -> str | None:
        for item in items:
            if any(needle in item for needle in needles):
                return item
        return None

    # ---------------- 材质
    label = dict(FACTORS)["material"]
    material_role = vals.get("wettedMaterialRole")
    if material_role == "lining":
        label = f"{label}（衬里）"
    elif material_role == "base":
        label = f"{label}（基材）"
    material, material_missing = _text_value(vals.get("material"), "未确认")
    if not spec.get("fams_ok"):
        add("material", label, material, "NOT_APPLICABLE", NOT_APPLICABLE_NOTE)
    elif material_missing:
        add("material", label, "未确认", "MISSING", MISSING_NOTE)
    else:
        oppose = first_containing(contradictions, ("材料",))
        match = first_containing(triggers, ("材料家族吻合",))
        if oppose:
            add("material", label, material, "OPPOSE", f"引擎反对证据：{oppose}")
        elif match:
            add("material", label, material, "MATCH", f"引擎支持证据：{match}")
        else:
            add("material", label, material, "NO_DIRECT_EVIDENCE", NO_DIRECT_NOTE)

    # ---------------- 介质
    label = dict(FACTORS)["medium"]
    medium, medium_missing = _text_value(vals.get("medium"), "未确认")
    if is_cui or not (spec.get("req") or ()):
        add("medium", label, medium, "NOT_APPLICABLE", NOT_APPLICABLE_NOTE)
    elif medium_missing:
        add("medium", label, "未确认", "MISSING", MISSING_NOTE)
    else:
        oppose = first_containing(contradictions, ("介质", "核心前提", "环境"))
        candidates = [
            t
            for t in triggers
            if not t.startswith("材料家族") and not t.startswith("操作温度")
        ]
        match = first_containing(candidates, MEDIUM_MATCH_KEYWORDS)
        if oppose:
            add("medium", label, medium, "OPPOSE", f"引擎反对证据：{oppose}")
        elif match:
            add("medium", label, medium, "MATCH", f"引擎支持证据：{match}")
        else:
            add("medium", label, medium, "NO_DIRECT_EVIDENCE", NO_DIRECT_NOTE)

    # ---------------- 操作温度
    label = dict(FACTORS)["operatingTemperatureC"]
    temp_raw = vals.get("operatingTemperatureC")
    temp_value = "未确认" if temp_raw is None else f"{_fmt_temperature(temp_raw)} ℃"
    if not spec.get("temp"):
        add("operatingTemperatureC", label, temp_value, "NOT_APPLICABLE", NOT_APPLICABLE_NOTE)
    elif temp_raw is None:
        add("operatingTemperatureC", label, "未确认", "MISSING", MISSING_NOTE)
    else:
        oppose = first_containing(contradictions, ("温度",))
        match = first_containing(triggers, ("操作温度", "温区"))
        if oppose:
            add("operatingTemperatureC", label, temp_value, "OPPOSE", f"引擎反对证据：{oppose}")
        elif match:
            add("operatingTemperatureC", label, temp_value, "MATCH", f"引擎支持证据：{match}")
        else:
            add("operatingTemperatureC", label, temp_value, "NO_DIRECT_EVIDENCE", NO_DIRECT_NOTE)

    # ---------------- 操作压力
    label = dict(FACTORS)["operatingPressureMpa"]
    pressure_raw = vals.get("operatingPressureMpa")
    pressure_value = "未确认" if pressure_raw is None else f"{_fmt_pressure(pressure_raw)} MPa"
    pressure_applicable = any(k in name for k in ("高温氢", "氢", "疲劳"))
    if not pressure_applicable:
        add("operatingPressureMpa", label, pressure_value, "NOT_APPLICABLE", NOT_APPLICABLE_NOTE)
    elif pressure_raw is None:
        add("operatingPressureMpa", label, "未确认", "MISSING", MISSING_NOTE)
    else:
        oppose = first_containing(contradictions, ("压力",))
        match = first_containing(triggers, ("压力",))
        if oppose:
            add("operatingPressureMpa", label, pressure_value, "OPPOSE", f"引擎反对证据：{oppose}")
        elif match:
            add("operatingPressureMpa", label, pressure_value, "MATCH", f"引擎支持证据：{match}")
        else:
            add("operatingPressureMpa", label, pressure_value, "NO_DIRECT_EVIDENCE", NO_DIRECT_NOTE)

    # ---------------- 保温
    label = dict(FACTORS)["insulated"]
    insulated = vals.get("insulated")
    if isinstance(insulated, bool):
        ins_value = "有保温" if insulated else "无保温"
    else:
        ins_value = "未确认"
    if not is_cui:
        add("insulated", label, ins_value, "NOT_APPLICABLE", NOT_APPLICABLE_NOTE)
    elif not isinstance(insulated, bool):
        add("insulated", label, "未确认", "MISSING", MISSING_NOTE)
    elif insulated is True:
        add("insulated", label, ins_value, "MATCH", "已确认有保温，满足保温层下腐蚀（CUI）的保温条件")
    else:
        add("insulated", label, ins_value, "OPPOSE", "已确认无保温，不满足保温层下腐蚀（CUI）的保温条件")

    # ---------------- PWHT
    label = dict(FACTORS)["pwht"]
    pwht = vals.get("pwht")
    if isinstance(pwht, bool):
        pwht_value = "已做 PWHT" if pwht else "未做 PWHT"
    else:
        pwht_value = "未确认"
    pwht_applicable = any(k in name for k in PWHT_SENSITIVE_KEYWORDS)
    if not pwht_applicable:
        add("pwht", label, pwht_value, "NOT_APPLICABLE", NOT_APPLICABLE_NOTE)
    elif not isinstance(pwht, bool):
        add("pwht", label, "未确认", "MISSING", MISSING_NOTE)
    elif pwht is True:
        add("pwht", label, pwht_value, "OPPOSE", "已确认已做PWHT，不符合该机理对应力腐蚀敏感的条件")
    else:
        add("pwht", label, pwht_value, "MATCH", "已确认未做PWHT，符合该机理对应力腐蚀敏感的条件")

    return cells


# 兼容设计文档中的命名（别名，不新增逻辑）。
factor_matrix = build_factor_matrix
