"""旧衬里独立部件 → 四类母体部件工况项的一次性纯迁移。

本模块只依赖纯规则/元数据模块，不导入 store/repository/importer；所有历史守卫
在改动前完成，失败时输入 state 保持全等。
"""
from __future__ import annotations

import copy
import math
from typing import Any, Iterator

from .condition_review import LINING_FIELDS, compute_input_fingerprint, new_condition_review
from .loop_metadata import derive_loop_ids, recompute_loop_metadata


PHYSICAL_PART_NAMES = frozenset({"筒体", "封头", "列管", "夹套"})

_PRISTINE_CML_KEYS = frozenset({
    "name", "desc", "type", "drain", "maxCr", "charTk", "evaCol", "evaRow",
    "method", "status", "assetId", "drawing", "renewal", "lastDate", "partName",
    "position", "lastValue", "measuredJit", "conditionUnitId", "renewalEstimated",
})


class LiningMigrationError(ValueError):
    """旧衬里对象带有确认/识别/测量/人工成员等历史，拒绝自动迁移。"""


def _text(value: Any) -> str:
    return str(value or "").strip()


def _finite_positive(value: Any) -> float | None:
    if value is None or isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return number if math.isfinite(number) and number > 0 else None


def _nonempty(value: Any) -> bool:
    if value is None:
        return False
    if isinstance(value, str):
        return bool(value.strip())
    if isinstance(value, (list, tuple, set, dict)):
        return bool(value)
    return True


def _is_lining_part(part: Any) -> bool:
    return isinstance(part, dict) and _text(part.get("partName")) == "衬里"


def _is_lining_cml(cml: Any, lining_part_ids: set[str]) -> bool:
    if not isinstance(cml, dict):
        return False
    unit_id = _text(cml.get("conditionUnitId"))
    return (
        _text(cml.get("partName")) == "衬里"
        or _text(cml.get("name")).endswith("-衬里")
        or unit_id in lining_part_ids
        or unit_id.endswith("-衬里")
    )


def _is_lining_member(member: Any, lining_part_ids: set[str]) -> bool:
    if not isinstance(member, dict):
        return False
    part_id = _text(member.get("partId")).split("@", 1)[0]
    tag_base = _text(member.get("tag")).split("@", 1)[0]
    return (
        _text(member.get("partName")) == "衬里"
        or part_id in lining_part_ids
        or part_id.endswith("-衬里")
        or tag_base.endswith("-衬里")
    )


def _walk_strings(value: Any) -> Iterator[str]:
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for item in value.values():
            yield from _walk_strings(item)
    elif isinstance(value, (list, tuple, set)):
        for item in value:
            yield from _walk_strings(item)


def _references(state: dict[str, Any], part_ids: set[str], cml_names: set[str]) -> list[str]:
    """扫描 task/eCH/IOW/triggerEvidence 等关联对象中的精确字符串引用。"""
    hits: list[str] = []

    def inspect(value: Any) -> None:
        for raw in _walk_strings(value):
            token = raw.strip()
            base = token.split("@", 1)[0]
            if token in cml_names:
                hits.append(token)
            elif token in part_ids or base in part_ids:
                hits.append(base)

    for loop in (state.get("loops") or {}).values():
        if not isinstance(loop, dict):
            continue
        for key, value in loop.items():
            if key == "members":
                continue
            inspect(value)
    inspect(state.get("echs") or [])
    for cml in state.get("cmls") or []:
        if isinstance(cml, dict) and _text(cml.get("name")) in cml_names:
            continue
        inspect(cml)
    return list(dict.fromkeys(hits))


def _confirmed_lining_valid(values: dict[str, Any]) -> bool:
    present = values.get("liningPresent")
    material = values.get("liningMaterial")
    thickness = values.get("liningThicknessMm")
    if present is True:
        return (
            isinstance(material, str)
            and bool(material.strip())
            and _finite_positive(thickness) is not None
        )
    if present is False:
        return material is None and thickness is None
    return False


