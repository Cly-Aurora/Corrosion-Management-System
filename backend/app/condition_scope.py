"""核认单元解析、CML 归属与 IOW 目标匹配的唯一口径纯函数。"""
from __future__ import annotations

import re
from typing import Any

from .condition_review import is_recognition_valid
from .contact_surfaces import active_surfaces_for_part, is_secondary_surface, owner_part_id
from .mechanism_catalog import same_mechanism

LEGACY_SUFFIXES: tuple[str, ...] = (
    "顶部",
    "底部",
    "管程",
    "壳程",
    "管箱",
    "封头",
    "筒体",
    "入口",
    "出口",
)
SIDE_SUFFIXES: dict[str, str] = {"管程": "tube", "壳程": "shell"}


def _assets(state: dict[str, Any] | None) -> list[dict[str, Any]]:
    return [a for a in (state or {}).get("equipment", []) or [] if isinstance(a, dict) and a.get("id")]


def _has_part_recognition_report(asset: dict[str, Any]) -> bool:
    report = asset.get("partRecognition")
    return isinstance(report, dict) and isinstance(report.get("components"), list)


def _asset_units(asset: dict[str, Any]) -> list[dict[str, Any]]:
    parts = asset.get("parts")
    if isinstance(parts, list) and parts:
        units: list[dict[str, Any]] = []
        for part in parts:
            if not isinstance(part, dict) or not part.get("id"):
                continue
            units.extend(active_surfaces_for_part(part))
        return units
    if not asset.get("isPipe") and _has_part_recognition_report(asset):
        return []
    return [asset]


def _asset_primary_units(asset: dict[str, Any]) -> list[dict[str, Any]]:
    parts = asset.get("parts")
    if isinstance(parts, list) and parts:
        return [p for p in parts if isinstance(p, dict) and p.get("id")]
    if not asset.get("isPipe") and _has_part_recognition_report(asset):
        return []
    return [asset]


def asset_unit_ids(asset: dict[str, Any]) -> list[str]:
    return [str(u.get("id")) for u in _asset_units(asset)]


def asset_primary_unit_ids(asset: dict[str, Any]) -> list[str]:
    """仅供旧任务/资产级回退：只列每个物理部件的主面，不包含 @outer。"""
    return [str(u.get("id")) for u in _asset_primary_units(asset)]


def all_condition_units(state: dict[str, Any] | None) -> dict[str, dict[str, Any]]:
    units: dict[str, dict[str, Any]] = {}
    for asset in _assets(state):
        for unit in _asset_units(asset):
            units[str(unit.get("id"))] = unit
    return units


def condition_unit_owner_id(state: dict[str, Any] | None, unit_id: str) -> str | None:
    """活跃接触面 → 其 CML/物理归属主部件 ID；未知/停用面 None。"""
    unit = all_condition_units(state).get(str(unit_id))
    if not isinstance(unit, dict):
        return None
    if is_secondary_surface(unit):
        return owner_part_id(unit) or None
    return str(unit.get("id") or "") or None


def find_unit(
    state: dict[str, Any] | None,
    unit_id: str,
) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    """返回 (asset, part|None)；未知单元返回 (None, None)。"""
    for asset in _assets(state):
        for unit in _asset_units(asset):
            if str(unit.get("id") or "") == str(unit_id):
                return asset, None if unit is asset else unit
    return None, None


def _legacy_strip(token: str) -> tuple[str, str] | None:
    for suffix in LEGACY_SUFFIXES:
        if token.endswith(suffix) and len(token) > len(suffix):
            return token[: -len(suffix)], suffix
    return None


