"""ORM ↔ 工作区状态字典的无损映射与增量同步。

设计约束：
- 只操作传入的 SQLAlchemy `Session`，绝不触碰模块级全局状态，也不调用 `session.commit()`。
- 核心业务结构全部读写规范化关系表；JSONB 仅用于明确白名单的叶子列。
- 派生字段（loop.material/temps/status/mechanisms/mechanismCodes、asset.loopId/loopIds、
  member.mechCodes、task.dmCodes）在 `orm_to_state()` 中由既有纯函数重算。
- 所有未知/未来扩展键通过 `extra_metadata` / `extra_values` / `raw_extra` 无损保留，不静默丢弃。
"""
from __future__ import annotations

import copy
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..condition_review import is_recognition_valid
from ..loop_metadata import derive_loop_ids, recompute_loop_metadata
from ..recognition_adapter import effective_mechanism_names
from ..temperature_value import parse_temperature_storage
from .models import (
    CmlPointORM,
    ConditionReviewORM,
    ConditionUnitORM,
    CorrosionLoopORM,
    DamageMechanismORM,
    EchRecordORM,
    EquipmentAssetORM,
    InspectionTaskORM,
    IowLinkedMechanismORM,
    LoopIowORM,
    LoopMechanismEntryORM,
    LoopMemberORM,
    MultiMediumReviewORM,
    RecognitionMechanismORM,
    TaskConditionUnitORM,
    TaskDueDateHistoryORM,
    TaskReturnORM,
    TaskTriggerEvidenceORM,
    TaskVerificationResultORM,
    UnitRecognitionORM,
)

# ---------------------------------------------------------------------------
# Known key sets (any key outside these sets is preserved in extra_metadata)
# ---------------------------------------------------------------------------

_LOOP_KNOWN_KEYS = frozenset({
    "id", "name", "plant", "process", "processDesc", "seq", "effective",
    "corrosion", "description", "ledger", "origin", "source", "modified",
    "material", "temps", "status", "mechanisms", "mechanismCodes",
    "declaredMechanisms", "excludedMechanisms", "members", "iows", "tasks",
})

_MEMBER_KNOWN_KEYS = frozenset({
    "tag", "name", "assetId", "partId", "conditionUnitId", "partName",
    "memberKind", "kind", "scopeSide", "scopeLabel", "scopeStatus", "origin",
    "material", "temp", "mech", "riskEval", "ledgerRow", "ledgerTag", "pfd",
    "iow", "riskMatrix", "caseFix", "caseIssue", "caseTime", "dataIncomplete",
    "daily", "major", "mechExcluded", "mechCodes",
})

_IOW_KNOWN_KEYS = frozenset({
    "id", "variable", "unit", "tag", "value", "tMin", "tMax", "iMin", "iMax",
    "status", "cumHours", "exceedCount", "source", "linkedDms",
})

_EQ_KNOWN_KEYS = frozenset({
    "id", "short", "group", "sapType", "material", "start", "active", "status",
    "sap", "hierarchy", "description", "reason", "critical", "hemp",
    "performRbi", "spare", "lastModified", "designP", "designT", "workP",
    "workT", "ca", "insulation", "medium", "riskEval", "isPipe", "designLife",
    "pwhtSeed", "dn", "fromTo", "jurisdiction", "lastInspection",
    "manufacturer", "mfr", "nextInspection", "nominalTk", "note", "partNo",
    "safetyGrade", "section", "serial", "sideNote", "sideScheme", "supplier",
    "liningCandidate", "partRecognition", "sideEvidence", "sideSnapshots",
    "parts", "loopId", "loopIds", "conditionReview", "recognition",
    "recognizedMechanisms", "effectiveMechanisms", "sourceConflict",
    "multiMediumReview",
})

_PART_KNOWN_KEYS = frozenset({
    "id", "assetId", "partName", "side", "material", "nominalTk", "nominalTkRaw",
    "nominalTkBySide", "ca", "cmlName", "identification", "scopeCoverageStatus",
    "scopeSides", "mechs", "sourceConflict", "conditionReview",
    "multiMediumReview", "recognition", "recognizedMechanisms",
    "effectiveMechanisms", "secondarySurface",
})

_SEC_KNOWN_KEYS = frozenset({
    "id", "assetId", "parentPartId", "partName", "side", "surfaceKey",
    "surfaceLabel", "isSecondarySurface", "conditionReview", "recognition",
    "recognizedMechanisms", "effectiveMechanisms", "sourceConflict",
})

_CR_VALUE_CORE_KEYS = frozenset({
    "material", "medium", "operatingTemperatureC", "operatingPressureMpa",
    "corrosionAllowanceMm", "designLifeYears", "insulated", "pwht",
})
_CR_VALUE_LINING_KEYS = frozenset({
    "liningPresent", "liningMaterial", "liningThicknessMm",
})
_CR_VALUE_KNOWN_KEYS = _CR_VALUE_CORE_KEYS | _CR_VALUE_LINING_KEYS

_REC_KNOWN_KEYS = frozenset({
    "basisRevision", "generatedAt", "inputFingerprint", "surfaceLabel",
    "wettedMaterial", "wettedMaterialRole", "archived", "invalidatedAt",
    "mechanisms",
})

_REC_MECH_KNOWN_KEYS = frozenset({
    "code", "name", "source", "status", "origin", "reason", "decidedBy",
    "decidedAt", "engineStatus", "evidenceLevel", "morphology",
    "recommendedNdt", "confirmationGate", "confirmationStatus",
    "factorMatrix", "matchedTriggers", "missingChecks", "contradictions",
    "sides", "temperatureAssessment",
})

_CML_KNOWN_KEYS = frozenset({
    "name", "assetId", "conditionUnitId", "partName", "type", "desc", "drain",
    "charTk", "renewal", "renewalEstimated", "method", "measuredJit", "status",
    "position", "drawing", "maxCr", "lastValue", "lastDate", "evaRow", "evaCol",
})

_ECH_SCALAR_KEYS = frozenset({
    "id", "equipment", "conditionDate", "event", "description", "status",
    "template", "scope", "scopeDesc", "narrative", "approvedBy", "approvedAt",
    "thicknessSource",
})

_TASK_KNOWN_KEYS = frozenset({
    "id", "loopId", "taskType", "dm", "dmCodes", "desc", "method", "interval",
    "dueDate", "doneDate", "ech", "status", "triggerType", "targetFields",
    "assetIds", "componentTags", "conditionUnitIds", "returns",
    "dueDateHistory", "triggerEvidence", "verificationResult", "latestReturn",
})

_RETURN_KNOWN_KEYS = frozenset({
    "returnId", "doneDate", "measuredThickness", "thicknessSource", "ech",
    "cmlName", "conclusion", "inspector", "previousThickness", "previousDate",
    "deltaDays", "currentRate", "recordedAt",
})

_DDH_KNOWN_KEYS = frozenset({
    "from", "to", "source", "changedBy", "reason", "advancedDays",
    "iowId", "iowStatus", "changedAt",
})

_TEV_KNOWN_KEYS = frozenset({"type", "summary", "detectedAt", "snapshot"})

_VER_KNOWN_KEYS = frozenset({
    "verifiedTemperatureC", "note", "doneDate", "verifiedBy", "verifiedAt",
    "sourceTaskId", "autoRecognition",
})

_ALLOWED_THICKNESS_SOURCES = frozenset({"日常巡检", "大修", "定检", "年度测厚"})
_ALLOWED_TASK_TYPES = frozenset({"测厚任务", "数据核实任务"})
_ALLOWED_TASK_STATUSES = frozenset({"待确认", "在期", "超期", "已闭环", "已驳回"})
_ALLOWED_IOW_STATUSES = frozenset({"正常", "偏离", "越界", "未知"})
_ALLOWED_CR_STATUSES = frozenset({"待确定", "已确认"})

_INTERNAL_PRESENCE_KEYS = frozenset({
    "__unresolvedConditionUnitIds",
    "__conditionUnitIdOrder",
    "__rawAssetId",
    "__rawConditionUnitId",
    "__optionalKeys",
    "__hasLiningNull",
    "__hasDeclared",
    "__hasExcluded",
    "__hasTaskUnitIds",
    "__hasTargetFields",
    "__hasVerificationKey",
    "__hasRecMechKeys",
    "__hasMaterialKey",
})


# ---------------------------------------------------------------------------
# Small encoding / decoding helpers
# ---------------------------------------------------------------------------


def _str_or_empty(val: Any) -> str:
    return "" if val is None else str(val)


def _opt_str(val: Any) -> str | None:
    if val is None:
        return None
    return str(val)


def _opt_nonempty_str(val: Any) -> str | None:
    if val is None:
        return None
    text = str(val).strip()
    return text or None


def _opt_float(val: Any) -> float | None:
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        return float(val)
    try:
        return float(val)
    except (TypeError, ValueError):
        return None


def _opt_int(val: Any) -> int | None:
    if val is None or isinstance(val, bool):
        return None
    try:
        return int(val)
    except (TypeError, ValueError):
        return None


def _opt_bool(val: Any) -> bool | None:
    return val if isinstance(val, bool) else None


def _encode_temp(val: Any) -> str | None:
    if val is None:
        return None
    if isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        return repr(float(val))
    text = str(val).strip()
    return text or None


def _decode_temp(raw: str | None) -> float | str | None:
    if raw is None:
        return None
    parsed = parse_temperature_storage(raw)
    if parsed is not None:
        return parsed
    return raw


def _extra_keys(src: dict[str, Any], known: frozenset[str]) -> dict[str, Any]:
    return {k: copy.deepcopy(v) for k, v in src.items() if k not in known}