def _pending_lining_valid(values: dict[str, Any]) -> bool:
    material = values.get("liningMaterial")
    thickness = values.get("liningThicknessMm")
    if values.get("liningPresent") is not None:
        return False
    if material is not None and not isinstance(material, str):
        return False
    if thickness is None:
        return True
    return _finite_positive(thickness) is not None


def _counts(state: dict[str, Any]) -> dict[str, Any]:
    assets = [a for a in state.get("equipment", []) or [] if isinstance(a, dict)]
    equipment = [a for a in assets if not a.get("isPipe")]
    parts = [p for a in equipment for p in (a.get("parts") or []) if isinstance(p, dict)]
    mounted = {
        _text(member.get("partId"))
        for loop in (state.get("loops") or {}).values()
        if isinstance(loop, dict)
        for member in (loop.get("members") or [])
        if isinstance(member, dict) and member.get("memberKind") == "part" and _text(member.get("partId"))
    }
    member_counts = {
        str(lid): len(loop.get("members") or [])
        for lid, loop in (state.get("loops") or {}).items()
        if isinstance(loop, dict)
    }
    return {
        "equipment": len(equipment),
        "pipes": len(assets) - len(equipment),
        "assets": len(assets),
        "parts": len(parts),
        "cmls": len(state.get("cmls") or []),
        "members": sum(member_counts.values()),
        "membersByLoop": member_counts,
        "unmountedPartCount": sum(
            1 for part in parts if _text(part.get("id")) and _text(part.get("id")) not in mounted
        ),
    }


def _guard_old_lining_part(asset_id: str, part: dict[str, Any]) -> None:
    pid = _text(part.get("id")) or f"{asset_id}:lining"
    review = part.get("conditionReview")
    if review is not None and not isinstance(review, dict):
        raise LiningMigrationError(f"旧衬里部件 {pid} 的工况结构未知，拒绝迁移")
    if isinstance(review, dict) and review.get("status") not in (None, "待确定"):
        raise LiningMigrationError(f"旧衬里部件 {pid} 已被确认，存在工况历史，拒绝自动迁移")
    for key in ("recognition", "sourceConflict"):
        if _nonempty(part.get(key)):
            raise LiningMigrationError(f"旧衬里部件 {pid} 含非空 {key}，拒绝自动迁移")
    for key in ("recognizedMechanisms", "effectiveMechanisms", "mechs"):
        if _nonempty(part.get(key)):
            raise LiningMigrationError(f"旧衬里部件 {pid} 含非空 {key}/人工裁定，拒绝自动迁移")


def _guard_lining_cml(cml: dict[str, Any]) -> None:
    name = _text(cml.get("name")) or "<unnamed>"
    if cml.get("status") != "待实测":
        raise LiningMigrationError(f"旧衬里 CML {name} 状态不是原始待实测，拒绝删除")
    char_tk = cml.get("charTk")
    last_value = cml.get("lastValue")
    if (
        isinstance(char_tk, bool) or isinstance(last_value, bool)
        or not isinstance(char_tk, (int, float)) or not isinstance(last_value, (int, float))
        or not math.isfinite(float(char_tk)) or not math.isfinite(float(last_value))
        or abs(float(last_value) - float(char_tk)) > 1e-9
    ):
        raise LiningMigrationError(f"旧衬里 CML {name} 已有实测值，拒绝删除")
    max_cr = cml.get("maxCr")
    if (
        isinstance(max_cr, bool) or not isinstance(max_cr, (int, float))
        or abs(float(max_cr) - 0.1) > 1e-9
    ):
        raise LiningMigrationError(f"旧衬里 CML {name} maxCr 不是原始默认 0.1，拒绝删除")
    extra = {
        key for key, value in cml.items()
        if key not in _PRISTINE_CML_KEYS and _nonempty(value)
    }
    if extra:
        raise LiningMigrationError(
            f"旧衬里 CML {name} 含未知/历史非空字段 {sorted(extra)}，拒绝删除"
        )


