"""按设备字段识别可能发生腐蚀减薄的部件（纯规则，不读写工作区状态）。"""
from __future__ import annotations

import re
from datetime import date, datetime
from typing import Any

PART_ORDER: tuple[str, ...] = ("筒体", "封头", "列管", "夹套", "衬里")

SHELL_FIELDS = ("材料-筒体", "名义厚度(mm)-筒体")
HEAD_FIELDS = ("封头形式", "材料-封头", "名义厚度(mm)--封头")
TUBE_FIELDS = ("材料-列管", "厚度(mm)-列管")
TUBE_CLASSIFICATION_FIELDS = ("设备类型", "设备子分类", "换热器类型")
TUBE_TYPE_MARKERS = ("管壳式", "列管式", "U型管", "U形管", "固定管板", "浮头式")
JACKET_FIELDS = (
    "材料-夹套",
    "厚度(mm)-夹套",
    "设计压力(Mpa)-夹套",
    "工作压力(Mpa)-夹套",
    "设计温度(℃)-夹套",
    "工作温度(℃)-夹套",
    "介质-夹套",
)
LINING_FIELDS = ("材料-衬里", "衬里厚度-mm")

LINING_CONFLICT = "结构形式提示有衬里/堆焊，但衬里专用字段为空"

_PLACEHOLDERS = frozenset({"", "无", "-", "—", "/", "不适用", "n/a", "none", "null"})


def _cell_text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def _value_text(value: Any) -> str:
    text = _cell_text(value)
    return "" if text.lower() in _PLACEHOLDERS else text


def _normalize_record(rec: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(rec, dict):
        return {}
    return {re.sub(r"\s+", "", str(key)): value for key, value in rec.items()}


def _evidence(rec: dict[str, Any], fields: tuple[str, ...]) -> list[dict[str, str]]:
    items: list[dict[str, str]] = []
    for field in fields:
        value = _value_text(rec.get(field))
        if value:
            items.append({"field": field, "value": value})
    return items


def _component(
    part_name: str,
    *,
    status: str = "未见记录",
    evidence: list[dict[str, str]] | None = None,
    conflicts: list[str] | None = None,
) -> dict[str, Any]:
    return {
        "partName": part_name,
        "status": status,
        "evidence": list(evidence or []),
        "conflicts": list(conflicts or []),
    }


def _presence_component(
    rec: dict[str, Any],
    part_name: str,
    fields: tuple[str, ...],
) -> dict[str, Any]:
    evidence = _evidence(rec, fields)
    return _component(part_name, status="存在" if evidence else "未见记录", evidence=evidence)


def _tube_component(rec: dict[str, Any]) -> dict[str, Any]:
    evidence = _evidence(rec, TUBE_FIELDS)
    if not evidence:
        for field in TUBE_CLASSIFICATION_FIELDS:
            value = _value_text(rec.get(field))
            if value and any(marker in value for marker in TUBE_TYPE_MARKERS):
                evidence.append({"field": field, "value": value})
    return _component("列管", status="存在" if evidence else "未见记录", evidence=evidence)


def _lining_component(rec: dict[str, Any]) -> dict[str, Any]:
    evidence = _evidence(rec, LINING_FIELDS)
    if evidence:
        return _component("衬里", status="存在", evidence=evidence)
    structure = _value_text(rec.get("结构形式"))
    if "衬里" in structure or "堆焊" in structure:
        return _component("衬里", status="待确认", conflicts=[LINING_CONFLICT])
    return _component("衬里")


def recognize_thinning_parts(rec: dict[str, Any]) -> dict[str, Any]:
    """仅识别有五类基础工况数据支撑的减薄部件，返回带证据与冲突的报告。"""
    normalized = _normalize_record(rec)
    components = [
        _presence_component(normalized, "筒体", SHELL_FIELDS),
        _presence_component(normalized, "封头", HEAD_FIELDS),
        _tube_component(normalized),
        _presence_component(normalized, "夹套", JACKET_FIELDS),
        _lining_component(normalized),
    ]
    return {"rulesVersion": 1, "components": components}