def _clean_extra(extra: dict[str, Any] | None) -> dict[str, Any]:
    if not isinstance(extra, dict):
        return {}
    return {k: copy.deepcopy(v) for k, v in extra.items() if k not in _INTERNAL_PRESENCE_KEYS}


def _safe_replace_extra(existing: dict[str, Any] | None, updates: dict[str, Any]) -> dict[str, Any] | None:
    merged = dict(existing) if isinstance(existing, dict) else {}
    merged.update(updates)
    return merged or None


# ---------------------------------------------------------------------------
# Reference dictionary
# ---------------------------------------------------------------------------


def load_mechanisms_from_session(session: Session) -> list[dict[str, Any]]:
    rows = session.execute(select(DamageMechanismORM)).scalars().all()
    items = [copy.deepcopy(r.payload) for r in rows]
    return sorted(items, key=lambda x: int(str(x.get("code", "5.0")).split(".")[-1]))


# ---------------------------------------------------------------------------
# ORM -> state dict
# ---------------------------------------------------------------------------


def _build_condition_review_dict(row: ConditionReviewORM) -> dict[str, Any]:
    values: dict[str, Any] = {
        "material": row.material_value,
        "medium": row.medium_value,
        "operatingTemperatureC": _decode_temp(row.operating_temperature_c),
        "operatingPressureMpa": row.operating_pressure_mpa,
        "insulated": row.insulated,
        "pwht": row.pwht,
        "corrosionAllowanceMm": row.corrosion_allowance_mm,
        "designLifeYears": row.design_life_years,
    }
    if row.has_lining_fields:
        values["liningPresent"] = row.lining_present
        values["liningMaterial"] = row.lining_material
        values["liningThicknessMm"] = row.lining_thickness_mm
    if isinstance(row.extra_values, dict):
        for k, v in row.extra_values.items():
            values[k] = copy.deepcopy(v)
    return {
        "status": row.status,
        "values": values,
        "sourceText": copy.deepcopy(row.source_text) if isinstance(row.source_text, dict) else {"insulation": "", "temperatureRaw": ""},
        "confirmedBy": row.confirmed_by,
        "confirmedAt": row.confirmed_at,
        "confirmedSource": row.confirmed_source,
        "revision": int(row.revision or 0),
        "inputFingerprint": row.input_fingerprint or "",
    }


def _build_mmr_dict(row: MultiMediumReviewORM) -> dict[str, Any]:
    return {
        "exists": row.exists,
        "revision": int(row.revision or 0),
        "confirmedBy": row.confirmed_by,
        "confirmedAt": row.confirmed_at,
        "confirmedSource": row.confirmed_source,
    }


def _build_rec_mech_dict(row: RecognitionMechanismORM) -> dict[str, Any]:
    extra = row.extra_metadata if isinstance(row.extra_metadata, dict) else {}
    present = set(extra.get("__optionalKeys") or ())
    item: dict[str, Any] = {
        "code": row.code,
        "name": row.name,
    }
    mapping: list[tuple[str, Any]] = [
        ("source", row.source),
        ("status", row.status),
        ("origin", row.origin),
        ("reason", row.reason),
        ("decidedBy", row.decided_by),
        ("decidedAt", row.decided_at),
        ("engineStatus", row.engine_status),
        ("evidenceLevel", row.evidence_level),
        ("morphology", row.morphology),
        ("recommendedNdt", row.recommended_ndt),
        ("confirmationGate", row.confirmation_gate),
        ("confirmationStatus", row.confirmation_status),
        ("factorMatrix", copy.deepcopy(row.factor_matrix)),
        ("matchedTriggers", copy.deepcopy(row.matched_triggers)),
        ("missingChecks", copy.deepcopy(row.missing_checks)),
        ("contradictions", copy.deepcopy(row.contradictions)),
        ("sides", copy.deepcopy(row.sides)),
        ("temperatureAssessment", copy.deepcopy(row.temperature_assessment)),
    ]
    for key, val in mapping:
        if val is not None or key in present:
            item[key] = val
    for k, v in _clean_extra(extra).items():
        item[k] = v
    return item


def _build_recognition_dict(rec: UnitRecognitionORM, mechs: list[RecognitionMechanismORM]) -> dict[str, Any]:
    extra = rec.extra_metadata if isinstance(rec.extra_metadata, dict) else {}
    out: dict[str, Any] = {
        "mechanisms": [_build_rec_mech_dict(m) for m in mechs],
    }
    for key, val in (
        ("basisRevision", rec.basis_revision),
        ("generatedAt", rec.generated_at),
        ("inputFingerprint", rec.input_fingerprint),
        ("surfaceLabel", rec.surface_label),
        ("wettedMaterial", rec.wetted_material),
        ("wettedMaterialRole", rec.wetted_material_role),
        ("archived", rec.archived),
        ("invalidatedAt", rec.invalidated_at),
    ):
        if val is not None:
            out[key] = val
    for k, v in _clean_extra(extra).items():
        out[k] = v
    return out


def _attach_unit_review_and_recognition(
    target: dict[str, Any],
    unit_id: str,
    cr_map: dict[str, ConditionReviewORM],
    mmr_map: dict[str, MultiMediumReviewORM],
    rec_map: dict[str, UnitRecognitionORM],
    rec_mechs_map: dict[str, list[RecognitionMechanismORM]],
) -> None:
    if unit_id in cr_map:
        target["conditionReview"] = _build_condition_review_dict(cr_map[unit_id])
    if unit_id in mmr_map:
        target["multiMediumReview"] = _build_mmr_dict(mmr_map[unit_id])
    if unit_id in rec_map:
        rec_dict = _build_recognition_dict(rec_map[unit_id], rec_mechs_map.get(unit_id, []))
        target["recognition"] = rec_dict
        items = copy.deepcopy(rec_dict["mechanisms"])
        target["recognizedMechanisms"] = items
        target["effectiveMechanisms"] = (
            effective_mechanism_names(items) if is_recognition_valid(target) else []
        )
    else:
        target["recognizedMechanisms"] = []
        target["effectiveMechanisms"] = []