def _candidate_from_old_part(part: dict[str, Any]) -> dict[str, Any]:
    material = part.get("material")
    material_text = _text(material)
    raw_material = material_text
    thickness = _finite_positive(part.get("nominalTk"))
    raw_thickness = part.get("nominalTkRaw")
    return {
        "material": material_text or None,
        "thicknessMm": thickness,
        "sourceText": {
            "liningMaterialRaw": raw_material,
            "liningThicknessRaw": "" if raw_thickness is None else _text(raw_thickness),
        },
    }


def _empty_candidate() -> dict[str, Any]:
    return {
        "material": None,
        "thicknessMm": None,
        "sourceText": {"liningMaterialRaw": "", "liningThicknessRaw": ""},
    }


def migrate_lining_to_condition(state: dict[str, Any]) -> dict[str, Any]:
    """先执行全量守卫，再在副本上转换；成功后就地更新原 state，失败原 state 全等。"""
    if not isinstance(state, dict):
        raise LiningMigrationError("工作区 state 必须是对象")
    original = state
    work = copy.deepcopy(state)
    assets = [a for a in original.get("equipment", []) or [] if isinstance(a, dict)]
    loops = original.get("loops") if isinstance(original.get("loops"), dict) else {}
    cmls = [c for c in original.get("cmls", []) or [] if isinstance(c, dict)]

    lining_parts: list[tuple[dict[str, Any], dict[str, Any]]] = []
    for asset in assets:
        if asset.get("isPipe"):
            continue
        found = [p for p in asset.get("parts", []) or [] if _is_lining_part(p)]
        if len(found) > 1:
            raise LiningMigrationError(f"资产 {asset.get('id')} 存在多个旧衬里部件，无法判断候选来源")
        if found:
            lining_parts.append((asset, found[0]))
            _guard_old_lining_part(_text(asset.get("id")), found[0])
    lining_part_ids = {
        _text(part.get("id")) for _, part in lining_parts if _text(part.get("id"))
    }
    lining_cmls = [c for c in cmls if _is_lining_cml(c, lining_part_ids)]
    lining_cml_names = {_text(c.get("name")) for c in lining_cmls if _text(c.get("name"))}
    for cml in lining_cmls:
        _guard_lining_cml(cml)
    for loop_id, loop in loops.items():
        if not isinstance(loop, dict):
            continue
        for member in loop.get("members", []) or []:
            if not _is_lining_member(member, lining_part_ids):
                continue
            origin = member.get("origin")
            if origin not in {"ledger", "fallback"}:
                raise LiningMigrationError(
                    f"回路 {loop_id} 的旧衬里成员 {member.get('tag') or member.get('partId')} "
                    f"来源为 {origin!r}，不是可删除的机器成员，拒绝迁移"
                )
    referenced = _references(original, lining_part_ids, lining_cml_names)
    if referenced:
        raise LiningMigrationError(
            "任务/eCH/IOW/triggerEvidence 等对象仍精确引用旧衬里部件或旧 CML："
            + "、".join(referenced)
        )
    for asset in assets:
        if asset.get("isPipe"):
            continue
        for part in asset.get("parts", []) or []:
            if not isinstance(part, dict) or _is_lining_part(part) or _text(part.get("partName")) not in PHYSICAL_PART_NAMES:
                continue
            review = part.get("conditionReview")
            values = review.get("values") if isinstance(review, dict) and isinstance(review.get("values"), dict) else {}
            if all(field in values for field in LINING_FIELDS) and isinstance(review, dict):
                valid = (
                    _confirmed_lining_valid(values)
                    if review.get("status") == "已确认"
                    else _pending_lining_valid(values)
                )
                if not valid:
                    raise LiningMigrationError(
                        f"部件 {part.get('id')} 的衬里三字段不是规范新状态，拒绝自动迁移"
                    )

    report: dict[str, Any] = {
        "changed": False,
        "removedParts": [],
        "updatedParts": [],
        "removedCmls": [],
        "removedMembers": [],
        "candidates": {},
        "countsBefore": _counts(original),
        "countsAfter": {},
    }
    removed_part_ids: set[str] = set()

    for asset in work.get("equipment", []) or []:
        if not isinstance(asset, dict) or asset.get("isPipe"):
            continue
        aid = _text(asset.get("id"))
        parts = [p for p in asset.get("parts", []) or [] if isinstance(p, dict)]
        old_lining = next((p for p in parts if _is_lining_part(p)), None)
        existing_candidate = asset.get("liningCandidate")
        if old_lining is not None:
            candidate = _candidate_from_old_part(old_lining)
        elif isinstance(existing_candidate, dict):
            candidate = copy.deepcopy(existing_candidate)
        else:
            candidate = _empty_candidate()
        report["candidates"][aid] = copy.deepcopy(candidate)
        if asset.get("liningCandidate") != candidate:
            asset["liningCandidate"] = candidate

        kept: list[dict[str, Any]] = []
        for part in parts:
            pid = _text(part.get("id"))
            if _is_lining_part(part):
                removed_part_ids.add(pid)
                report["removedParts"].append(pid)
                continue
            if _text(part.get("partName")) not in PHYSICAL_PART_NAMES:
                kept.append(part)
                continue
            review = part.get("conditionReview")
            if not isinstance(review, dict):
                base_values = {
                    "material": part.get("material"),
                    "corrosionAllowanceMm": part.get("ca"),
                    "liningMaterial": candidate.get("material"),
                    "liningThicknessMm": candidate.get("thicknessMm"),
                }
                review = new_condition_review(
                    {
                        "values": base_values,
                        "sourceText": {
                            "liningMaterialRaw": candidate.get("sourceText", {}).get("liningMaterialRaw", ""),
                            "liningThicknessRaw": candidate.get("sourceText", {}).get("liningThicknessRaw", ""),
                        },
                    },
                    include_lining=True,
                )
                part["conditionReview"] = review
                report["updatedParts"].append(pid)
                kept.append(part)
                continue
            values = review.get("values")
            if not isinstance(values, dict):
                values = {}
                review["values"] = values
            if all(field in values for field in LINING_FIELDS):
                kept.append(part)
                continue
            old_review = copy.deepcopy(review)
            if review.get("status") == "已确认":
                values["liningPresent"] = False
                values["liningMaterial"] = None
                values["liningThicknessMm"] = None
            else:
                values["liningPresent"] = None
                values["liningMaterial"] = candidate.get("material")
                values["liningThicknessMm"] = candidate.get("thicknessMm")
                source = review.get("sourceText") if isinstance(review.get("sourceText"), dict) else {}
                candidate_source = candidate.get("sourceText") if isinstance(candidate.get("sourceText"), dict) else {}
                source["liningMaterialRaw"] = candidate_source.get("liningMaterialRaw", "")
                source["liningThicknessRaw"] = candidate_source.get("liningThicknessRaw", "")
                review["sourceText"] = source
                review["inputFingerprint"] = compute_input_fingerprint(values)
            if review != old_review:
                report["updatedParts"].append(pid)
            kept.append(part)
        asset["parts"] = kept

    old_cml_names = {_text(c.get("name")) for c in lining_cmls}
    work["cmls"] = [
        c for c in work.get("cmls", []) or []
        if not (isinstance(c, dict) and _text(c.get("name")) in old_cml_names)
    ]
    report["removedCmls"] = sorted(old_cml_names)

    for loop_id, loop in (work.get("loops") or {}).items():
        if not isinstance(loop, dict):
            continue
        members = []
        for member in loop.get("members", []) or []:
            if _is_lining_member(member, lining_part_ids) or _is_lining_member(member, removed_part_ids):
                report["removedMembers"].append({
                    "loopId": str(loop_id),
                    "tag": _text(member.get("tag")),
                    "partId": _text(member.get("partId")),
                })
            else:
                members.append(member)
        loop["members"] = members
        recompute_loop_metadata(loop)
    derive_loop_ids(work)
    report["countsAfter"] = _counts(work)
    report["changed"] = work != original
    if report["changed"]:
        original.clear()
        original.update(work)
    return report