def _resolve_legacy_token(
    state: dict[str, Any] | None,
    token: str,
    asset_by_id: dict[str, dict[str, Any]],
    part_unit_ids: set[str],
) -> list[str] | None:
    exact = asset_by_id.get(token)
    if exact is not None:
        return asset_primary_unit_ids(exact)
    stripped = _legacy_strip(token)
    if stripped is None:
        return None
    base, suffix = stripped
    asset = asset_by_id.get(base)
    if asset is None:
        return None
    parts = asset.get("parts")
    if not (isinstance(parts, list) and parts):
        return asset_primary_unit_ids(asset)
    side = SIDE_SUFFIXES.get(suffix)
    if side is None:
        return [str(p["id"]) for p in parts if isinstance(p, dict) and p.get("id")]
    selected = [
        str(p["id"])
        for p in parts
        if isinstance(p, dict) and p.get("id") and str(p.get("side") or "") == side
    ]
    return selected or None


def resolve_condition_units(
    state: dict[str, Any] | None,
    *,
    unitIds: list[str] | None = None,
    assetIds: list[str] | None = None,
    componentTags: list[str] | None = None,
) -> dict[str, Any]:
    """统一单元解析。显式 unitIds 只精确匹配；否则优先 componentTags，再 assetIds（兼容旧字段）。"""
    all_units = all_condition_units(state)
    asset_by_id = {str(a["id"]): a for a in _assets(state)}
    part_unit_ids = {
        str(p["id"])
        for a in _assets(state)
        if isinstance(a.get("parts"), list)
        for p in a["parts"]
        if isinstance(p, dict) and p.get("id")
    }
    active_secondary_ids = {
        str(unit["id"])
        for unit in all_units.values()
        if is_secondary_surface(unit) and unit.get("id")
    }
    unresolved: list[str] = []
    resolved: list[str] = []

    def add(uid: str) -> None:
        if uid not in resolved:
            resolved.append(uid)

    explicit = [str(x) for x in (unitIds or [])]
    if explicit:
        for token in explicit:
            if token in all_units:
                add(token)
            else:
                if token not in unresolved:
                    unresolved.append(token)
    else:
        legacy = [str(x) for x in (componentTags or [])]
        using_component_tags = bool(legacy)
        source = legacy if legacy else [str(x) for x in (assetIds or [])]
        for token in source:
            if not token.strip():
                if token not in unresolved:
                    unresolved.append(token)
                continue
            if token in part_unit_ids:
                add(token)
                continue
            if using_component_tags and token in active_secondary_ids:
                add(token)
                continue
            if token in asset_by_id:
                for uid in asset_primary_unit_ids(asset_by_id[token]):
                    add(uid)
                continue
            matched = _resolve_legacy_token(state, token, asset_by_id, part_unit_ids)
            if matched:
                for uid in matched:
                    if uid in all_units:
                        add(uid)
            else:
                if token not in unresolved:
                    unresolved.append(token)

    ok = not unresolved and bool(resolved)
    return {"ok": ok, "unitIds": resolved, "unresolved": unresolved}


def _member_asset_id(state: dict[str, Any] | None, member: dict[str, Any]) -> str | None:
    asset_by_id = {str(a["id"]): a for a in _assets(state)}
    aid = str(member.get("assetId") or "").strip()
    if aid and aid in asset_by_id:
        return aid
    tag = str(member.get("tag") or "").strip()
    if not tag:
        return None
    if tag in asset_by_id:
        return tag
    stripped = _legacy_strip(tag)
    if stripped and stripped[0] in asset_by_id:
        return stripped[0]
    return None