def orm_to_state(session: Session) -> dict[str, Any]:
    """从规范化 ORM 表加载完整工作区状态字典，并由纯函数重算所有派生字段。"""
    # Load equipment + units
    eq_rows = session.execute(
        select(EquipmentAssetORM).order_by(EquipmentAssetORM.position, EquipmentAssetORM.id)
    ).scalars().all()
    unit_rows = session.execute(
        select(ConditionUnitORM).order_by(ConditionUnitORM.position, ConditionUnitORM.id)
    ).scalars().all()
    cr_map = {
        r.unit_id: r for r in session.execute(select(ConditionReviewORM)).scalars().all()
    }
    mmr_map = {
        r.unit_id: r for r in session.execute(select(MultiMediumReviewORM)).scalars().all()
    }
    rec_map = {
        r.unit_id: r for r in session.execute(select(UnitRecognitionORM)).scalars().all()
    }
    rec_mechs_map: dict[str, list[RecognitionMechanismORM]] = {}
    for rm in session.execute(
        select(RecognitionMechanismORM).order_by(RecognitionMechanismORM.unit_id, RecognitionMechanismORM.position)
    ).scalars().all():
        rec_mechs_map.setdefault(rm.unit_id, []).append(rm)

    parts_by_asset: dict[str, list[ConditionUnitORM]] = {}
    secs_by_parent: dict[str, list[ConditionUnitORM]] = {}
    asset_unit_map: dict[str, ConditionUnitORM] = {}
    for u in unit_rows:
        if u.unit_kind == "part":
            parts_by_asset.setdefault(u.asset_id, []).append(u)
        elif u.unit_kind == "secondary_surface" and u.parent_unit_id:
            secs_by_parent.setdefault(u.parent_unit_id, []).append(u)
        elif u.unit_kind == "asset":
            asset_unit_map[u.asset_id] = u

    equipment: list[dict[str, Any]] = []
    for eq in eq_rows:
        extra = eq.extra_metadata if isinstance(eq.extra_metadata, dict) else {}
        present = set(extra.get("__optionalKeys") or ())
        obj: dict[str, Any] = {
            "id": eq.id,
            "short": eq.short,
            "group": eq.group_name,
            "sapType": eq.sap_type,
            "material": eq.material,
            "start": eq.start,
            "active": bool(eq.active),
            "status": eq.status,
            "sap": eq.sap,
            "hierarchy": eq.hierarchy,
            "description": eq.description,
            "reason": eq.reason,
            "critical": eq.critical,
            "hemp": bool(eq.hemp),
            "performRbi": bool(eq.perform_rbi),
            "spare": bool(eq.spare),
            "lastModified": eq.last_modified,
            "designP": eq.design_p,
            "designT": eq.design_t,
            "workP": eq.work_p,
            "workT": eq.work_t,
            "ca": eq.ca,
            "insulation": eq.insulation,
            "medium": eq.medium,
            "riskEval": eq.risk_eval,
            "isPipe": bool(eq.is_pipe),
            "designLife": eq.design_life,
            "pwhtSeed": eq.pwht_seed,
            "parts": [],
        }
        for key, val in (
            ("dn", eq.dn),
            ("fromTo", eq.from_to),
            ("jurisdiction", eq.jurisdiction),
            ("lastInspection", eq.last_inspection),
            ("manufacturer", eq.manufacturer),
            ("mfr", eq.mfr),
            ("nextInspection", eq.next_inspection),
            ("nominalTk", eq.nominal_tk),
            ("note", eq.note),
            ("partNo", eq.part_no),
            ("safetyGrade", eq.safety_grade),
            ("section", eq.section),
            ("serial", eq.serial),
            ("sideNote", eq.side_note),
            ("sideScheme", eq.side_scheme),
            ("supplier", eq.supplier),
            ("liningCandidate", copy.deepcopy(eq.lining_candidate)),
            ("partRecognition", copy.deepcopy(eq.part_recognition_report)),
            ("sideEvidence", copy.deepcopy(eq.side_evidence)),
            ("sideSnapshots", copy.deepcopy(eq.side_snapshots)),
        ):
            if val is not None or key in present:
                obj[key] = val
        for k, v in _clean_extra(extra).items():
            obj[k] = v

        part_units = parts_by_asset.get(eq.id, [])
        if part_units:
            for pu in part_units:
                p_extra = pu.extra_metadata if isinstance(pu.extra_metadata, dict) else {}
                p_present = set(p_extra.get("__optionalKeys") or ())
                part_obj: dict[str, Any] = {
                    "id": pu.id,
                    "assetId": pu.asset_id,
                    "partName": pu.part_name or "",
                }
                for key, val in (
                    ("side", pu.side),
                    ("material", pu.material),
                    ("nominalTk", pu.nominal_tk),
                    ("nominalTkRaw", pu.nominal_tk_raw),
                    ("nominalTkBySide", copy.deepcopy(pu.nominal_tk_by_side)),
                    ("ca", pu.ca),
                    ("cmlName", pu.cml_name),
                    ("identification", copy.deepcopy(pu.identification)),
                    ("scopeCoverageStatus", pu.scope_coverage_status),
                    ("scopeSides", copy.deepcopy(pu.scope_sides)),
                    ("mechs", copy.deepcopy(pu.mechs)),
                    ("sourceConflict", copy.deepcopy(pu.source_conflict)),
                ):
                    if val is not None or key in p_present:
                        part_obj[key] = val
                for k, v in _clean_extra(p_extra).items():
                    part_obj[k] = v
                _attach_unit_review_and_recognition(
                    part_obj, pu.id, cr_map, mmr_map, rec_map, rec_mechs_map
                )
                sec_list = secs_by_parent.get(pu.id, [])
                if sec_list:
                    su = sec_list[0]
                    s_extra = su.extra_metadata if isinstance(su.extra_metadata, dict) else {}
                    s_present = set(s_extra.get("__optionalKeys") or ())
                    sec_obj: dict[str, Any] = {
                        "id": su.id,
                        "assetId": su.asset_id,
                        "parentPartId": su.parent_unit_id,
                        "isSecondarySurface": bool(su.is_secondary_surface),
                    }
                    for key, val in (
                        ("partName", su.part_name),
                        ("side", su.side),
                        ("surfaceKey", su.surface_key),
                        ("surfaceLabel", su.surface_label),
                        ("sourceConflict", copy.deepcopy(su.source_conflict)),
                    ):
                        if val is not None or key in s_present:
                            sec_obj[key] = val
                    for k, v in _clean_extra(s_extra).items():
                        sec_obj[k] = v
                    _attach_unit_review_and_recognition(
                        sec_obj, su.id, cr_map, mmr_map, rec_map, rec_mechs_map
                    )
                    part_obj["secondarySurface"] = sec_obj
                obj["parts"].append(part_obj)
            # Asset with parts does not carry its own conditionReview; mirror empty lists only if present
            if "recognizedMechanisms" in present:
                obj["recognizedMechanisms"] = []
            if "effectiveMechanisms" in present:
                obj["effectiveMechanisms"] = []
        else:
            if eq.id in asset_unit_map:
                au = asset_unit_map[eq.id]
                a_extra = au.extra_metadata if isinstance(au.extra_metadata, dict) else {}
                if au.source_conflict is not None:
                    obj["sourceConflict"] = copy.deepcopy(au.source_conflict)
                for k, v in _clean_extra(a_extra).items():
                    if k not in obj:
                        obj[k] = v
                _attach_unit_review_and_recognition(
                    obj, au.id, cr_map, mmr_map, rec_map, rec_mechs_map
                )
            else:
                if "recognizedMechanisms" in present:
                    obj["recognizedMechanisms"] = []
                if "effectiveMechanisms" in present:
                    obj["effectiveMechanisms"] = []
        equipment.append(obj)

    # Load CMLs
    cmls: list[dict[str, Any]] = []
    for c in session.execute(select(CmlPointORM).order_by(CmlPointORM.name)).scalars().all():
        extra = c.extra_metadata if isinstance(c.extra_metadata, dict) else {}
        present = set(extra.get("__optionalKeys") or ())
        obj = {"name": c.name}
        asset_id_val = extra.get("__rawAssetId", c.asset_id)
        unit_id_val = extra.get("__rawConditionUnitId", c.condition_unit_id)
        for key, val in (
            ("assetId", asset_id_val),
            ("conditionUnitId", unit_id_val),
            ("partName", c.part_name),
            ("type", c.type),
            ("desc", c.desc),
            ("drain", c.drain),
            ("charTk", c.char_tk),
            ("renewal", c.renewal),
            ("renewalEstimated", c.renewal_estimated),
            ("method", c.method),
            ("measuredJit", c.measured_jit),
            ("status", c.status),
            ("position", c.position),
            ("drawing", c.drawing),
            ("maxCr", c.max_cr),
            ("lastValue", c.last_value),
            ("lastDate", c.last_date),
            ("evaRow", c.eva_row),
            ("evaCol", c.eva_col),
        ):
            if val is not None or key in present:
                obj[key] = val
        for k, v in _clean_extra(extra).items():
            obj[k] = v
        cmls.append(obj)

    # Load eCH records (newest id first to match legacy order)
    echs: list[dict[str, Any]] = []
    for e in session.execute(select(EchRecordORM).order_by(EchRecordORM.id.desc())).scalars().all():
        obj = {
            "id": e.id,
            "equipment": e.equipment_id,
            "conditionDate": e.condition_date,
            "event": e.event,
            "description": e.description,
            "status": e.status,
            "template": e.template,
            "scope": e.scope,
            "scopeDesc": e.scope_desc,
            "narrative": e.narrative,
            "approvedBy": e.approved_by,
            "approvedAt": e.approved_at,
        }
        if e.thickness_source is not None:
            obj["thicknessSource"] = e.thickness_source
        if isinstance(e.document, dict):
            for k, v in e.document.items():
                obj[k] = copy.deepcopy(v)
        echs.append(obj)

    # Load loops and children
    loop_rows = session.execute(select(CorrosionLoopORM).order_by(CorrosionLoopORM.id)).scalars().all()
    mech_entries_by_loop: dict[str, dict[str, list[str]]] = {}
    for me in session.execute(
        select(LoopMechanismEntryORM).order_by(
            LoopMechanismEntryORM.loop_id, LoopMechanismEntryORM.kind, LoopMechanismEntryORM.position
        )
    ).scalars().all():
        mech_entries_by_loop.setdefault(me.loop_id, {}).setdefault(me.kind, []).append(me.mechanism_name)

    members_by_loop: dict[str, list[LoopMemberORM]] = {}
    for m in session.execute(
        select(LoopMemberORM).order_by(LoopMemberORM.loop_id, LoopMemberORM.position)
    ).scalars().all():
        members_by_loop.setdefault(m.loop_id, []).append(m)

    iows_by_loop: dict[str, list[LoopIowORM]] = {}
    for iow in session.execute(
        select(LoopIowORM).order_by(LoopIowORM.loop_id, LoopIowORM.position)
    ).scalars().all():
        iows_by_loop.setdefault(iow.loop_id, []).append(iow)

    iow_links_by_pk: dict[int, list[str]] = {}
    for lk in session.execute(
        select(IowLinkedMechanismORM).order_by(IowLinkedMechanismORM.iow_pk, IowLinkedMechanismORM.position)
    ).scalars().all():
        iow_links_by_pk.setdefault(lk.iow_pk, []).append(lk.mechanism_name)

    tasks_by_loop: dict[str, list[InspectionTaskORM]] = {}
    for t in session.execute(
        select(InspectionTaskORM).order_by(InspectionTaskORM.loop_id, InspectionTaskORM.position)
    ).scalars().all():
        tasks_by_loop.setdefault(t.loop_id, []).append(t)

    task_units_map: dict[str, list[str]] = {}
    for tu in session.execute(
        select(TaskConditionUnitORM).order_by(TaskConditionUnitORM.task_id, TaskConditionUnitORM.position)
    ).scalars().all():
        task_units_map.setdefault(tu.task_id, []).append(tu.unit_id)

    task_returns_map: dict[str, list[TaskReturnORM]] = {}
    for tr in session.execute(
        select(TaskReturnORM).order_by(TaskReturnORM.task_id, TaskReturnORM.position)
    ).scalars().all():
        task_returns_map.setdefault(tr.task_id, []).append(tr)

    task_ddh_map: dict[str, list[TaskDueDateHistoryORM]] = {}
    for dh in session.execute(
        select(TaskDueDateHistoryORM).order_by(TaskDueDateHistoryORM.task_id, TaskDueDateHistoryORM.position)
    ).scalars().all():
        task_ddh_map.setdefault(dh.task_id, []).append(dh)

    task_tev_map: dict[str, list[TaskTriggerEvidenceORM]] = {}
    for ev in session.execute(
        select(TaskTriggerEvidenceORM).order_by(TaskTriggerEvidenceORM.task_id, TaskTriggerEvidenceORM.position)
    ).scalars().all():
        task_tev_map.setdefault(ev.task_id, []).append(ev)

    task_ver_map = {
        vr.task_id: vr for vr in session.execute(select(TaskVerificationResultORM)).scalars().all()
    }

    loops: dict[str, dict[str, Any]] = {}
    for lp in loop_rows:
        lp_extra = lp.extra_metadata if isinstance(lp.extra_metadata, dict) else {}
        entries = mech_entries_by_loop.get(lp.id, {})
        members_list: list[dict[str, Any]] = []
        for m in members_by_loop.get(lp.id, []):
            m_extra = m.extra_metadata if isinstance(m.extra_metadata, dict) else {}
            m_present = set(m_extra.get("__optionalKeys") or ())
            m_obj: dict[str, Any] = {
                "tag": m.tag,
                "name": m.name,
            }
            for key, val in (
                ("assetId", m.asset_id),
                ("partId", m.part_id),
                ("conditionUnitId", m.condition_unit_id),
                ("partName", m.part_name),
                ("memberKind", m.member_kind),
                ("kind", m.kind),
                ("scopeSide", m.scope_side),
                ("scopeLabel", m.scope_label),
                ("scopeStatus", m.scope_status),
                ("origin", m.origin),
                ("material", m.material),
                ("temp", m.temp),
                ("mech", m.mech),
                ("riskEval", m.risk_eval),
                ("ledgerRow", m.ledger_row),
                ("ledgerTag", m.ledger_tag),
                ("pfd", m.pfd),
                ("iow", m.iow),
                ("riskMatrix", m.risk_matrix),
                ("caseFix", m.case_fix),
                ("caseIssue", m.case_issue),
                ("caseTime", m.case_time),
                ("dataIncomplete", m.data_incomplete),
                ("daily", copy.deepcopy(m.daily_checks)),
                ("major", copy.deepcopy(m.major_checks)),
                ("mechExcluded", copy.deepcopy(m.mech_excluded)),
            ):
                if val is not None or key in m_present:
                    m_obj[key] = val
            for k, v in _clean_extra(m_extra).items():
                m_obj[k] = v
            members_list.append(m_obj)

        iows_list: list[dict[str, Any]] = []
        for iow in iows_by_loop.get(lp.id, []):
            i_extra = iow.extra_metadata if isinstance(iow.extra_metadata, dict) else {}
            i_obj: dict[str, Any] = {
                "id": iow.id,
                "variable": iow.variable,
                "unit": iow.unit,
                "tag": iow.tag,
                "value": iow.value,
                "tMin": iow.t_min,
                "tMax": iow.t_max,
                "iMin": iow.i_min,
                "iMax": iow.i_max,
                "status": iow.status,
                "cumHours": iow.cum_hours,
                "exceedCount": int(iow.exceed_count or 0),
                "source": iow.source,
                "linkedDms": list(iow_links_by_pk.get(iow.pk, [])),
            }
            for k, v in _clean_extra(i_extra).items():
                i_obj[k] = v
            iows_list.append(i_obj)

        tasks_list: list[dict[str, Any]] = []
        for t in tasks_by_loop.get(lp.id, []):
            t_extra = t.extra_metadata if isinstance(t.extra_metadata, dict) else {}
            t_obj: dict[str, Any] = {
                "id": t.id,
                "loopId": t.loop_id,
                "taskType": t.task_type,
                "dm": t.dm,
                "desc": t.description,
                "method": t.method,
                "interval": t.interval,
                "dueDate": t.due_date,
                "doneDate": t.done_date,
                "ech": t.ech_id or "",
                "status": t.status,
                "triggerType": t.trigger_type,
            }
            # Restore conditionUnitIds preserving exact order if mixed with legacy unresolved IDs
            if "__conditionUnitIdOrder" in t_extra:
                t_obj["conditionUnitIds"] = list(t_extra["__conditionUnitIdOrder"])
            elif t.id in task_units_map or t_extra.get("__hasTaskUnitIds"):
                t_obj["conditionUnitIds"] = list(task_units_map.get(t.id, []))
            if t.asset_ids is not None:
                t_obj["assetIds"] = copy.deepcopy(t.asset_ids)
            if t.component_tags is not None:
                t_obj["componentTags"] = copy.deepcopy(t.component_tags)
            if t.target_fields is not None or t_extra.get("__hasTargetFields"):
                t_obj["targetFields"] = copy.deepcopy(t.target_fields) if t.target_fields is not None else []

            returns_out: list[dict[str, Any]] = []
            for r in task_returns_map.get(t.id, []):
                r_extra = r.extra_metadata if isinstance(r.extra_metadata, dict) else {}
                r_present = set(r_extra.get("__optionalKeys") or ())
                r_obj: dict[str, Any] = {"returnId": r.return_id}
                for key, val in (
                    ("doneDate", r.done_date),
                    ("measuredThickness", r.measured_thickness),
                    ("thicknessSource", r.thickness_source),
                    ("ech", r.ech_id),
                    ("cmlName", r.cml_name),
                    ("conclusion", r.conclusion),
                    ("inspector", r.inspector),
                    ("previousThickness", r.previous_thickness),
                    ("previousDate", r.previous_date),
                    ("deltaDays", r.delta_days),
                    ("currentRate", r.current_rate),
                    ("recordedAt", r.recorded_at),
                ):
                    if val is not None or key in r_present:
                        r_obj[key] = val
                for k, v in _clean_extra(r_extra).items():
                    r_obj[k] = v
                returns_out.append(r_obj)
            t_obj["returns"] = returns_out

            ddh_out: list[dict[str, Any]] = []
            for h in task_ddh_map.get(t.id, []):
                h_extra = h.extra_metadata if isinstance(h.extra_metadata, dict) else {}
                h_present = set(h_extra.get("__optionalKeys") or ())
                h_obj: dict[str, Any] = {}
                for key, val in (
                    ("from", h.from_date),
                    ("to", h.to_date),
                    ("source", h.source),
                    ("changedBy", h.changed_by),
                    ("reason", h.reason),
                    ("advancedDays", h.advanced_days),
                    ("iowId", h.iow_id),
                    ("iowStatus", h.iow_status),
                    ("changedAt", h.changed_at),
                ):
                    if val is not None or key in h_present:
                        h_obj[key] = val
                for k, v in _clean_extra(h_extra).items():
                    h_obj[k] = v
                ddh_out.append(h_obj)
            t_obj["dueDateHistory"] = ddh_out

            tev_out: list[dict[str, Any]] = []
            for ev in task_tev_map.get(t.id, []):
                ev_extra = ev.extra_metadata if isinstance(ev.extra_metadata, dict) else {}
                ev_present = set(ev_extra.get("__optionalKeys") or ())
                ev_obj: dict[str, Any] = {}
                for key, val in (
                    ("type", ev.evidence_type),
                    ("summary", ev.summary),
                    ("detectedAt", ev.detected_at),
                    ("snapshot", copy.deepcopy(ev.snapshot)),
                ):
                    if val is not None or key in ev_present:
                        ev_obj[key] = val
                for k, v in _clean_extra(ev_extra).items():
                    ev_obj[k] = v
                tev_out.append(ev_obj)
            t_obj["triggerEvidence"] = tev_out

            if t.id in task_ver_map:
                vr = task_ver_map[t.id]
                v_extra = vr.raw_extra if isinstance(vr.raw_extra, dict) else {}
                v_present = set(v_extra.get("__optionalKeys") or ())
                v_obj: dict[str, Any] = {}
                for key, val in (
                    ("verifiedTemperatureC", _decode_temp(vr.verified_temperature_c)),
                    ("note", vr.note),
                    ("doneDate", vr.done_date),
                    ("verifiedBy", vr.verified_by),
                    ("verifiedAt", vr.verified_at),
                    ("sourceTaskId", vr.source_task_id),
                ):
                    if val is not None or key in v_present:
                        v_obj[key] = val
                if vr.auto_recognition_attempted is not None or vr.auto_recognition_ok is not None or vr.auto_recognition_reason is not None:
                    v_obj["autoRecognition"] = {
                        "attempted": bool(vr.auto_recognition_attempted),
                        "ok": bool(vr.auto_recognition_ok),
                        "reason": vr.auto_recognition_reason or "",
                    }
                for k, v in _clean_extra(v_extra).items():
                    v_obj[k] = v
                t_obj["verificationResult"] = v_obj
            elif t_extra.get("__hasVerificationKey"):
                t_obj["verificationResult"] = None

            for k, v in _clean_extra(t_extra).items():
                t_obj[k] = v
            tasks_list.append(t_obj)

        loop_obj: dict[str, Any] = {
            "id": lp.id,
            "name": lp.name,
            "plant": lp.plant,
            "process": lp.process,
            "processDesc": lp.process_desc,
            "seq": lp.seq,
            "effective": lp.effective_date,
            "corrosion": lp.corrosion,
            "description": lp.description,
            "ledger": bool(lp.ledger),
            "origin": lp.origin,
            "source": lp.source,
            "modified": lp.modified,
            "members": members_list,
            "iows": iows_list,
            "tasks": tasks_list,
        }
        if lp.material_fallback is not None or lp_extra.get("__hasMaterialKey"):
            loop_obj["material"] = lp.material_fallback or ""
        if "declared" in entries or lp_extra.get("__hasDeclared"):
            loop_obj["declaredMechanisms"] = list(entries.get("declared", []))
        if "excluded" in entries or lp_extra.get("__hasExcluded"):
            loop_obj["excludedMechanisms"] = list(entries.get("excluded", []))
        for k, v in _clean_extra(lp_extra).items():
            loop_obj[k] = v
        loops[lp.id] = loop_obj

    state: dict[str, Any] = {
        "loops": loops,
        "equipment": equipment,
        "cmls": cmls,
        "echs": echs,
    }
    # Recompute derived fields cleanly via existing pure helpers (never writes to DB)
    derive_loop_ids(state)
    for lp_obj in state["loops"].values():
        recompute_loop_metadata(lp_obj)
    return state


