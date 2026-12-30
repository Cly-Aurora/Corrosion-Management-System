"""旧工作区只读体检与导入闸门。

不迁移、不清洗旧状态；调用方只可读取报告或拒绝导入。迁移属于独立计划。
"""
from __future__ import annotations

import math
from typing import Any

from .condition_review import LINING_FIELDS

_OWNER_SUFFIXES: tuple[str, ...] = (
    "顶部", "底部", "管程", "壳程", "管箱", "筒体", "封头", "入口", "出口",
)
_PHYSICAL_PART_NAMES = frozenset({"筒体", "封头", "列管", "夹套"})


class LegacyWorkspaceError(ValueError):
    """旧模型工作区拒绝被普通导入直接覆盖。"""

    def __init__(self, report: dict[str, Any]) -> None:
        self.report = report
        super().__init__("旧工作区模型不可直接导入，未修改任何数据：" + report["summary"])


def _assets(state: dict[str, Any]) -> list[dict[str, Any]]:
    return [a for a in (state or {}).get("equipment", []) or [] if isinstance(a, dict) and a.get("id")]


def _resolve_owner(raw: Any, asset_ids: set[str]) -> str | None:
    text = str(raw or "").strip().split("@", 1)[0]
    if not text:
        return None
    candidates = [text]
    for suffix in _OWNER_SUFFIXES:
        if text.endswith(suffix) and len(text) > len(suffix):
            candidates.append(text[: -len(suffix)])
    for candidate in candidates:
        if candidate in asset_ids:
            return candidate
    return None


def _confirmed_lining_valid(values: dict[str, Any]) -> bool:
    present = values.get("liningPresent")
    material = values.get("liningMaterial")
    thickness = values.get("liningThicknessMm")
    if present is True:
        if not isinstance(material, str) or not material.strip():
            return False
        return (
            isinstance(thickness, (int, float))
            and not isinstance(thickness, bool)
            and math.isfinite(float(thickness))
            and float(thickness) > 0
        )
    if present is False:
        return material is None and thickness is None
    return False


def _pending_lining_valid(values: dict[str, Any]) -> bool:
    present = values.get("liningPresent")
    material = values.get("liningMaterial")
    thickness = values.get("liningThicknessMm")
    if present is not None:
        return False
    if material is not None and not isinstance(material, str):
        return False
    if thickness is None:
        return True
    return (
        isinstance(thickness, (int, float))
        and not isinstance(thickness, bool)
        and math.isfinite(float(thickness))
        and float(thickness) > 0
    )


