"""设备管壳程判定与部件范围侧别纯函数（不读写工作区状态）。"""
from __future__ import annotations

import math
import re
from typing import Any

TUBE_SHELL_MARKERS: tuple[str, ...] = (
    "U型管",
    "U形管",
    "固定管板",
    "浮头式",
    "管壳式",
    "列管式",
)
NON_BUNDLE_MARKERS: tuple[str, ...] = (
    "塔",
    "容器",
    "分离器",
    "储罐",
    "固定床",
    "反应器",
)
_PLACEHOLDERS = frozenset({"", "无", "-", "—", "/", "不适用", "n/a", "none", "null"})


def _text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def _key(rec: dict[str, Any], name: str) -> Any:
    """读取经导入器规范化的表头；同时容忍调用者传入未去空白的键。"""
    if name in rec:
        return rec[name]
    normalized = re.sub(r"\s+", "", name)
    for raw_key, value in rec.items():
        if re.sub(r"\s+", "", str(raw_key)) == normalized:
            return value
    return None


def _meaningful(value: Any) -> str:
    text = _text(value)
    return "" if text.lower() in _PLACEHOLDERS else text


def _positive_number(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        try:
            num = float(value)
        except (TypeError, ValueError, OverflowError):
            return None
        return num if math.isfinite(num) and num > 0 else None
    text = _text(value)
    if not text:
        return None
    match = re.fullmatch(r"([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)(.*)", text)
    if not match:
        return None
    rest = match.group(2).strip()
    if any(ch.isdigit() for ch in rest) or rest.startswith(("/", "~", "～", "±", "-")):
        return None
    try:
        num = float(match.group(1))
    except (TypeError, ValueError, OverflowError):
        return None
    return num if math.isfinite(num) and num > 0 else None


def strip_side_suffix(raw_id: str) -> tuple[str, str | None]:
    """仅剥设备位号尾部精确的“管程/壳程”；其它位置词和管道编号原样返回。"""
    text = _text(raw_id)
    if text.endswith("管程") and len(text) > len("管程"):
        return text[: -len("管程")], "tube"
    if text.endswith("壳程") and len(text) > len("壳程"):
        return text[: -len("壳程")], "shell"
    return text, None


def canonical_asset_id(rec: dict[str, Any], *, is_pipe: bool = False) -> str:
    """规范化物理资产主键：所有设备只剥尾部管程/壳程，管道原值不改。"""
    if is_pipe:
        raw = _text(_key(rec, "管道编号")) or _text(_key(rec, "设备位号"))
        return raw
    raw_id = _text(_key(rec, "设备位号")) or _text(_key(rec, "管道编号"))
    return strip_side_suffix(raw_id)[0]


def classify_side_scheme(rec: dict[str, Any], *, is_pipe: bool = False) -> dict[str, Any]:
    """按结构/部件正证据判定 tube_shell；侧别字段和后缀本身永不算正证据。"""
    if is_pipe:
        return {"sideScheme": "not_applicable", "evidence": []}

    evidence: list[dict[str, str]] = []
    for field in ("设备子分类", "换热器类型"):
        value = _text(_key(rec, field))
        if value and any(marker in value for marker in TUBE_SHELL_MARKERS):
            evidence.append({"field": field, "value": value, "reason": "管壳式设备类型"})
    for field, reason in (("材料-列管", "有列管"), ("材料-管板", "有管板")):
        value = _meaningful(_key(rec, field))
        if value:
            evidence.append({"field": field, "value": value, "reason": reason})
    raw_thickness = _key(rec, "厚度(mm)-列管")
    if _positive_number(raw_thickness) is not None:
        evidence.append({"field": "厚度(mm)-列管", "value": _text(raw_thickness), "reason": "列管壁厚为正数"})
    if evidence:
        return {"sideScheme": "tube_shell", "evidence": evidence}

    for field in ("设备类型", "设备子分类"):
        value = _text(_key(rec, field))
        if value and any(marker in value for marker in NON_BUNDLE_MARKERS):
            return {
                "sideScheme": "not_applicable",
                "evidence": [{"field": field, "value": value, "reason": "非管束设备类型"}],
            }
    return {"sideScheme": "unknown", "evidence": []}


def part_primary_side(part_name: str, side_scheme: str | None, default_side: str) -> str:
    """管壳式暂定主侧别规则；仅改变筒体/封头，其余沿用原配置。"""
    if side_scheme == "tube_shell":
        if part_name == "筒体":
            return "shell"
        if part_name == "封头":
            return "tube"
    return default_side


def _strings_in_part(part: dict[str, Any]) -> list[str]:
    """只收集已保存到部件自身、可用于侧别解释的文字。"""
    texts: list[str] = []
    for key in ("material", "nominalTkRaw", "nominalTk", "thickness"):
        value = part.get(key)
        if value is None:
            continue
        text = _text(value)
        if text:
            texts.append(text)
    ident = part.get("identification")
    if isinstance(ident, dict):
        for item in ident.get("evidence", []) or []:
            if isinstance(item, dict):
                text = _text(item.get("value"))
                if text:
                    texts.append(text)
    return texts


def _explicit_sides(texts: list[str]) -> set[str]:
    joined = "\n".join(texts)
    sides: set[str] = set()
    if "管程" in joined or "管侧" in joined:
        sides.add("tube")
    if "壳程" in joined or "壳侧" in joined or "壳体" in joined:
        sides.add("shell")
    return sides


def scope_sides_for_part(part: dict[str, Any], asset: dict[str, Any]) -> list[str]:
    """返回部件可挂载到的接触侧有序子集；不把裸材质/侧别默认值当作证据。"""
    if not isinstance(asset, dict) or asset.get("sideScheme") != "tube_shell":
        return []
    name = _text(part.get("partName"))
    if name in {"列管", "管板"}:
        return ["tube", "shell"]
    if name == "管箱":
        return ["tube"]

    texts = _strings_in_part(part)
    sides = _explicit_sides(texts)

    by_side = part.get("nominalTkBySide")
    if isinstance(by_side, dict):
        if _positive_number(by_side.get("tube")) is not None:
            sides.add("tube")
        if _positive_number(by_side.get("shell")) is not None:
            sides.add("shell")

    if name in {"筒体", "封头"}:
        # 保留原 part.side；复合材料/堆焊的内壁额外接触管程，保留壳程。
        if part.get("side") in {"tube", "shell"}:
            sides.add(str(part["side"]))
        material = _text(part.get("material"))
        if "+" in material or "堆焊" in material:
            sides.add("tube")
    elif not sides and part.get("side") in {"tube", "shell"}:
        sides.add(str(part.get("side")))
    return [side for side in ("tube", "shell") if side in sides]