# ---------------------------------------------------------------------------
# state dict -> ORM sync (incremental diff-aware, strict FK order)
# ---------------------------------------------------------------------------


def _sync_condition_review(session: Session, unit_id: str, review: dict[str, Any] | None) -> None:
    if not isinstance(review, dict):
        session.execute(delete(ConditionReviewORM).where(ConditionReviewORM.unit_id == unit_id))
        return
    values = review.get("values") if isinstance(review.get("values"), dict) else {}
    has_lining = any(k in values for k in _CR_VALUE_LINING_KEYS)
    extra_vals = _extra_keys(values, _CR_VALUE_KNOWN_KEYS) or None
    status = str(review.get("status") or "待确定")
    if status not in _ALLOWED_CR_STATUSES:
        raise ValueError(f"非法工况核认状态: {status}")
    existing = session.get(ConditionReviewORM, unit_id)
    if existing is None:
        existing = ConditionReviewORM(unit_id=unit_id)
        session.add(existing)
    existing.status = status
    existing.revision = int(review.get("revision") or 0)
    existing.input_fingerprint = str(review.get("inputFingerprint") or "")
    existing.confirmed_by = _opt_str(review.get("confirmedBy"))
    existing.confirmed_at = _opt_str(review.get("confirmedAt"))
    existing.confirmed_source = _opt_str(review.get("confirmedSource"))
    existing.source_text = copy.deepcopy(review.get("sourceText")) if isinstance(review.get("sourceText"), dict) else None
    existing.has_lining_fields = has_lining
    existing.material_value = _opt_str(values.get("material"))
    existing.medium_value = _opt_str(values.get("medium"))
    existing.operating_temperature_c = _encode_temp(values.get("operatingTemperatureC"))
    existing.operating_pressure_mpa = _opt_float(values.get("operatingPressureMpa"))
    existing.corrosion_allowance_mm = _opt_float(values.get("corrosionAllowanceMm"))
    existing.design_life_years = _opt_float(values.get("designLifeYears"))
    existing.insulated = _opt_bool(values.get("insulated"))
    existing.lining_present = _opt_bool(values.get("liningPresent")) if has_lining else None
    existing.lining_material = _opt_str(values.get("liningMaterial")) if has_lining else None
    existing.lining_thickness_mm = _opt_float(values.get("liningThicknessMm")) if has_lining else None
    existing.pwht = _opt_bool(values.get("pwht"))
    existing.extra_values = extra_vals


