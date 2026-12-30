"""物理部件 × 接触面的纯模型、系统线索与统一标签（不读写全局状态/盘）。"""
from __future__ import annotations

import copy
from typing import Any

ELIGIBLE_PART_NAMES = frozenset({"列管", "筒体", "封头"})

_PRIMARY_LABELS = {
    "列管": "管内壁 · 管程",
    "筒体": "筒体内壁 · 设备介质",
    "封头": "封头内壁 · 设备介质",
}
_SECONDARY_LABELS = {
    "列管": "管外壁 · 壳程",
    "筒体": "筒体外壁（夹套覆盖段）· 夹套介质",
    "封头": "封头外壁（夹套覆盖段）· 夹套介质",
}
CLUE_NOTE = "系统线索仅供工程师核认，不代表已确认存在多介质接触"


def _text(value: Any) -> str:
    return str(value or "").strip()


def secondary_surface_id(part_id: str) -> str:
    return f"{_text(part_id)}@outer"


def is_secondary_surface(unit: dict[str, Any] | None) -> bool:
    return bool(isinstance(unit, dict) and unit.get("isSecondarySurface") is True)


def owner_part_id(unit: dict[str, Any] | None) -> str:
    if not isinstance(unit, dict):
        return ""
    if is_secondary_surface(unit):
        parent = _text(unit.get("parentPartId"))
        if parent:
            return parent
        raw_id = _text(unit.get("id"))
        return raw_id[:-len("@outer")] if raw_id.endswith("@outer") else raw_id
    return _text(unit.get("id"))


def multi_medium_decision(part: dict[str, Any] | None) -> bool | None:
    if not isinstance(part, dict):
        return None
    review = part.get("multiMediumReview")
    if isinstance(review, dict) and isinstance(review.get("exists"), bool):
        return review["exists"]
    return None


def physical_owner_part(asset: dict[str, Any], unit: dict[str, Any] | None) -> dict[str, Any] | None:
    """目标接触面所属物理部件；资产级单元/非本身份/未知返回 None。"""
    if not isinstance(unit, dict) or unit is asset:
        return None
    if is_secondary_surface(unit):
        owner_id = owner_part_id(unit)
        return next(
            (p for p in (asset.get("parts", []) or []) if isinstance(p, dict) and _text(p.get("id")) == owner_id),
            None,
        )
    return unit if isinstance(asset.get("parts"), list) and any(p is unit for p in asset["parts"]) else None


def multi_medium_gate_detail(asset: dict[str, Any], unit: dict[str, Any] | None) -> str | None:
    """识别/工况门禁的共享纯判定：适用部件须已核认多介质，第二面须启用。"""
    owner = physical_owner_part(asset, unit)
    if owner is None or _text(owner.get("partName")) not in ELIGIBLE_PART_NAMES:
        return None
    decision = multi_medium_decision(owner)
    if decision is None:
        return (
            f"部件 {owner.get('id')} 尚未核认是否存在多介质接触；请先在设备详情完成"
            "“多介质接触”核认（不存在/存在），再保存工况或运行识别"
        )
    if is_secondary_surface(unit) and decision is not True:
        return f"第二接触面 {unit.get('id')} 未启用，不能保存工况或运行识别"
    return None


def active_surfaces_for_part(part: dict[str, Any]) -> list[dict[str, Any]]:
    surfaces = [part]
    secondary = part.get("secondarySurface") if isinstance(part, dict) else None
    if multi_medium_decision(part) is True and isinstance(secondary, dict):
        surfaces.append(secondary)
    return surfaces


def primary_surface_label(part: dict[str, Any] | None) -> str:
    source = part if isinstance(part, dict) else {}
    name = _text(source.get("partName"))
    if name in _PRIMARY_LABELS:
        return _PRIMARY_LABELS[name]
    return name or _text(source.get("name")) or _text(source.get("id"))


def secondary_surface_label(part_name: str) -> str:
    name = _text(part_name)
    return _SECONDARY_LABELS.get(name, name)


def unit_surface_label(unit: dict[str, Any] | None) -> str:
    if not isinstance(unit, dict):
        return ""
    if is_secondary_surface(unit):
        return _text(unit.get("surfaceLabel")) or secondary_surface_label(_text(unit.get("partName")))
    if multi_medium_decision(unit) is True:
        return primary_surface_label(unit)
    return _text(unit.get("partName")) or _text(unit.get("name")) or _text(unit.get("id"))