def loop_condition_units(state: dict[str, Any] | None, loop: dict[str, Any] | None) -> list[str]:
    """只解析该回路实际挂载的范围：新 partId 精确命中、失效 fail-closed；旧成员整台兼容。"""
    units: list[str] = []
    all_units = all_condition_units(state)
    asset_by_id = {str(a["id"]): a for a in _assets(state)}
    part_owner: dict[str, dict[str, Any]] = {}
    for asset in _assets(state):
        for part in asset.get("parts", []) or []:
            if isinstance(part, dict) and part.get("id"):
                part_owner[str(part["id"])] = asset

    def add(uid: str) -> None:
        if uid in all_units and uid not in units:
            units.append(uid)

    for member in (loop or {}).get("members", []) or []:
        if not isinstance(member, dict):
            continue
        kind = str(member.get("memberKind") or "")
        part_id = str(member.get("partId") or "").strip()
        if kind == "surface":
            uid = str(member.get("conditionUnitId") or "").strip()
            unit = all_units.get(uid)
            if not uid or not isinstance(unit, dict) or not is_secondary_surface(unit):
                continue
            if not part_id or owner_part_id(unit) != part_id:
                continue
            owner_asset = part_owner.get(part_id)
            if owner_asset is None:
                continue
            member_asset = str(member.get("assetId") or "").strip()
            if member_asset and member_asset != str(owner_asset.get("id")):
                continue
            add(uid)
            continue
        if kind == "part" or part_id:
            # 新形状：无效/跨资产/缺失 partId 永远不回退到 assetId 的全部部件。
            if not part_id or part_id not in part_owner or part_id not in all_units:
                continue
            owner = part_owner[part_id]
            member_asset = str(member.get("assetId") or "").strip()
            if member_asset and member_asset != str(owner.get("id")):
                continue
            add(part_id)
            part = all_units.get(part_id)
            if not isinstance(part, dict):
                continue
            if str(member.get("scopeStatus") or "") != "primary_surface":
                scope_side = str(member.get("scopeSide") or "").strip()
                for surface in active_surfaces_for_part(part):
                    if not is_secondary_surface(surface):
                        continue
                    surface_side = str(surface.get("side") or "").strip()
                    if not scope_side or scope_side == surface_side:
                        add(str(surface.get("id") or ""))
            continue
        if kind in {"pipe", "asset"}:
            aid = _member_asset_id(state, member)
            if not aid:
                continue
            asset = asset_by_id.get(aid)
            if asset is not None and kind == "asset" and str(member.get("scopeStatus") or "") == "all_surfaces":
                for uid in asset_unit_ids(asset):
                    add(uid)
                continue
            if aid not in all_units:
                continue
            if asset is not None and all_units[aid] is asset:
                add(aid)
            continue
        # 旧成员无 memberKind/partId：整台展开兼容（原始数据不自动迁移）。
        aid = _member_asset_id(state, member)
        if not aid:
            continue
        asset = asset_by_id.get(aid)
        if asset is None:
            continue
        for uid in asset_unit_ids(asset):
            add(uid)
    return units


def cml_owner_unit(state: dict[str, Any] | None, cml: dict[str, Any] | None) -> str | None:
    """严格 CML 唯一归属；不明/多候选/不存在一律 None（不猜）。"""
    if not isinstance(cml, dict):
        return None
    all_units = all_condition_units(state)
    explicit = cml.get("conditionUnitId")
    if isinstance(explicit, str) and explicit.strip():
        unit = all_units.get(explicit)
        return explicit if isinstance(unit, dict) and not is_secondary_surface(unit) else None
    if "conditionUnitId" in cml and explicit not in (None, ""):
        return None
    asset_id = cml.get("assetId")
    if not isinstance(asset_id, str) or not asset_id.strip():
        return None
    asset = next((a for a in _assets(state) if str(a["id"]) == asset_id), None)
    if asset is None:
        return None
    asset_units = _asset_units(asset)
    if not asset_units:
        return None
    if len(asset_units) == 1 and asset_units[0] is asset:
        return str(asset["id"])
    parts = asset.get("parts")
    part_name = cml.get("partName")
    position = cml.get("position")
    cml_name = cml.get("name")
    candidates: list[str] = []
    for part in parts:
        if not isinstance(part, dict) or not part.get("id"):
            continue
        matched = False
        if isinstance(part_name, str) and part_name.strip() and str(part.get("partName") or "") == part_name:
            matched = True
        if isinstance(position, str) and position.strip() and str(part.get("partName") or "") == position:
            matched = True
        if (
            isinstance(cml_name, str)
            and cml_name.strip()
            and str(part.get("cmlName") or "") == cml_name
        ):
            matched = True
        if matched:
            candidates.append(str(part["id"]))
    unique = list(dict.fromkeys(candidates))
    if len(unique) != 1:
        return None
    owner = unique[0]
    return owner if owner in all_units else None