def _sync_multi_medium_review(session: Session, unit_id: str, mmr: dict[str, Any] | None) -> None:
    if not isinstance(mmr, dict):
        session.execute(delete(MultiMediumReviewORM).where(MultiMediumReviewORM.unit_id == unit_id))
        return
    existing = session.get(MultiMediumReviewORM, unit_id)
    if existing is None:
        existing = MultiMediumReviewORM(unit_id=unit_id)
        session.add(existing)
    existing.exists = _opt_bool(mmr.get("exists"))
    existing.revision = int(mmr.get("revision") or 0)
    existing.confirmed_by = _opt_str(mmr.get("confirmedBy"))
    existing.confirmed_at = _opt_str(mmr.get("confirmedAt"))
    existing.confirmed_source = _opt_str(mmr.get("confirmedSource"))


def _sync_unit_recognition(session: Session, unit_id: str, rec: dict[str, Any] | None) -> None:
    if not isinstance(rec, dict):
        session.execute(delete(RecognitionMechanismORM).where(RecognitionMechanismORM.unit_id == unit_id))
        session.execute(delete(UnitRecognitionORM).where(UnitRecognitionORM.unit_id == unit_id))
        return
    extra = _extra_keys(rec, _REC_KNOWN_KEYS) or None
    existing = session.get(UnitRecognitionORM, unit_id)
    if existing is None:
        existing = UnitRecognitionORM(unit_id=unit_id)
        session.add(existing)
    existing.basis_revision = _opt_int(rec.get("basisRevision"))
    existing.generated_at = _opt_str(rec.get("generatedAt"))
    existing.input_fingerprint = _opt_str(rec.get("inputFingerprint"))
    existing.surface_label = _opt_str(rec.get("surfaceLabel"))
    existing.wetted_material = _opt_str(rec.get("wettedMaterial"))
    existing.wetted_material_role = _opt_str(rec.get("wettedMaterialRole"))
    existing.archived = _opt_bool(rec.get("archived")) if "archived" in rec else None
    existing.invalidated_at = _opt_str(rec.get("invalidatedAt")) if "invalidatedAt" in rec else None
    existing.extra_metadata = extra

    session.execute(delete(RecognitionMechanismORM).where(RecognitionMechanismORM.unit_id == unit_id))
    for pos, item in enumerate(rec.get("mechanisms") or []):
        if not isinstance(item, dict):
            continue
        opt_keys = sorted(k for k in _REC_MECH_KNOWN_KEYS if k in item and k not in ("code", "name"))
        m_extra = _safe_replace_extra(_extra_keys(item, _REC_MECH_KNOWN_KEYS), {"__optionalKeys": opt_keys})
        session.add(
            RecognitionMechanismORM(
                unit_id=unit_id,
                position=pos,
                code=_str_or_empty(item.get("code")),
                name=_str_or_empty(item.get("name")),
                source=_opt_str(item.get("source")),
                status=_opt_str(item.get("status")),
                origin=_opt_str(item.get("origin")),
                reason=_opt_str(item.get("reason")),
                decided_by=_opt_str(item.get("decidedBy")),
                decided_at=_opt_str(item.get("decidedAt")),
                engine_status=_opt_str(item.get("engineStatus")),
                evidence_level=_opt_str(item.get("evidenceLevel")),
                morphology=_opt_str(item.get("morphology")),
                recommended_ndt=_opt_str(item.get("recommendedNdt")),
                confirmation_gate=_opt_str(item.get("confirmationGate")),
                confirmation_status=_opt_str(item.get("confirmationStatus")),
                factor_matrix=copy.deepcopy(item.get("factorMatrix")) if isinstance(item.get("factorMatrix"), list) else None,
                matched_triggers=copy.deepcopy(item.get("matchedTriggers")) if isinstance(item.get("matchedTriggers"), list) else None,
                missing_checks=copy.deepcopy(item.get("missingChecks")) if isinstance(item.get("missingChecks"), list) else None,
                contradictions=copy.deepcopy(item.get("contradictions")) if isinstance(item.get("contradictions"), list) else None,
                sides=copy.deepcopy(item.get("sides")) if isinstance(item.get("sides"), list) else None,
                temperature_assessment=copy.deepcopy(item.get("temperatureAssessment")) if isinstance(item.get("temperatureAssessment"), dict) else None,
                extra_metadata=m_extra,
            )
        )