def inspect_legacy_workspace(state: dict[str, Any] | None) -> dict[str, Any]:
    """纯函数体检：返回 JSON 可序列化的旧模型问题清单与计数。"""
    state_obj = state if isinstance(state, dict) else {}
    assets = _assets(state_obj)
    asset_ids = {str(a["id"]) for a in assets}
    side_suffix_assets: list[str] = []
    side_suffix_parts: list[str] = []
    side_suffix_cmls: list[str] = []
    legacy_lining_parts: list[str] = []
    lining_part_ids: set[str] = set()
    legacy_missing_lining_fields: list[str] = []

    for asset in assets:
        aid = str(asset.get("id") or "")
        if not asset.get("isPipe") and aid.endswith(("管程", "壳程")) and not asset.get("sideScheme"):
            side_suffix_assets.append(aid)
        if asset.get("isPipe"):
            continue
        for part in asset.get("parts", []) or []:
            if not isinstance(part, dict):
                continue
            pid = str(part.get("id") or "")
            part_name = str(part.get("partName") or "").strip()
            if part_name == "衬里":
                legacy_lining_parts.append(pid or f"{aid}:part")
                if pid:
                    lining_part_ids.add(pid)
            elif part_name in _PHYSICAL_PART_NAMES:
                review = part.get("conditionReview")
                values = review.get("values") if isinstance(review, dict) and isinstance(review.get("values"), dict) else None
                if not isinstance(values, dict) or any(field not in values for field in LINING_FIELDS):
                    legacy_missing_lining_fields.append(pid or f"{aid}/{part_name}")
                elif isinstance(review, dict) and review.get("status") == "已确认":
                    if not _confirmed_lining_valid(values):
                        legacy_missing_lining_fields.append(pid or f"{aid}/{part_name}")
                elif not isinstance(review, dict) or not _pending_lining_valid(values):
                    legacy_missing_lining_fields.append(pid or f"{aid}/{part_name}")
            part_asset = str(part.get("assetId") or "")
            if pid.endswith(("管程", "壳程")) or any(marker in pid for marker in ("管程", "壳程")) or part_asset.endswith(("管程", "壳程")):
                side_suffix_parts.append(pid or f"{aid}:part")
    legacy_lining_cmls: list[str] = []
    for cml in state_obj.get("cmls", []) or []:
        if not isinstance(cml, dict):
            continue
        name = str(cml.get("name") or "")
        asset_id = str(cml.get("assetId") or "")
        unit_id = str(cml.get("conditionUnitId") or "")
        if (
            str(cml.get("partName") or "").strip() == "衬里"
            or name.endswith("-衬里")
            or unit_id in lining_part_ids
            or unit_id.endswith("-衬里")
        ):
            legacy_lining_cmls.append(name or f"{asset_id}:cml")
        if any(marker in name for marker in ("管程", "壳程")) or asset_id.endswith(("管程", "壳程")) or unit_id.endswith(("管程", "壳程")):
            side_suffix_cmls.append(name or f"{asset_id}:cml")

    unmarked_members: list[dict[str, Any]] = []
    ghost_members: list[dict[str, Any]] = []
    legacy_lining_members: list[dict[str, Any]] = []
    expected_loop_ids: dict[str, set[str]] = {aid: set() for aid in asset_ids}
    loops = state_obj.get("loops", {}) or {}
    for lid, loop in loops.items():
        if not isinstance(loop, dict):
            continue
        for index, member in enumerate(loop.get("members", []) or []):
            if not isinstance(member, dict):
                continue
            tag = str(member.get("tag") or "")
            member_part_id = str(member.get("partId") or "").split("@", 1)[0]
            if (
                str(member.get("partName") or "").strip() == "衬里"
                or member_part_id in lining_part_ids
                or member_part_id.endswith("-衬里")
                or tag.split("@", 1)[0].endswith("-衬里")
            ):
                legacy_lining_members.append({"loopId": str(lid), "tag": tag, "index": index})
            raw_asset_id = str(member.get("assetId") or "")
            owner = _resolve_owner(raw_asset_id, asset_ids) if raw_asset_id else None
            if owner is None:
                owner = _resolve_owner(tag, asset_ids)
            if not member.get("memberKind") or not member.get("origin"):
                unmarked_members.append({"loopId": str(lid), "tag": tag, "index": index})
            if owner is None:
                ghost_members.append({
                    "loopId": str(lid), "tag": tag, "assetId": raw_asset_id or tag, "index": index,
                })
            else:
                expected_loop_ids.setdefault(owner, set()).add(str(lid))

    loop_id_mismatches: list[dict[str, Any]] = []
    for asset in assets:
        aid = str(asset["id"])
        expected = sorted(expected_loop_ids.get(aid, set()))
        stored_raw = asset.get("loopIds")
        stored = sorted({str(x) for x in stored_raw}) if isinstance(stored_raw, list) else None
        stored_primary = str(asset.get("loopId") or "")
        expected_primary = expected[0] if expected else ""
        # 对从未有回路关系的极简空 fixture 不误报；只要有旧 loopId、旧成员或显式 loopIds 就核对。
        has_relation_history = bool(
            expected or stored_raw is not None or stored_primary or asset.get("loopIds")
        )
        if has_relation_history and (stored != expected or stored_primary != expected_primary):
            loop_id_mismatches.append({
                "assetId": aid,
                "storedLoopIds": stored if stored is not None else [],
                "storedLoopId": stored_primary,
                "expectedLoopIds": expected,
                "expectedLoopId": expected_primary,
            })

    counts = {
        "sideSuffixAssets": len(side_suffix_assets),
        "sideSuffixParts": len(side_suffix_parts),
        "sideSuffixCmls": len(side_suffix_cmls),
        "legacyUnmarkedMembers": len(unmarked_members),
        "ghostMembers": len(ghost_members),
        "loopIdMismatches": len(loop_id_mismatches),
        "legacyLiningParts": len(legacy_lining_parts),
        "legacyLiningCmls": len(legacy_lining_cmls),
        "legacyLiningMembers": len(legacy_lining_members),
        "legacyMissingLiningFields": len(legacy_missing_lining_fields),
    }
    issues: list[dict[str, Any]] = []
    if side_suffix_assets:
        issues.append({"code": "legacy_suffix_asset", "ids": side_suffix_assets})
    if side_suffix_parts:
        issues.append({"code": "legacy_suffix_part", "ids": side_suffix_parts})
    if side_suffix_cmls:
        issues.append({"code": "legacy_suffix_cml", "ids": side_suffix_cmls})
    if unmarked_members:
        issues.append({"code": "legacy_unmarked_members", "count": len(unmarked_members)})
    if ghost_members:
        issues.append({"code": "ghost_members", "ids": [m["tag"] for m in ghost_members]})
    if loop_id_mismatches:
        issues.append({"code": "loop_id_mismatch", "ids": [m["assetId"] for m in loop_id_mismatches]})
    if legacy_lining_parts:
        issues.append({"code": "legacy_lining_part", "ids": legacy_lining_parts})
    if legacy_lining_cmls:
        issues.append({"code": "legacy_lining_cml", "ids": legacy_lining_cmls})
    if legacy_lining_members:
        issues.append({"code": "legacy_lining_member", "ids": [m["tag"] for m in legacy_lining_members]})
    if legacy_missing_lining_fields:
        issues.append({"code": "legacy_missing_lining_fields", "ids": legacy_missing_lining_fields})

    ghost_tags = list(dict.fromkeys(m["tag"] for m in ghost_members))
    unmarked_tags = list(dict.fromkeys(m["tag"] for m in unmarked_members))
    parts: list[str] = []
    if counts["legacyUnmarkedMembers"]:
        parts.append(
            f"旧式未标记成员 {counts['legacyUnmarkedMembers']} 条"
            f"（{', '.join(unmarked_tags[:8])}{' 等' if len(unmarked_tags) > 8 else ''}）"
        )
    if ghost_tags:
        parts.append(
            f"幽灵成员 {counts['ghostMembers']} 条"
            f"（{', '.join(ghost_tags[:8])}{' 等' if len(ghost_tags) > 8 else ''}）"
        )
    if counts["sideSuffixAssets"] or counts["sideSuffixParts"] or counts["sideSuffixCmls"]:
        ids = list(dict.fromkeys(side_suffix_assets + side_suffix_parts + side_suffix_cmls))
        parts.append(f"旧侧别后缀资产/部件/CML {len(ids)} 项（{', '.join(ids[:8])}）")
    if counts["loopIdMismatches"]:
        parts.append(f"loopIds/loopId 与成员不一致 {counts['loopIdMismatches']} 项")
    if legacy_lining_parts or legacy_lining_cmls or legacy_lining_members:
        parts.append(
            f"旧衬里部件/专属CML/成员 {len(legacy_lining_parts)}/{len(legacy_lining_cmls)}/{len(legacy_lining_members)} 项"
        )
    if legacy_missing_lining_fields:
        parts.append(f"四类部件缺衬里三字段或旧确认未规范化 {len(legacy_missing_lining_fields)} 项")
    summary = "；".join(parts) if parts else "未发现旧模型问题"
    report = {
        "legacy": bool(issues),
        "issues": issues,
        "counts": counts,
        "summary": summary,
        "sideSuffixAssets": side_suffix_assets,
        "sideSuffixParts": side_suffix_parts,
        "sideSuffixCmls": side_suffix_cmls,
        "legacyUnmarkedMembers": unmarked_members,
        "ghostMembers": ghost_members,
        "orphanMembers": ghost_members,
        "loopIdMismatches": loop_id_mismatches,
        "legacyLiningParts": legacy_lining_parts,
        "legacyLiningCmls": legacy_lining_cmls,
        "legacyLiningMembers": legacy_lining_members,
        "legacyMissingLiningFields": legacy_missing_lining_fields,
    }
    return report
