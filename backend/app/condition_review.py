"""工况核认纯规则：八项资产级工况、四类部件的衬里工况项、指纹与冲突判定。

本模块不依赖 store / 数据库，供导入器、识别适配层、任务规则与 API 共用。
"""
from __future__ import annotations

import copy
import hashlib
import json
import math
from datetime import datetime
from decimal import Decimal, InvalidOperation
from typing import Any

from .temperature_value import canonical_temperature, parse_temperature_storage

ENGINEER = "卢克·古罗塔"

UNIT_FIELDS: tuple[str, ...] = (
    "material",
    "medium",
    "operatingTemperatureC",
    "operatingPressureMpa",
    "insulated",
    "pwht",
    "corrosionAllowanceMm",
    "designLifeYears",
)

LINING_FIELDS: tuple[str, ...] = ("liningPresent", "liningMaterial", "liningThicknessMm")
PART_UNIT_FIELDS: tuple[str, ...] = UNIT_FIELDS + LINING_FIELDS
CONFLICT_FINGERPRINT_VERSION = 2

CORE_FIELDS: tuple[str, ...] = (
    "material",
    "medium",
    "operatingTemperatureC",
    "operatingPressureMpa",
    "insulated",
    "pwht",
)

NUMERIC_FIELDS = (
    "operatingTemperatureC",
    "operatingPressureMpa",
    "corrosionAllowanceMm",
    "designLifeYears",
)
BOOL_FIELDS = ("insulated", "pwht")
TEXT_FIELDS = ("material", "medium")

STATUS_PENDING = "待确定"
STATUS_CONFIRMED = "已确认"
CONFIRMED_SOURCES = ("人工核认", "人工修改", "数据核实任务")


class ConditionReviewError(ValueError):
    """工况八项校验失败（API 映射为 422）。"""