def _sync_single_equipment(session: Session, pos: int, eq: dict[str, Any]) -> set[str]:
    eid = str(eq["id"])
    opt_keys = sorted(
        k for k in (
            "dn", "fromTo", "jurisdiction", "lastInspection", "manufacturer",
            "mfr", "nextInspection", "nominalTk", "note", "partNo",
            "safetyGrade", "section", "serial", "sideNote", "sideScheme",
            "supplier", "liningCandidate", "partRecognition", "sideEvidence",
            "sideSnapshots", "recognizedMechanisms", "effectiveMechanisms",
        ) if k in eq
    )
    extra = _safe_replace_extra(_extra_keys(eq, _EQ_KNOWN_KEYS), {"__optionalKeys": opt_keys})
    row = session.get(EquipmentAssetORM, eid)
    if row is None:
        row = EquipmentAssetORM(id=eid)
        session.add(row)
    row.position = pos
    row.short = _str_or_empty(eq.get("short"))
    row.group_name = _str_or_empty(eq.get("group"))
    row.sap_type = _str_or_empty(eq.get("sapType"))
    row.material = _str_or_empty(eq.get("material"))
    row.start = _str_or_empty(eq.get("start"))
    row.active = bool(eq.get("active", True))
    row.status = _str_or_empty(eq.get("status"))
    row.sap = _str_or_empty(eq.get("sap"))
    row.hierarchy = _str_or_empty(eq.get("hierarchy"))
    row.description = _str_or_empty(eq.get("description"))
    row.reason = _str_or_empty(eq.get("reason"))
    row.critical = _str_or_empty(eq.get("critical"))
    row.hemp = bool(eq.get("hemp", False))
    row.perform_rbi = bool(eq.get("performRbi", False))
    row.spare = bool(eq.get("spare", False))
    row.last_modified = _str_or_empty(eq.get("lastModified"))
    row.design_p = _str_or_empty(eq.get("designP"))
    row.design_t = _str_or_empty(eq.get("designT"))
    row.work_p = _str_or_empty(eq.get("workP"))
    row.work_t = _str_or_empty(eq.get("workT"))
    row.ca = _str_or_empty(eq.get("ca"))
    row.insulation = _str_or_empty(eq.get("insulation"))
    row.medium = _str_or_empty(eq.get("medium"))
    row.risk_eval = _str_or_empty(eq.get("riskEval"))
    row.is_pipe = bool(eq.get("isPipe", False))
    row.design_life = _opt_float(eq.get("designLife"))
    row.pwht_seed = _opt_bool(eq.get("pwhtSeed"))
    row.dn = _opt_str(eq.get("dn"))
    row.from_to = _opt_str(eq.get("fromTo"))
    row.jurisdiction = _opt_str(eq.get("jurisdiction"))
    row.last_inspection = _opt_str(eq.get("lastInspection"))
    row.manufacturer = _opt_str(eq.get("manufacturer"))
    row.mfr = _opt_str(eq.get("mfr"))
    row.next_inspection = _opt_str(eq.get("nextInspection"))
    row.nominal_tk = _opt_float(eq.get("nominalTk"))
    row.note = _opt_str(eq.get("note"))
    row.part_no = _opt_str(eq.get("partNo"))
    row.safety_grade = _opt_str(eq.get("safetyGrade"))
    row.section = _opt_str(eq.get("section"))
    row.serial = _opt_str(eq.get("serial"))
    row.side_note = _opt_str(eq.get("sideNote"))
    row.side_scheme = _opt_str(eq.get("sideScheme"))
    row.supplier = _opt_str(eq.get("supplier"))
    row.lining_candidate = copy.deepcopy(eq.get("liningCandidate")) if isinstance(eq.get("liningCandidate"), dict) else None
    row.part_recognition_report = copy.deepcopy(eq.get("partRecognition")) if isinstance(eq.get("partRecognition"), dict) else None
    row.side_evidence = copy.deepcopy(eq.get("sideEvidence")) if isinstance(eq.get("sideEvidence"), list) else None
    row.side_snapshots = copy.deepcopy(eq.get("sideSnapshots")) if isinstance(eq.get("sideSnapshots"), dict) else None
    row.extra_metadata = extra
    session.flush()

    parts = [p for p in (eq.get("parts") or []) if isinstance(p, dict) and p.get("id")]
    desired_units: set[str] = set()
    if parts:
        # 1) Upsert parent parts first
        for p_pos, part in enumerate(parts):
            pid = str(part["id"])
            desired_units.add(pid)
            p_opt = sorted(
                k for k in (
                    "side", "material", "nominalTk", "nominalTkRaw",
                    "nominalTkBySide", "ca", "cmlName", "identification",
                    "scopeCoverageStatus", "scopeSides", "mechs", "sourceConflict",
                ) if k in part
            )
            p_extra = _safe_replace_extra(_extra_keys(part, _PART_KNOWN_KEYS), {"__optionalKeys": p_opt})
            pu = session.get(ConditionUnitORM, pid)
            if pu is None:
                pu = ConditionUnitORM(id=pid, asset_id=eid, unit_kind="part")
                session.add(pu)
            pu.asset_id = eid
            pu.unit_kind = "part"
            pu.parent_unit_id = None
            pu.position = p_pos
            pu.part_name = _opt_str(part.get("partName"))
            pu.side = _opt_str(part.get("side"))
            pu.surface_key = None
            pu.surface_label = None
            pu.is_secondary_surface = False
            pu.material = _opt_str(part.get("material"))
            pu.nominal_tk = _opt_float(part.get("nominalTk"))
            pu.nominal_tk_raw = _opt_str(part.get("nominalTkRaw"))
            pu.nominal_tk_by_side = copy.deepcopy(part.get("nominalTkBySide")) if isinstance(part.get("nominalTkBySide"), dict) else None
            pu.ca = _opt_float(part.get("ca"))
            pu.cml_name = _opt_str(part.get("cmlName"))
            pu.identification = copy.deepcopy(part.get("identification")) if isinstance(part.get("identification"), dict) else None
            pu.scope_coverage_status = _opt_str(part.get("scopeCoverageStatus"))
            pu.scope_sides = copy.deepcopy(part.get("scopeSides")) if isinstance(part.get("scopeSides"), list) else None
            pu.mechs = copy.deepcopy(part.get("mechs")) if isinstance(part.get("mechs"), list) else None
            pu.source_conflict = copy.deepcopy(part.get("sourceConflict")) if isinstance(part.get("sourceConflict"), dict) else None
            pu.extra_metadata = p_extra
            session.flush()
            _sync_condition_review(session, pid, part.get("conditionReview"))
            _sync_multi_medium_review(session, pid, part.get("multiMediumReview"))
            _sync_unit_recognition(session, pid, part.get("recognition"))

            # 2) Upsert secondary surface if present
            sec = part.get("secondarySurface")
            if isinstance(sec, dict) and sec.get("id"):
                sid = str(sec["id"])
                desired_units.add(sid)
                s_opt = sorted(
                    k for k in ("partName", "side", "surfaceKey", "surfaceLabel", "sourceConflict")
                    if k in sec
                )
                s_extra = _safe_replace_extra(_extra_keys(sec, _SEC_KNOWN_KEYS), {"__optionalKeys": s_opt})
                su = session.get(ConditionUnitORM, sid)
                if su is None:
                    su = ConditionUnitORM(id=sid, asset_id=eid, unit_kind="secondary_surface")
                    session.add(su)
                su.asset_id = eid
                su.unit_kind = "secondary_surface"
                su.parent_unit_id = pid
                su.position = p_pos
                su.part_name = _opt_str(sec.get("partName"))
                su.side = _opt_str(sec.get("side"))
                su.surface_key = _opt_str(sec.get("surfaceKey"))
                su.surface_label = _opt_str(sec.get("surfaceLabel"))
                su.is_secondary_surface = bool(sec.get("isSecondarySurface", True))
                su.source_conflict = copy.deepcopy(sec.get("sourceConflict")) if isinstance(sec.get("sourceConflict"), dict) else None
                su.extra_metadata = s_extra
                session.flush()
                _sync_condition_review(session, sid, sec.get("conditionReview"))
                _sync_multi_medium_review(session, sid, None)
                _sync_unit_recognition(session, sid, sec.get("recognition"))
    else:
        has_asset_unit = (
            isinstance(eq.get("conditionReview"), dict)
            or isinstance(eq.get("recognition"), dict)
            or isinstance(eq.get("sourceConflict"), dict)
        )
        if has_asset_unit:
            desired_units.add(eid)
            au = session.get(ConditionUnitORM, eid)
            if au is None:
                au = ConditionUnitORM(id=eid, asset_id=eid, unit_kind="asset")
                session.add(au)
            au.asset_id = eid
            au.unit_kind = "asset"
            au.parent_unit_id = None
            au.position = 0
            au.is_secondary_surface = False
            au.source_conflict = copy.deepcopy(eq.get("sourceConflict")) if isinstance(eq.get("sourceConflict"), dict) else None
            au.extra_metadata = None
            session.flush()
            _sync_condition_review(session, eid, eq.get("conditionReview"))
            _sync_multi_medium_review(session, eid, None)
            _sync_unit_recognition(session, eid, eq.get("recognition"))

    # Remove stale units for this asset (secondary surfaces first!)
    existing_units = session.execute(
        select(ConditionUnitORM).where(ConditionUnitORM.asset_id == eid)
    ).scalars().all()
    stale_secs = [u.id for u in existing_units if u.id not in desired_units and u.unit_kind == "secondary_surface"]
    stale_parents = [u.id for u in existing_units if u.id not in desired_units and u.unit_kind != "secondary_surface"]
    if stale_secs:
        session.execute(delete(ConditionUnitORM).where(ConditionUnitORM.id.in_(stale_secs)))
    if stale_parents:
        session.execute(delete(ConditionUnitORM).where(ConditionUnitORM.id.in_(stale_parents)))
    return desired_units