# 设计中的等价命名：归属解析与归属查询同一严格口径。
def resolve_cml_unit(state: dict[str, Any] | None, cml: dict[str, Any] | None) -> str | None:
    return cml_owner_unit(state, cml)


def task_condition_unit_resolution(state: dict[str, Any] | None, task: dict[str, Any] | None) -> dict[str, Any]:
    """任务目标解析：新任务精确 conditionUnitIds；旧任务仍用统一 legacy 解析器。"""
    t = task if isinstance(task, dict) else {}
    explicit_raw = t.get("conditionUnitIds")
    explicit = [str(x) for x in explicit_raw] if isinstance(explicit_raw, list) else []
    if explicit:
        return resolve_condition_units(state, unitIds=explicit)
    tags = t.get("componentTags") if isinstance(t.get("componentTags"), list) else []
    assets = t.get("assetIds") if isinstance(t.get("assetIds"), list) else []
    return resolve_condition_units(state, componentTags=tags, assetIds=assets)


def units_for_loop_task_targets(
    state: dict[str, Any] | None,
    loop: dict[str, Any] | None,
    task: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """回传/IOW 匹配取同一任务目标解析结果（loop 参数保留给调用方语义一致性）。"""
    if task is None:
        task = loop
    return task_condition_unit_resolution(state, task)


def task_has_condition_unit(state: dict[str, Any] | None, task: dict[str, Any] | None, unit_id: str) -> bool:
    res = task_condition_unit_resolution(state, task)
    return bool(res.get("ok")) and unit_id in (res.get("unitIds") or [])


def _fallback_loop_mechanisms(loop: dict[str, Any] | None) -> list[str]:
    loop_obj = loop or {}
    seen: list[str] = []

    def add(label: Any) -> None:
        text = str(label or "").strip()
        if text and not any(same_mechanism(text, existing) for existing in seen):
            seen.append(text)

    declared = loop_obj.get("declaredMechanisms")
    source = declared if isinstance(declared, list) else loop_obj.get("mechanisms", [])
    for m in source or []:
        add(m)
    for mem in loop_obj.get("members", []) or []:
        if isinstance(mem, dict):
            for part in re.split(r"[\s，,、;；]+", str(mem.get("mech") or "")):
                add(part)
    for t in loop_obj.get("tasks", []) or []:
        if isinstance(t, dict) and t.get("status") != "已驳回":
            add(t.get("dm"))
    return seen


def iow_target_pairs(
    state: dict[str, Any] | None,
    loop: dict[str, Any] | None,
    iow: dict[str, Any] | None,
    *,
    target_dms: list[str] | None = None,
) -> list[tuple[str, str]]:
    """(unitId, dm) 目标：仅已确认+有效识别+当前 engine 候选(非人工排除) 与目标 dm 同一机理。"""
    loop_obj = loop or {}
    iow_obj = iow or {}
    dms_raw = target_dms
    if dms_raw is None:
        linked = iow_obj.get("linkedDms")
        if isinstance(linked, list) and any(str(x).strip() for x in linked):
            dms_raw = [str(x) for x in linked if str(x).strip()]
        else:
            dms_raw = _fallback_loop_mechanisms(loop_obj)
    dms = [str(x) for x in (dms_raw or []) if str(x).strip()]
    all_units = all_condition_units(state)
    pairs: list[tuple[str, str]] = []
    for unit_id in loop_condition_units(state, loop_obj):
        unit = all_units.get(unit_id)
        if not unit or not is_recognition_valid(unit):
            continue
        review = unit.get("conditionReview") or {}
        if review.get("status") != "已确认":
            continue
        mechanisms = (unit.get("recognition") or {}).get("mechanisms") or []
        candidates = [
            item
            for item in mechanisms
            if isinstance(item, dict)
            and item.get("origin") == "engine"
            and not (item.get("source") == "人工" and item.get("status") == "排除")
        ]
        for dm in dms:
            for item in candidates:
                if same_mechanism(str(item.get("name") or ""), dm):
                    pair = (unit_id, dm)
                    if pair not in pairs:
                        pairs.append(pair)
                    break
    return pairs