def _snapshot_value(snapshots: Any, side: str, field: str) -> Any:
    if not isinstance(snapshots, dict):
        return None
    bucket = snapshots.get(side)
    if not isinstance(bucket, dict):
        return None
    entry = bucket.get(field)
    if isinstance(entry, dict) and "value" in entry:
        return entry.get("value")
    return entry


def _nonempty_text(value: Any) -> str:
    return value.strip() if isinstance(value, str) and value.strip() else ""


def _jacket_evidence(asset: dict[str, Any]) -> list[dict[str, str]]:
    evidence: list[dict[str, str]] = []
    parts = [p for p in (asset.get("parts") or []) if isinstance(p, dict)]
    jacket_parts = [p for p in parts if _text(p.get("partName")) == "夹套"]
    recognition = asset.get("partRecognition") if isinstance(asset.get("partRecognition"), dict) else {}
    components = recognition.get("components") if isinstance(recognition.get("components"), list) else []
    jacket_recognized = any(
        isinstance(item, dict) and _text(item.get("partName")) == "夹套" and _text(item.get("status")) == "存在"
        for item in components
    )
    if jacket_parts:
        evidence.append({"label": "夹套部件", "value": _text(jacket_parts[0].get("id")) or "夹套"})
    if jacket_recognized:
        evidence.append({"label": "部件识别", "value": "夹套存在"})
    snapshots = asset.get("sideSnapshots") if isinstance(asset.get("sideSnapshots"), dict) else {}
    seen: set[str] = set()
    for side in ("main", "shell", "tube"):
        value = _nonempty_text(_snapshot_value(snapshots, side, "jacketMedium"))
        if value and value not in seen:
            seen.add(value)
            evidence.append({"label": "夹套介质", "value": value})
    return evidence


def build_multi_medium_clue(asset: dict[str, Any], part: dict[str, Any]) -> dict[str, Any]:
    """从现有只读快照派生线索；不是结论，绝不写回 part。"""
    asset_obj = asset if isinstance(asset, dict) else {}
    part_obj = part if isinstance(part, dict) else {}
    name = _text(part_obj.get("partName"))
    if name not in ELIGIBLE_PART_NAMES:
        return {
            "eligible": False, "possible": False,
            "summary": "该部件不提供多介质接触拆分", "evidence": [], "note": CLUE_NOTE,
        }
    snapshots = asset_obj.get("sideSnapshots") if isinstance(asset_obj.get("sideSnapshots"), dict) else {}
    if name == "列管":
        if asset_obj.get("sideScheme") != "tube_shell":
            return {
                "eligible": True, "possible": False,
                "summary": "非管壳式设备，未发现双侧介质记录",
                "evidence": [], "note": CLUE_NOTE,
            }
        tube = _nonempty_text(_snapshot_value(snapshots, "tube", "medium"))
        shell = _nonempty_text(_snapshot_value(snapshots, "shell", "medium"))
        if tube and shell:
            return {
                "eligible": True, "possible": True,
                "summary": "管程、壳程均有介质记录",
                "evidence": [
                    {"label": "管程介质", "value": tube},
                    {"label": "壳程介质", "value": shell},
                ],
                "note": CLUE_NOTE,
            }
        return {
            "eligible": True, "possible": False,
            "summary": "未发现管程与壳程双侧均有介质记录",
            "evidence": [], "note": CLUE_NOTE,
        }
    evidence = _jacket_evidence(asset_obj)
    if evidence:
        return {
            "eligible": True, "possible": True,
            "summary": "设备有夹套记录，本部件是否在夹套覆盖范围需工程师确认",
            "evidence": evidence, "note": CLUE_NOTE,
        }
    return {
        "eligible": True, "possible": False,
        "summary": "未发现夹套部件或夹套介质记录",
        "evidence": [], "note": CLUE_NOTE,
    }


def attach_multi_medium_clues(equipment: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """深拷贝后附加只读线索；原 equipment/part 不出现派生字段。"""
    copied = copy.deepcopy(equipment if isinstance(equipment, list) else [])
    for asset in copied:
        if not isinstance(asset, dict) or asset.get("isPipe"):
            continue
        for part in asset.get("parts", []) or []:
            if isinstance(part, dict):
                part["multiMediumClue"] = build_multi_medium_clue(asset, part)
    return copied