def _sync_single_loop(
    session: Session,
    lid: str,
    lp: dict[str, Any],
    *,
    valid_unit_ids: set[str],
    valid_ech_ids: set[str],
) -> None:
    lp_extra = _extra_keys(lp, _LOOP_KNOWN_KEYS)
    if "declaredMechanisms" in lp:
        lp_extra["__hasDeclared"] = True
    if "excludedMechanisms" in lp:
        lp_extra["__hasExcluded"] = True
    if "material" in lp:
        lp_extra["__hasMaterialKey"] = True

    row = session.get(CorrosionLoopORM, lid)
    if row is None:
        row = CorrosionLoopORM(id=lid)
        session.add(row)
    row.name = _str_or_empty(lp.get("name") or lid)
    row.plant = _str_or_empty(lp.get("plant"))
    row.process = _str_or_empty(lp.get("process"))
    row.process_desc = _str_or_empty(lp.get("processDesc"))
    row.seq = _str_or_empty(lp.get("seq"))
    row.effective_date = _str_or_empty(lp.get("effective"))
    row.corrosion = _str_or_empty(lp.get("corrosion"))
    row.description = _str_or_empty(lp.get("description"))
    row.ledger = bool(lp.get("ledger", True))
    row.origin = _str_or_empty(lp.get("origin"))
    row.source = _str_or_empty(lp.get("source"))
    row.modified = _str_or_empty(lp.get("modified"))
    # Keep material fallback only if no member supplies material
    has_member_mat = any(
        isinstance(m, dict) and str(m.get("material") or "").strip()
        for m in (lp.get("members") or [])
    )
    row.material_fallback = None if has_member_mat else _opt_str(lp.get("material"))
    row.extra_metadata = lp_extra or None
    session.flush()

    # Mechanism entries (declared / excluded)
    session.execute(delete(LoopMechanismEntryORM).where(LoopMechanismEntryORM.loop_id == lid))
    for kind, key in (("declared", "declaredMechanisms"), ("excluded", "excludedMechanisms")):
        for pos, name in enumerate(lp.get(key) or []):
            session.add(
                LoopMechanismEntryORM(
                    loop_id=lid, kind=kind, mechanism_name=str(name), position=pos
                )
            )

    # Members
    session.execute(delete(LoopMemberORM).where(LoopMemberORM.loop_id == lid))
    for pos, m in enumerate(lp.get("members") or []):
        if not isinstance(m, dict):
            continue
        m_opt = sorted(
            k for k in _MEMBER_KNOWN_KEYS if k in m and k not in ("tag", "name", "mechCodes")
        )
        m_extra = _safe_replace_extra(_extra_keys(m, _MEMBER_KNOWN_KEYS), {"__optionalKeys": m_opt})
        session.add(
            LoopMemberORM(
                loop_id=lid,
                position=pos,
                tag=_str_or_empty(m.get("tag")),
                name=_str_or_empty(m.get("name")),
                asset_id=_opt_str(m.get("assetId")),
                part_id=_opt_str(m.get("partId")),
                condition_unit_id=_opt_str(m.get("conditionUnitId")),
                part_name=_opt_str(m.get("partName")),
                member_kind=_opt_str(m.get("memberKind")),
                kind=_opt_str(m.get("kind")),
                scope_side=_opt_str(m.get("scopeSide")),
                scope_label=_opt_str(m.get("scopeLabel")),
                scope_status=_opt_str(m.get("scopeStatus")),
                origin=_opt_str(m.get("origin")),
                material=_opt_str(m.get("material")),
                temp=_opt_str(m.get("temp")),
                mech=_opt_str(m.get("mech")),
                risk_eval=_opt_str(m.get("riskEval")),
                ledger_row=_opt_int(m.get("ledgerRow")),
                ledger_tag=_opt_str(m.get("ledgerTag")),
                pfd=_opt_str(m.get("pfd")),
                iow=_opt_str(m.get("iow")),
                risk_matrix=_opt_str(m.get("riskMatrix")),
                case_fix=_opt_str(m.get("caseFix")),
                case_issue=_opt_str(m.get("caseIssue")),
                case_time=_opt_str(m.get("caseTime")),
                data_incomplete=_opt_bool(m.get("dataIncomplete")),
                daily_checks=copy.deepcopy(m.get("daily")) if isinstance(m.get("daily"), list) else None,
                major_checks=copy.deepcopy(m.get("major")) if isinstance(m.get("major"), list) else None,
                mech_excluded=copy.deepcopy(m.get("mechExcluded")) if isinstance(m.get("mechExcluded"), list) else None,
                extra_metadata=m_extra,
            )
        )

    # IOWs + linkedDms
    session.execute(delete(LoopIowORM).where(LoopIowORM.loop_id == lid))
    session.flush()
    for pos, iow in enumerate(lp.get("iows") or []):
        if not isinstance(iow, dict) or not iow.get("id"):
            continue
        status = str(iow.get("status") or "未知")
        if status not in _ALLOWED_IOW_STATUSES:
            raise ValueError(f"非法 IOW 状态: {status}")
        iow_row = LoopIowORM(
            loop_id=lid,
            id=str(iow["id"]),
            position=pos,
            variable=_str_or_empty(iow.get("variable")),
            unit=_str_or_empty(iow.get("unit")),
            tag=_str_or_empty(iow.get("tag")),
            value=_str_or_empty(iow.get("value")),
            t_min=_str_or_empty(iow.get("tMin")),
            t_max=_str_or_empty(iow.get("tMax")),
            i_min=_str_or_empty(iow.get("iMin")),
            i_max=_str_or_empty(iow.get("iMax")),
            status=status,
            cum_hours=_str_or_empty(iow.get("cumHours")),
            exceed_count=int(iow.get("exceedCount") or 0),
            source=_str_or_empty(iow.get("source")),
            extra_metadata=_extra_keys(iow, _IOW_KNOWN_KEYS) or None,
        )
        session.add(iow_row)
        session.flush()
        for l_pos, dm_name in enumerate(iow.get("linkedDms") or []):
            session.add(
                IowLinkedMechanismORM(
                    iow_pk=iow_row.pk, mechanism_name=str(dm_name), position=l_pos
                )
            )

    # Tasks + children
    existing_tasks = session.execute(
        select(InspectionTaskORM).where(InspectionTaskORM.loop_id == lid)
    ).scalars().all()
    desired_task_ids: set[str] = set()
    # First clear positions to avoid transient unique(loop_id, position) collisions when reordering
    for idx, et in enumerate(existing_tasks):
        et.position = -(idx + 1)
    session.flush()

    for pos, task in enumerate(lp.get("tasks") or []):
        if not isinstance(task, dict) or not task.get("id"):
            continue
        tid = str(task["id"])
        desired_task_ids.add(tid)
        task_type = str(task.get("taskType") or "测厚任务")
        if task_type not in _ALLOWED_TASK_TYPES:
            raise ValueError(f"非法任务类型: {task_type}")
        status = str(task.get("status") or "待确认")
        if status not in _ALLOWED_TASK_STATUSES:
            raise ValueError(f"非法任务状态: {status}")

        t_extra = _extra_keys(task, _TASK_KNOWN_KEYS)
        if "targetFields" in task:
            t_extra["__hasTargetFields"] = True
        if "verificationResult" in task and task.get("verificationResult") is None:
            t_extra["__hasVerificationKey"] = True

        raw_unit_ids = task.get("conditionUnitIds")
        if isinstance(raw_unit_ids, list):
            t_extra["__hasTaskUnitIds"] = True
            str_unit_ids = [str(u) for u in raw_unit_ids]
            unresolved = [u for u in str_unit_ids if u not in valid_unit_ids]
            if unresolved:
                t_extra["__unresolvedConditionUnitIds"] = unresolved
                t_extra["__conditionUnitIdOrder"] = str_unit_ids
            valid_ordered = list(dict.fromkeys(u for u in str_unit_ids if u in valid_unit_ids))
        else:
            valid_ordered = []

        t_row = session.get(InspectionTaskORM, tid)
        if t_row is None:
            t_row = InspectionTaskORM(id=tid, loop_id=lid)
            session.add(t_row)
        t_row.loop_id = lid
        t_row.position = pos
        t_row.task_type = task_type
        t_row.dm = _str_or_empty(task.get("dm"))
        t_row.description = _str_or_empty(task.get("desc"))
        t_row.method = _str_or_empty(task.get("method"))
        t_row.interval = _str_or_empty(task.get("interval"))
        t_row.due_date = _str_or_empty(task.get("dueDate"))
        t_row.done_date = _str_or_empty(task.get("doneDate"))
        t_row.ech_id = _opt_nonempty_str(task.get("ech"))
        t_row.status = status
        t_row.trigger_type = _str_or_empty(task.get("triggerType") or "人工创建")
        t_row.target_fields = copy.deepcopy(task.get("targetFields")) if isinstance(task.get("targetFields"), list) else None
        t_row.asset_ids = copy.deepcopy(task.get("assetIds")) if isinstance(task.get("assetIds"), list) else None
        t_row.component_tags = copy.deepcopy(task.get("componentTags")) if isinstance(task.get("componentTags"), list) else None
        t_row.extra_metadata = t_extra or None
        session.flush()

        session.execute(delete(TaskConditionUnitORM).where(TaskConditionUnitORM.task_id == tid))
        for u_pos, uid in enumerate(valid_ordered):
            session.add(TaskConditionUnitORM(task_id=tid, unit_id=uid, position=u_pos))

        session.execute(delete(TaskReturnORM).where(TaskReturnORM.task_id == tid))
        for r_pos, r in enumerate(task.get("returns") or []):
            if not isinstance(r, dict):
                continue
            r_src = _opt_nonempty_str(r.get("thicknessSource"))
            if r_src is not None and r_src not in _ALLOWED_THICKNESS_SOURCES:
                raise ValueError(f"非法测厚来源: {r_src}")
            r_ech = _opt_nonempty_str(r.get("ech"))
            r_extra = _extra_keys(r, _RETURN_KNOWN_KEYS)
            r_opt = sorted(k for k in _RETURN_KNOWN_KEYS if k in r and k != "returnId")
            r_extra["__optionalKeys"] = r_opt
            if r_ech is not None and r_ech not in valid_ech_ids:
                r_extra["ech_raw"] = r_ech
                r_ech = None
            session.add(
                TaskReturnORM(
                    task_id=tid,
                    position=r_pos,
                    return_id=str(r.get("returnId") or f"{tid}-R{r_pos + 1:02d}"),
                    done_date=_opt_str(r.get("doneDate")),
                    measured_thickness=_opt_float(r.get("measuredThickness")),
                    thickness_source=r_src,
                    ech_id=r_ech,
                    cml_name=_opt_str(r.get("cmlName")),
                    conclusion=_opt_str(r.get("conclusion")),
                    inspector=_opt_str(r.get("inspector")),
                    previous_thickness=_opt_float(r.get("previousThickness")),
                    previous_date=_opt_str(r.get("previousDate")),
                    delta_days=_opt_int(r.get("deltaDays")),
                    current_rate=_opt_float(r.get("currentRate")),
                    recorded_at=_opt_str(r.get("recordedAt")),
                    extra_metadata=r_extra,
                )
            )

        session.execute(delete(TaskDueDateHistoryORM).where(TaskDueDateHistoryORM.task_id == tid))
        for h_pos, h in enumerate(task.get("dueDateHistory") or []):
            if not isinstance(h, dict):
                continue
            h_opt = sorted(k for k in _DDH_KNOWN_KEYS if k in h)
            h_extra = _safe_replace_extra(_extra_keys(h, _DDH_KNOWN_KEYS), {"__optionalKeys": h_opt})
            session.add(
                TaskDueDateHistoryORM(
                    task_id=tid,
                    position=h_pos,
                    from_date=_opt_str(h.get("from")),
                    to_date=_opt_str(h.get("to")),
                    source=_opt_str(h.get("source")),
                    changed_by=_opt_str(h.get("changedBy")),
                    reason=_opt_str(h.get("reason")),
                    advanced_days=_opt_int(h.get("advancedDays")),
                    iow_id=_opt_str(h.get("iowId")),
                    iow_status=_opt_str(h.get("iowStatus")),
                    changed_at=_opt_str(h.get("changedAt")),
                    extra_metadata=h_extra,
                )
            )

        session.execute(delete(TaskTriggerEvidenceORM).where(TaskTriggerEvidenceORM.task_id == tid))
        for ev_pos, ev in enumerate(task.get("triggerEvidence") or []):
            if not isinstance(ev, dict):
                continue
            ev_opt = sorted(k for k in _TEV_KNOWN_KEYS if k in ev)
            ev_extra = _safe_replace_extra(_extra_keys(ev, _TEV_KNOWN_KEYS), {"__optionalKeys": ev_opt})
            session.add(
                TaskTriggerEvidenceORM(
                    task_id=tid,
                    position=ev_pos,
                    evidence_type=_opt_str(ev.get("type")),
                    summary=_opt_str(ev.get("summary")),
                    detected_at=_opt_str(ev.get("detectedAt")),
                    snapshot=copy.deepcopy(ev.get("snapshot")) if isinstance(ev.get("snapshot"), dict) else None,
                    extra_metadata=ev_extra,
                )
            )

        ver = task.get("verificationResult")
        if isinstance(ver, dict):
            ar = ver.get("autoRecognition") if isinstance(ver.get("autoRecognition"), dict) else None
            v_opt = sorted(k for k in _VER_KNOWN_KEYS if k in ver and k != "autoRecognition")
            v_extra = _safe_replace_extra(_extra_keys(ver, _VER_KNOWN_KEYS), {"__optionalKeys": v_opt})
            vr = session.get(TaskVerificationResultORM, tid)
            if vr is None:
                vr = TaskVerificationResultORM(task_id=tid)
                session.add(vr)
            vr.verified_temperature_c = _encode_temp(ver.get("verifiedTemperatureC"))
            vr.note = _opt_str(ver.get("note"))
            vr.done_date = _opt_str(ver.get("doneDate"))
            vr.verified_by = _opt_str(ver.get("verifiedBy"))
            vr.verified_at = _opt_str(ver.get("verifiedAt"))
            vr.source_task_id = _opt_str(ver.get("sourceTaskId"))
            vr.auto_recognition_attempted = _opt_bool(ar.get("attempted")) if ar is not None else None
            vr.auto_recognition_ok = _opt_bool(ar.get("ok")) if ar is not None else None
            vr.auto_recognition_reason = _opt_str(ar.get("reason")) if ar is not None else None
            vr.raw_extra = v_extra
        else:
            session.execute(delete(TaskVerificationResultORM).where(TaskVerificationResultORM.task_id == tid))

    stale_task_ids = [et.id for et in existing_tasks if et.id not in desired_task_ids]
    if stale_task_ids:
        session.execute(delete(InspectionTaskORM).where(InspectionTaskORM.id.in_(stale_task_ids)))