def _now_iso() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def _normalize_text(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    text = value.strip()
    return text or None


def _finite_number(value: Any) -> float | None:
    """严格有限数值（bool 不算数值）；非法返回 None。"""
    if value is None or isinstance(value, bool) or not isinstance(value, (int, float, Decimal)):
        return None
    try:
        num = float(value)
    except (TypeError, ValueError, OverflowError):
        return None
    if not math.isfinite(num):
        return None
    return num


def _canonical_number(value: Any) -> str | None:
    num = _finite_number(value)
    if num is None:
        return None
    try:
        dec = Decimal(str(value))
    except (InvalidOperation, ValueError):
        dec = Decimal(str(num))
    if not dec.is_finite():
        return None
    if dec == 0:
        return "0"
    return format(dec.normalize(), "f")


def _canonical_core(values: dict[str, Any]) -> dict[str, Any]:
    return {
        "material": _normalize_text(values.get("material")) if isinstance(values.get("material"), str) else None,
        "medium": _normalize_text(values.get("medium")) if isinstance(values.get("medium"), str) else None,
        "operatingTemperatureC": canonical_temperature(values.get("operatingTemperatureC")),
        "operatingPressureMpa": _canonical_number(values.get("operatingPressureMpa")),
        "insulated": values.get("insulated") if isinstance(values.get("insulated"), bool) else None,
        "pwht": values.get("pwht") if isinstance(values.get("pwht"), bool) else None,
    }


def effective_recognition_material(values: dict[str, Any] | None) -> tuple[str, str]:
    """返回送入识别引擎的(有效接触材质, 角色)；只有确认的 true 才采用衬里材质。"""
    source = values if isinstance(values, dict) else {}
    if source.get("liningPresent") is True:
        material = _normalize_text(source.get("liningMaterial")) or ""
        return material, "lining"
    material = _normalize_text(source.get("material")) or ""
    return material, "base"


def compute_input_fingerprint(values: dict[str, Any]) -> str:
    """六项核心识别指纹；非 true 与旧算法逐字节兼容，true 改用衬里材质并标记角色。"""
    core = _canonical_core(values if isinstance(values, dict) else {})
    if isinstance(values, dict) and values.get("liningPresent") is True:
        core["material"] = _normalize_text(values.get("liningMaterial"))
        core["wettedMaterialRole"] = "lining"
    payload = json.dumps(core, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def _empty_values() -> dict[str, Any]:
    return {
        "material": None,
        "medium": None,
        "operatingTemperatureC": None,
        "operatingPressureMpa": None,
        "insulated": None,
        "pwht": None,
        "corrosionAllowanceMm": None,
        "designLifeYears": None,
    }


def _empty_part_values() -> dict[str, Any]:
    values = _empty_values()
    values.update({field: None for field in LINING_FIELDS})
    return values


def _clean_prefill_values(
    prefill: dict[str, Any],
    *,
    include_lining: bool = False,
) -> dict[str, Any]:
    """把导入/手工预填值规整为合法或 null；待确定阶段允许衬里三态未选择及候选。"""
    source = prefill if isinstance(prefill, dict) else {}
    values = _empty_part_values() if include_lining else _empty_values()
    for field in TEXT_FIELDS:
        values[field] = _normalize_text(source.get(field))
    values["operatingTemperatureC"] = parse_temperature_storage(source.get("operatingTemperatureC"))
    values["operatingPressureMpa"] = _finite_number(source.get("operatingPressureMpa"))
    for field in BOOL_FIELDS:
        raw = source.get(field)
        values[field] = raw if isinstance(raw, bool) else None
    ca = _finite_number(source.get("corrosionAllowanceMm"))
    values["corrosionAllowanceMm"] = ca if ca is not None and ca >= 0 else None
    life = _finite_number(source.get("designLifeYears"))
    values["designLifeYears"] = life if life is not None and life > 0 else None
    if include_lining:
        present = source.get("liningPresent")
        values["liningPresent"] = present if isinstance(present, bool) else None
        values["liningMaterial"] = _normalize_text(source.get("liningMaterial"))
        thickness = _finite_number(source.get("liningThicknessMm"))
        values["liningThicknessMm"] = thickness if thickness is not None and thickness > 0 else None
    return values


def compute_values_fingerprint(
    values: dict[str, Any] | None,
    *,
    part_scope: bool = False,
) -> str:
    """完整值指纹：资产/管道沿用八项；四类部件严格比较含三态衬里的十一项。"""
    cleaned = _clean_prefill_values(
        values if isinstance(values, dict) else {},
        include_lining=part_scope,
    )
    payload = json.dumps(cleaned, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def compute_legacy_values_fingerprint(values: dict[str, Any] | None) -> str:
    """独立重算旧八项完整指纹，供旧部件冲突及管道/资产级冲突兼容判断。"""
    return compute_values_fingerprint(values, part_scope=False)


def values_equal_strict(
    left: dict[str, Any] | None,
    right: dict[str, Any] | None,
    *,
    part_scope: bool = False,
) -> bool:
    """严格值相等：部件比较完整十一项且 null 与 false 不同；非部件仅比较旧八项。"""
    fields = PART_UNIT_FIELDS if part_scope else UNIT_FIELDS
    lvalues = _clean_prefill_values(
        left if isinstance(left, dict) else {}, include_lining=part_scope
    )
    rvalues = _clean_prefill_values(
        right if isinstance(right, dict) else {}, include_lining=part_scope
    )
    return all(lvalues.get(field) == rvalues.get(field) for field in fields)


def project_candidate_values(
    existing_values: dict[str, Any] | None,
    candidate_values: dict[str, Any] | None,
    *,
    part_scope: bool = True,
) -> dict[str, Any]:
    """按已确认衬里选择投影候选：true 采用候选衬里值；其他确认布尔忽略候选衬里值。"""
    candidate = candidate_values if isinstance(candidate_values, dict) else {}
    base = _clean_prefill_values(candidate, include_lining=False)
    if not part_scope:
        return base
    candidate_clean = _clean_prefill_values(candidate, include_lining=True)
    existing = existing_values if isinstance(existing_values, dict) else {}
    if existing.get("liningPresent") is True:
        return {
            **base,
            "liningPresent": True,
            "liningMaterial": candidate_clean["liningMaterial"],
            "liningThicknessMm": candidate_clean["liningThicknessMm"],
        }
    return {
        **base,
        "liningPresent": False,
        "liningMaterial": None,
        "liningThicknessMm": None,
    }


def source_conflict_resolved(
    conflict: Any,
    new_values: dict[str, Any],
    new_input_fingerprint: str,
    *,
    part_scope: bool,
) -> bool:
    """按作用域优先判断来源冲突是否闭环；部件新冲突用 11 项严格投影，旧冲突用八项。"""
    if not isinstance(conflict, dict):
        return False
    if not part_scope:
        full = conflict.get("candidateValuesFingerprint")
        return isinstance(full, str) and bool(full) and full == compute_legacy_values_fingerprint(new_values)
    version = conflict.get("fingerprintVersion")
    raw = conflict.get("candidateValues")
    if isinstance(version, int) and version >= CONFLICT_FINGERPRINT_VERSION and isinstance(raw, dict):
        projected = project_candidate_values(new_values, raw, part_scope=True)
        return compute_values_fingerprint(projected, part_scope=True) == compute_values_fingerprint(
            new_values, part_scope=True
        )
    full = conflict.get("candidateValuesFingerprint")
    return (
        isinstance(full, str)
        and bool(full)
        and full == compute_legacy_values_fingerprint(new_values)
    )


def refresh_source_conflict(conflict: Any, new_values: dict[str, Any]) -> Any:
    """部件仍冲突时按新确认值刷新投影；无 candidateValues 的旧冲突原对象返回。"""
    if not isinstance(conflict, dict) or not isinstance(conflict.get("candidateValues"), dict):
        return conflict
    raw = conflict["candidateValues"]
    projected = project_candidate_values(new_values, raw, part_scope=True)
    raw_full = conflict.get("candidateValuesFingerprint")
    if not isinstance(raw_full, str) or not raw_full:
        raw_full = compute_values_fingerprint(raw, part_scope=True)
    refreshed = copy.deepcopy(conflict)
    refreshed["fingerprintVersion"] = CONFLICT_FINGERPRINT_VERSION
    refreshed["projectedCandidateValues"] = projected
    refreshed["candidateValuesFingerprint"] = raw_full
    refreshed["existingValuesFingerprint"] = compute_values_fingerprint(new_values, part_scope=True)
    refreshed["candidateFingerprint"] = compute_input_fingerprint(projected)
    refreshed["existingFingerprint"] = compute_input_fingerprint(new_values)
    refreshed["changedFields"] = [
        field
        for field in PART_UNIT_FIELDS
        if not values_equal_strict(
            {field: projected.get(field)},
            {field: new_values.get(field)},
            part_scope=True,
        )
    ]
    return refreshed


def new_condition_review(
    prefill: dict[str, Any] | None = None,
    *,
    include_lining: bool = False,
) -> dict[str, Any]:
    """新建一个「待确定」工况快照（revision=0，无确认人/时间）。

    预填可传扁平八项，也可传 ``{"values": {...}, "sourceText": {...}}``。
    ``sourceText`` 固定保留 ``insulation`` / ``temperatureRaw`` 两个参考字段。
    """
    raw = prefill if isinstance(prefill, dict) else {}
    src_values = raw.get("values") if isinstance(raw.get("values"), dict) else raw
    values = _clean_prefill_values(src_values, include_lining=include_lining)
    source = raw.get("sourceText") if isinstance(raw.get("sourceText"), dict) else {}
    insulation_text = source.get("insulation")
    if insulation_text is None:
        insulation_text = raw.get("insulationText", "")
    raw_temp = source.get("temperatureRaw")
    if raw_temp is None:
        raw_temp = ""
    source_text = {
        "insulation": str(insulation_text) if insulation_text is not None else "",
        "temperatureRaw": str(raw_temp) if raw_temp is not None else "",
    }
    if include_lining:
        material_raw = source.get("liningMaterialRaw")
        if material_raw is None:
            material_raw = raw.get("liningMaterialRaw", "")
        thickness_raw = source.get("liningThicknessRaw")
        if thickness_raw is None:
            thickness_raw = raw.get("liningThicknessRaw", "")
        source_text["liningMaterialRaw"] = str(material_raw) if material_raw is not None else ""
        source_text["liningThicknessRaw"] = str(thickness_raw) if thickness_raw is not None else ""
    return {
        "status": STATUS_PENDING,
        "values": values,
        "sourceText": source_text,
        "confirmedBy": None,
        "confirmedAt": None,
        "confirmedSource": None,
        "revision": 0,
        "inputFingerprint": compute_input_fingerprint(values),
    }


def validate_review_values(values: Any, *, part_scope: bool = False) -> dict[str, Any]:
    """严格校验保存请求；四类部件额外要求合法三态衬里项，非部件只接受旧八项。"""
    if not isinstance(values, dict):
        raise ConditionReviewError(
            "values 必须是包含十一项工况的对象" if part_scope else "values 必须是包含八项工况的对象"
        )
    fields = PART_UNIT_FIELDS if part_scope else UNIT_FIELDS
    unknown = sorted(set(values.keys()) - set(fields))
    if unknown:
        raise ConditionReviewError(f"values 存在未知字段: {', '.join(unknown)}")
    missing = [field for field in fields if field not in values]
    if missing:
        raise ConditionReviewError(f"工况缺少字段: {', '.join(missing)}")

    cleaned: dict[str, Any] = {}
    for field in TEXT_FIELDS:
        raw = values.get(field)
        if not isinstance(raw, str):
            raise ConditionReviewError(f"{field} 必须是文本")
        text = raw.strip()
        if not text:
            raise ConditionReviewError(f"{field} 不能为空")
        cleaned[field] = text
    temperature = parse_temperature_storage(values.get("operatingTemperatureC"))
    if temperature is None:
        raise ConditionReviewError(
            "operatingTemperatureC 必须是有限数值，或进/出两端值（如 420/355.28 或 进420/出355.28）"
        )
    cleaned["operatingTemperatureC"] = temperature
    pressure = _finite_number(values.get("operatingPressureMpa"))
    if pressure is None:
        raise ConditionReviewError("operatingPressureMpa 必须是有限数值")
    cleaned["operatingPressureMpa"] = pressure
    for field in BOOL_FIELDS:
        raw = values.get(field)
        if not isinstance(raw, bool):
            raise ConditionReviewError(f"{field} 必须是布尔值 true/false")
        cleaned[field] = raw
    ca = _finite_number(values.get("corrosionAllowanceMm"))
    if ca is None:
        raise ConditionReviewError("corrosionAllowanceMm 必须是有限数值")
    if ca < 0:
        raise ConditionReviewError("corrosionAllowanceMm 必须大于或等于 0")
    cleaned["corrosionAllowanceMm"] = ca
    life = _finite_number(values.get("designLifeYears"))
    if life is None:
        raise ConditionReviewError("designLifeYears 必须是有限数值")
    if life <= 0:
        raise ConditionReviewError("designLifeYears 必须大于 0")
    cleaned["designLifeYears"] = life
    if part_scope:
        present = values.get("liningPresent")
        if not isinstance(present, bool):
            raise ConditionReviewError("liningPresent 必须是布尔值 true/false，未选择衬里不能保存确认")
        material = values.get("liningMaterial")
        thickness = values.get("liningThicknessMm")
        if present:
            if not isinstance(material, str) or not material.strip():
                raise ConditionReviewError("存在衬里时 liningMaterial 不能为空")
            lining_thickness = _finite_number(thickness)
            if lining_thickness is None or lining_thickness <= 0:
                raise ConditionReviewError("存在衬里时 liningThicknessMm 必须是大于 0 的有限数值")
            cleaned["liningPresent"] = True
            cleaned["liningMaterial"] = material.strip()
            cleaned["liningThicknessMm"] = lining_thickness
        else:
            if material is not None:
                raise ConditionReviewError("不存在衬里时 liningMaterial 必须为 null")
            if thickness is not None:
                raise ConditionReviewError("不存在衬里时 liningThicknessMm 必须为 null")
            cleaned["liningPresent"] = False
            cleaned["liningMaterial"] = None
            cleaned["liningThicknessMm"] = None
    # 固定键顺序
    return {field: cleaned[field] for field in fields}


def _values_equal(left: dict[str, Any], right: dict[str, Any]) -> bool:
    for field in TEXT_FIELDS:
        if (left.get(field) or None) != (right.get(field) or None):
            return False
    if canonical_temperature(left.get("operatingTemperatureC")) != canonical_temperature(right.get("operatingTemperatureC")):
        return False
    for field in ("operatingPressureMpa", "corrosionAllowanceMm", "designLifeYears"):
        lv, rv = _finite_number(left.get(field)), _finite_number(right.get(field))
        if lv is None or rv is None:
            if not (lv is None and rv is None):
                return False
        else:
            try:
                if Decimal(str(lv)) != Decimal(str(rv)):
                    return False
            except InvalidOperation:
                if lv != rv:
                    return False
    for field in BOOL_FIELDS:
        if left.get(field) is not right.get(field):
            return False
    return True


def _clear_recognition_lists(unit: dict[str, Any]) -> bool:
    """删除旧识别与兼容列表（含人工裁定/人工新增）；返回此前是否存在识别数据。"""
    had = bool(unit.get("recognition")) or bool(unit.get("recognizedMechanisms")) or bool(
        unit.get("effectiveMechanisms")
    )
    unit.pop("recognition", None)
    if not unit.get("recognizedMechanisms"):
        unit["recognizedMechanisms"] = []
    else:
        unit["recognizedMechanisms"] = []
    if not unit.get("effectiveMechanisms"):
        unit["effectiveMechanisms"] = []
    else:
        unit["effectiveMechanisms"] = []
    return had


def is_recognition_valid(unit: dict[str, Any] | None) -> bool:
    """唯一有效期口径：已确认、未标记失效且 recognition.inputFingerprint 与当前 review 一致。"""
    if not isinstance(unit, dict):
        return False
    review = unit.get("conditionReview")
    recognition = unit.get("recognition")
    if not isinstance(review, dict) or review.get("status") != STATUS_CONFIRMED:
        return False
    if not isinstance(recognition, dict):
        return False
    if recognition.get("archived") is True or str(recognition.get("invalidatedAt") or "").strip():
        return False
    if not isinstance(recognition.get("mechanisms"), list):
        return False
    fingerprint = review.get("inputFingerprint")
    return bool(fingerprint) and recognition.get("inputFingerprint") == fingerprint


def validate_and_save_review(
    part_or_asset: dict[str, Any],
    values: dict[str, Any],
    operator: str = ENGINEER,
    source: str = "人工核认",
    now: str | None = None,
    *,
    requires_lining: bool | None = None,
) -> dict[str, Any]:
    """校验并确认工况；部件包含衬里三态项，无变化重复保存为 no-op 并刷新冲突投影。"""
    unit = part_or_asset
    part_scope = (
        bool(str(unit.get("partName") or "").strip())
        if requires_lining is None
        else bool(requires_lining)
    )
    cleaned = validate_review_values(values, part_scope=part_scope)
    old = unit.get("conditionReview") if isinstance(unit.get("conditionReview"), dict) else None
    old_status = old.get("status") if old else STATUS_PENDING
    empty_values = _empty_part_values() if part_scope else _empty_values()
    old_values = old.get("values") if old and isinstance(old.get("values"), dict) else empty_values
    was_confirmed = old_status == STATUS_CONFIRMED

    if was_confirmed and old is not None and values_equal_strict(
        old_values, cleaned, part_scope=part_scope
    ):
        conflict = unit.get("sourceConflict")
        if source_conflict_resolved(
            conflict,
            cleaned,
            old.get("inputFingerprint") or compute_input_fingerprint(old_values),
            part_scope=part_scope,
        ):
            unit.pop("sourceConflict", None)
        elif part_scope and isinstance(conflict, dict):
            unit["sourceConflict"] = refresh_source_conflict(conflict, cleaned)
        return {
            "ok": True,
            "unitId": unit.get("id"),
            "conditionReview": old,
            "recognitionInvalidated": False,
            "changed": False,
        }

    old_fingerprint = (
        old.get("inputFingerprint")
        if old and isinstance(old.get("inputFingerprint"), str) and old.get("inputFingerprint")
        else compute_input_fingerprint(old_values)
    )
    new_fingerprint = compute_input_fingerprint(cleaned)
    core_changed = new_fingerprint != old_fingerprint
    old_revision = old.get("revision", 0) if old else 0
    try:
        revision = int(old_revision)
    except (TypeError, ValueError):
        revision = 0

    timestamp = now or _now_iso()
    confirmed_at = old.get("confirmedAt") if was_confirmed and old else None
    if not was_confirmed:
        confirmed_source = "人工核认"
        confirmed_by = operator
        confirmed_at = timestamp
    else:
        confirmed_source = "数据核实任务" if source == "数据核实任务" else "人工修改"
        confirmed_by = operator
        confirmed_at = timestamp

    new_review = {
        "status": STATUS_CONFIRMED,
        "values": cleaned,
        "sourceText": copy.deepcopy(old.get("sourceText", {})) if old else {},
        "confirmedBy": confirmed_by,
        "confirmedAt": confirmed_at,
        "confirmedSource": confirmed_source,
        "revision": revision + 1,
        "inputFingerprint": new_fingerprint,
    }
    if not isinstance(new_review["sourceText"], dict):
        new_review["sourceText"] = {}

    recognition_invalidated = False
    if core_changed or not was_confirmed:
        # 未绑定旧识别在首次确认时也一律清除，避免旧自动结果冒充当前结果。
        had = bool(unit.get("recognition")) or bool(unit.get("recognizedMechanisms")) or bool(
            unit.get("effectiveMechanisms")
        )
        if core_changed or not is_recognition_valid(unit):
            _clear_recognition_lists(unit)
            recognition_invalidated = had
            if core_changed and was_confirmed:
                recognition_invalidated = had
    unit["conditionReview"] = new_review
    conflict = unit.get("sourceConflict")
    if source_conflict_resolved(
        conflict, new_review["values"], new_fingerprint, part_scope=part_scope
    ):
        # 工程师显式确认/更正后的工况与最近一次导入候选一致，冲突提示闭环。
        unit.pop("sourceConflict", None)
    elif part_scope and isinstance(conflict, dict):
        # 仍未闭环时按工程师的新确认选择刷新投影，避免前端展示过期候选。
        unit["sourceConflict"] = refresh_source_conflict(conflict, new_review["values"])
    return {
        "ok": True,
        "unitId": unit.get("id"),
        "conditionReview": new_review,
        "recognitionInvalidated": recognition_invalidated,
        "changed": True,
    }


def apply_verified_temperature(
    unit: dict[str, Any],
    verified_temperature_c: float | str,
    operator: str = ENGINEER,
    now: str | None = None,
) -> dict[str, Any]:
    """数据核实回传更新操作温度：值变则 revision++/来源=数据核实任务/清旧识别；值同则原样。"""
    verified = parse_temperature_storage(verified_temperature_c)
    if verified is None:
        raise ConditionReviewError(
            "verifiedTemperatureC 必须是有限数值，或进/出两端值（如 420/355.28 或 进420/出355.28）"
        )
    review = unit.get("conditionReview")
    if not isinstance(review, dict) or review.get("status") != STATUS_CONFIRMED:
        raise ConditionReviewError("工况尚未确认，不能回传数据核实结果")
    old_values = dict(review.get("values") or {})
    same = canonical_temperature(old_values.get("operatingTemperatureC")) == canonical_temperature(verified)
    if same:
        return {
            "changed": False,
            "conditionReview": review,
            "recognitionInvalidated": False,
        }
    new_values = copy.deepcopy(old_values)
    new_values["operatingTemperatureC"] = verified
    new_fingerprint = compute_input_fingerprint(new_values)
    had = bool(unit.get("recognition")) or bool(unit.get("recognizedMechanisms")) or bool(
        unit.get("effectiveMechanisms")
    )
    _clear_recognition_lists(unit)
    new_review = copy.deepcopy(review)
    new_review["status"] = STATUS_CONFIRMED
    new_review["values"] = new_values
    new_review["revision"] = int(review.get("revision") or 0) + 1
    new_review["confirmedBy"] = operator
    new_review["confirmedAt"] = now or _now_iso()
    new_review["confirmedSource"] = "数据核实任务"
    new_review["inputFingerprint"] = new_fingerprint
    unit["conditionReview"] = new_review
    return {
        "changed": True,
        "conditionReview": new_review,
        "recognitionInvalidated": had,
    }


def find_condition_unit(
    state: dict[str, Any] | None,
    asset_id: str,
    component_id: str,
) -> dict[str, Any] | None:
    """按 condition_scope 的核认单元口径定位目标资产下的唯一单元。"""
    # 局部 import：condition_scope 在模块顶层 import 本模块，避免循环 import。
    from .condition_scope import _asset_units

    for asset in (state or {}).get("equipment", []) or []:
        if not isinstance(asset, dict) or str(asset.get("id") or "") != str(asset_id):
            continue
        for unit in _asset_units(asset):
            if str(unit.get("id") or "") == str(component_id):
                return unit
        return None
    return None