def _eq_comparable(eq: dict[str, Any] | None) -> dict[str, Any] | None:
    if eq is None:
        return None
    return {k: v for k, v in eq.items() if k not in ("loopId", "loopIds")}


def sync_state_to_orm(
    session: Session,
    state: dict[str, Any],
    base_state: dict[str, Any] | None = None,
) -> None:
    """将工作区状态字典按外键依赖顺序增量同步至规范化 ORM 表（不 commit）。"""
    eq_list = [e for e in (state.get("equipment") or []) if isinstance(e, dict) and e.get("id")]
    cmls_list = [c for c in (state.get("cmls") or []) if isinstance(c, dict) and c.get("name")]
    echs_list = [e for e in (state.get("echs") or []) if isinstance(e, dict) and e.get("id")]
    loops_dict = {str(k): v for k, v in (state.get("loops") or {}).items() if isinstance(v, dict)}

    base_eq_map: dict[str, tuple[int, dict[str, Any]]] = {}
    base_cml_map: dict[str, dict[str, Any]] = {}
    base_ech_map: dict[str, dict[str, Any]] = {}
    base_loop_map: dict[str, dict[str, Any]] = {}
    if isinstance(base_state, dict):
        for i, e in enumerate(base_state.get("equipment") or []):
            if isinstance(e, dict) and e.get("id"):
                base_eq_map[str(e["id"])] = (i, e)
        for c in base_state.get("cmls") or []:
            if isinstance(c, dict) and c.get("name"):
                base_cml_map[str(c["name"])] = c
        for e in base_state.get("echs") or []:
            if isinstance(e, dict) and e.get("id"):
                base_ech_map[str(e["id"])] = e
        for k, v in (base_state.get("loops") or {}).items():
            if isinstance(v, dict):
                base_loop_map[str(k)] = v

    # 1. Equipment & Condition Units (upsert changed first, then delete removed)
    desired_eq_ids = {str(e["id"]) for e in eq_list}
    for pos, eq in enumerate(eq_list):
        eid = str(eq["id"])
        prev = base_eq_map.get(eid)
        if prev is not None and prev[0] == pos and _eq_comparable(prev[1]) == _eq_comparable(eq):
            continue
        _sync_single_equipment(session, pos, eq)
    session.flush()

    existing_eq_ids = set(session.execute(select(EquipmentAssetORM.id)).scalars().all())
    valid_eq_ids = desired_eq_ids | (existing_eq_ids & desired_eq_ids)
    valid_unit_ids = set(session.execute(select(ConditionUnitORM.id)).scalars().all())

    # 2. eCH records (must exist before task_returns FK)
    desired_ech_ids = {str(e["id"]) for e in echs_list}
    for e in echs_list:
        ech_id = str(e["id"])
        if ech_id in base_ech_map and base_ech_map[ech_id] == e:
            continue
        t_src = _opt_nonempty_str(e.get("thicknessSource"))
        if t_src is not None and t_src not in _ALLOWED_THICKNESS_SOURCES:
            raise ValueError(f"非法 eCH 测厚来源: {t_src}")
        doc = {k: copy.deepcopy(v) for k, v in e.items() if k not in _ECH_SCALAR_KEYS}
        row = session.get(EchRecordORM, ech_id)
        if row is None:
            row = EchRecordORM(id=ech_id)
            session.add(row)
        row.equipment_id = _str_or_empty(e.get("equipment"))
        row.condition_date = _str_or_empty(e.get("conditionDate"))
        row.event = _str_or_empty(e.get("event"))
        row.description = _str_or_empty(e.get("description"))
        row.status = _str_or_empty(e.get("status"))
        row.template = _str_or_empty(e.get("template"))
        row.scope = _str_or_empty(e.get("scope"))
        row.scope_desc = _str_or_empty(e.get("scopeDesc"))
        row.narrative = _str_or_empty(e.get("narrative"))
        row.approved_by = _str_or_empty(e.get("approvedBy"))
        row.approved_at = _str_or_empty(e.get("approvedAt"))
        row.thickness_source = t_src
        row.document = doc or None
    session.flush()

    # 3. CML points (upsert changed, delete removed)
    desired_cml_names = {str(c["name"]) for c in cmls_list}
    for c in cmls_list:
        cname = str(c["name"])
        if cname in base_cml_map and base_cml_map[cname] == c:
            continue
        raw_aid = _opt_nonempty_str(c.get("assetId"))
        raw_uid = _opt_nonempty_str(c.get("conditionUnitId"))
        c_opt = sorted(k for k in _CML_KNOWN_KEYS if k in c and k != "name")
        c_extra = _safe_replace_extra(_extra_keys(c, _CML_KNOWN_KEYS), {"__optionalKeys": c_opt})
        fk_aid = raw_aid if (raw_aid and raw_aid in valid_eq_ids) else None
        fk_uid = raw_uid if (raw_uid and raw_uid in valid_unit_ids) else None
        if raw_aid and fk_aid is None:
            c_extra = _safe_replace_extra(c_extra, {"__rawAssetId": raw_aid})
        if raw_uid and fk_uid is None:
            c_extra = _safe_replace_extra(c_extra, {"__rawConditionUnitId": raw_uid})

        row = session.get(CmlPointORM, cname)
        if row is None:
            row = CmlPointORM(name=cname)
            session.add(row)
        row.asset_id = fk_aid
        row.condition_unit_id = fk_uid
        row.part_name = _opt_str(c.get("partName"))
        row.type = _opt_str(c.get("type"))
        row.desc = _opt_str(c.get("desc"))
        row.drain = _opt_str(c.get("drain"))
        row.char_tk = _opt_float(c.get("charTk"))
        row.renewal = _opt_float(c.get("renewal"))
        row.renewal_estimated = _opt_bool(c.get("renewalEstimated"))
        row.method = _opt_str(c.get("method"))
        row.measured_jit = _opt_str(c.get("measuredJit"))
        row.status = _opt_str(c.get("status"))
        row.position = _opt_str(c.get("position"))
        row.drawing = _opt_str(c.get("drawing"))
        row.max_cr = _opt_float(c.get("maxCr"))
        row.last_value = _opt_float(c.get("lastValue"))
        row.last_date = _opt_str(c.get("lastDate"))
        row.eva_row = _opt_int(c.get("evaRow"))
        row.eva_col = _opt_int(c.get("evaCol"))
        row.extra_metadata = c_extra
    stale_cmls = set(session.execute(select(CmlPointORM.name)).scalars().all()) - desired_cml_names
    if stale_cmls:
        session.execute(delete(CmlPointORM).where(CmlPointORM.name.in_(stale_cmls)))

    # 4. Loops + members + IOWs + tasks
    for lid, lp in loops_dict.items():
        if lid in base_loop_map and base_loop_map[lid] == lp:
            continue
        _sync_single_loop(
            session, lid, lp, valid_unit_ids=valid_unit_ids, valid_ech_ids=desired_ech_ids
        )
    stale_loops = set(session.execute(select(CorrosionLoopORM.id)).scalars().all()) - set(loops_dict.keys())
    if stale_loops:
        session.execute(delete(CorrosionLoopORM).where(CorrosionLoopORM.id.in_(stale_loops)))

    # 5. Delete stale eCHs and equipment last (so FK cascade order is clean)
    stale_echs = set(session.execute(select(EchRecordORM.id)).scalars().all()) - desired_ech_ids
    if stale_echs:
        session.execute(delete(EchRecordORM).where(EchRecordORM.id.in_(stale_echs)))

    stale_eq_ids = existing_eq_ids - desired_eq_ids
    if stale_eq_ids:
        session.execute(delete(EquipmentAssetORM).where(EquipmentAssetORM.id.in_(stale_eq_ids)))

    session.flush()
