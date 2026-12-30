"""SQLAlchemy 2.0 ORM 实体模型（20 张规范化表 = 1 参考字典 + 19 业务/子表）。

遵循 `schema-manifest.md`（2026-12-24 审定）：
- 核心关系、状态、成员、IOW、核认单元、工况、识别机理、任务、回传、历史、证据、核实结果全部规范化建表。
- 仅对明确白名单的半结构化证据/展示叶子字段使用 JSONB 列；不保留整包业务对象 `payload` 列。
- 派生字段（loop.material/temps/status/mechanisms/mechanismCodes、asset.loopId/loopIds、member.mechCodes、task.dmCodes）
  不作为第二事实源持久化，由加载器调用现有纯函数重算。
"""
from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Identity,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from .base import Base

THICKNESS_SOURCE_SQL = (
    "thickness_source IS NULL OR thickness_source IN ('日常巡检','大修','定检','年度测厚')"
)


# ---------------------------------------------------------------------------
# 1. Reference Dictionary
# ---------------------------------------------------------------------------


class DamageMechanismORM(Base):
    __tablename__ = "damage_mechanisms"

    code: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    # 完整标准参考字典条目（只读参考数据，非可变业务状态）
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


# ---------------------------------------------------------------------------
# 2. Corrosion Loops
# ---------------------------------------------------------------------------


class CorrosionLoopORM(Base):
    __tablename__ = "corrosion_loops"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    plant: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    process: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    process_desc: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    seq: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    effective_date: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    corrosion: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    description: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    ledger: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    origin: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    source: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    modified: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    # 仅在回路无任何成员材质时用作兜底（如手工新建的空回路）
    material_fallback: Mapped[str | None] = mapped_column(Text, nullable=True)
    # 未知/未来扩展键白名单 JSONB 叶子
    extra_metadata: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)


class LoopMechanismEntryORM(Base):
    __tablename__ = "loop_mechanism_entries"
    __table_args__ = (
        CheckConstraint("kind IN ('declared','excluded')", name="valid_kind"),
        UniqueConstraint("loop_id", "kind", "position", name="uq_loop_mechanism_entries_loop_kind_pos"),
        Index("ix_loop_mechanism_entries_loop_id", "loop_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=False), primary_key=True)
    loop_id: Mapped[str] = mapped_column(
        Text, ForeignKey("corrosion_loops.id", ondelete="CASCADE"), nullable=False
    )
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    mechanism_name: Mapped[str] = mapped_column(Text, nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)


class LoopMemberORM(Base):
    __tablename__ = "loop_members"
    __table_args__ = (
        UniqueConstraint("loop_id", "position", name="uq_loop_members_loop_pos"),
        Index("ix_loop_members_loop_id", "loop_id"),
        Index("ix_loop_members_asset_id", "asset_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=False), primary_key=True)
    loop_id: Mapped[str] = mapped_column(
        Text, ForeignKey("corrosion_loops.id", ondelete="CASCADE"), nullable=False
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    tag: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    name: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    asset_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    part_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    condition_unit_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    part_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    member_kind: Mapped[str | None] = mapped_column(Text, nullable=True)
    kind: Mapped[str | None] = mapped_column(Text, nullable=True)
    scope_side: Mapped[str | None] = mapped_column(Text, nullable=True)
    scope_label: Mapped[str | None] = mapped_column(Text, nullable=True)
    scope_status: Mapped[str | None] = mapped_column(Text, nullable=True)
    origin: Mapped[str | None] = mapped_column(Text, nullable=True)
    material: Mapped[str | None] = mapped_column(Text, nullable=True)
    temp: Mapped[str | None] = mapped_column(Text, nullable=True)
    mech: Mapped[str | None] = mapped_column(Text, nullable=True)
    risk_eval: Mapped[str | None] = mapped_column(Text, nullable=True)
    ledger_row: Mapped[int | None] = mapped_column(Integer, nullable=True)
    ledger_tag: Mapped[str | None] = mapped_column(Text, nullable=True)
    pfd: Mapped[str | None] = mapped_column(Text, nullable=True)
    iow: Mapped[str | None] = mapped_column(Text, nullable=True)
    risk_matrix: Mapped[str | None] = mapped_column(Text, nullable=True)
    case_fix: Mapped[str | None] = mapped_column(Text, nullable=True)
    case_issue: Mapped[str | None] = mapped_column(Text, nullable=True)
    case_time: Mapped[str | None] = mapped_column(Text, nullable=True)
    data_incomplete: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    # 展示用叶子列表
    daily_checks: Mapped[list[Any] | None] = mapped_column(JSONB, nullable=True)
    major_checks: Mapped[list[Any] | None] = mapped_column(JSONB, nullable=True)
    mech_excluded: Mapped[list[Any] | None] = mapped_column(JSONB, nullable=True)
    extra_metadata: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)


class LoopIowORM(Base):
    __tablename__ = "loop_iows"
    __table_args__ = (
        CheckConstraint("status IN ('正常','偏离','越界','未知')", name="valid_status"),
        UniqueConstraint("loop_id", "id", name="uq_loop_iows_loop_id_biz_id"),
        UniqueConstraint("loop_id", "position", name="uq_loop_iows_loop_pos"),
        Index("ix_loop_iows_loop_id", "loop_id"),
    )

    pk: Mapped[int] = mapped_column(BigInteger, Identity(always=False), primary_key=True)
    loop_id: Mapped[str] = mapped_column(
        Text, ForeignKey("corrosion_loops.id", ondelete="CASCADE"), nullable=False
    )
    id: Mapped[str] = mapped_column(Text, nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    variable: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    unit: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    tag: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    value: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    t_min: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    t_max: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    i_min: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    i_max: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="未知")
    cum_hours: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    exceed_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    source: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    extra_metadata: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)


class IowLinkedMechanismORM(Base):
    __tablename__ = "iow_linked_mechanisms"
    __table_args__ = (
        UniqueConstraint("iow_pk", "position", name="uq_iow_linked_mechanisms_iow_pos"),
        Index("ix_iow_linked_mechanisms_iow_pk", "iow_pk"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=False), primary_key=True)
    iow_pk: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("loop_iows.pk", ondelete="CASCADE"), nullable=False
    )
    mechanism_name: Mapped[str] = mapped_column(Text, nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)


# ---------------------------------------------------------------------------
# 3. Equipment, Condition Units, Reviews, Recognitions, CMLs
# ---------------------------------------------------------------------------


class EquipmentAssetORM(Base):
    __tablename__ = "equipment_assets"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    position: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    short: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    group_name: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    sap_type: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    material: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    start: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    sap: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    hierarchy: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    description: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    reason: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    critical: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    hemp: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    perform_rbi: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    spare: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    last_modified: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    design_p: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    design_t: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    work_p: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    work_t: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    ca: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    insulation: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    medium: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    risk_eval: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    is_pipe: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    design_life: Mapped[float | None] = mapped_column(Float, nullable=True)
    pwht_seed: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    dn: Mapped[str | None] = mapped_column(Text, nullable=True)
    from_to: Mapped[str | None] = mapped_column(Text, nullable=True)
    jurisdiction: Mapped[str | None] = mapped_column(Text, nullable=True)
    last_inspection: Mapped[str | None] = mapped_column(Text, nullable=True)
    manufacturer: Mapped[str | None] = mapped_column(Text, nullable=True)
    mfr: Mapped[str | None] = mapped_column(Text, nullable=True)
    next_inspection: Mapped[str | None] = mapped_column(Text, nullable=True)
    nominal_tk: Mapped[float | None] = mapped_column(Float, nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    part_no: Mapped[str | None] = mapped_column(Text, nullable=True)
    safety_grade: Mapped[str | None] = mapped_column(Text, nullable=True)
    section: Mapped[str | None] = mapped_column(Text, nullable=True)
    serial: Mapped[str | None] = mapped_column(Text, nullable=True)
    side_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    side_scheme: Mapped[str | None] = mapped_column(Text, nullable=True)
    supplier: Mapped[str | None] = mapped_column(Text, nullable=True)
    # 报告/侧别证据叶子 JSONB
    lining_candidate: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    part_recognition_report: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    side_evidence: Mapped[list[Any] | None] = mapped_column(JSONB, nullable=True)
    side_snapshots: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    extra_metadata: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)


class ConditionUnitORM(Base):
    __tablename__ = "condition_units"
    __table_args__ = (
        CheckConstraint(
            "unit_kind IN ('part','secondary_surface','asset')", name="valid_unit_kind"
        ),
        Index("ix_condition_units_asset_id", "asset_id"),
        Index("ix_condition_units_parent_unit_id", "parent_unit_id"),
    )

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    asset_id: Mapped[str] = mapped_column(
        Text, ForeignKey("equipment_assets.id", ondelete="CASCADE"), nullable=False
    )
    unit_kind: Mapped[str] = mapped_column(String(32), nullable=False)
    parent_unit_id: Mapped[str | None] = mapped_column(
        Text, ForeignKey("condition_units.id", ondelete="CASCADE"), nullable=True
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    part_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    side: Mapped[str | None] = mapped_column(Text, nullable=True)
    surface_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    surface_label: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_secondary_surface: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="false"
    )
    material: Mapped[str | None] = mapped_column(Text, nullable=True)
    nominal_tk: Mapped[float | None] = mapped_column(Float, nullable=True)
    nominal_tk_raw: Mapped[str | None] = mapped_column(Text, nullable=True)
    nominal_tk_by_side: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    ca: Mapped[float | None] = mapped_column(Float, nullable=True)
    cml_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    identification: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    scope_coverage_status: Mapped[str | None] = mapped_column(Text, nullable=True)
    scope_sides: Mapped[list[Any] | None] = mapped_column(JSONB, nullable=True)
    mechs: Mapped[list[Any] | None] = mapped_column(JSONB, nullable=True)
    # 导入源冲突快照叶子（candidateValues/projectedCandidateValues/fingerprintVersion/changedFields）
    source_conflict: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    extra_metadata: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)


class ConditionReviewORM(Base):
    __tablename__ = "condition_reviews"
    __table_args__ = (
        CheckConstraint("status IN ('待确定','已确认')", name="valid_status"),
    )

    unit_id: Mapped[str] = mapped_column(
        Text, ForeignKey("condition_units.id", ondelete="CASCADE"), primary_key=True
    )
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="待确定")
    revision: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    input_fingerprint: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    confirmed_by: Mapped[str | None] = mapped_column(Text, nullable=True)
    confirmed_at: Mapped[str | None] = mapped_column(Text, nullable=True)
    confirmed_source: Mapped[str | None] = mapped_column(Text, nullable=True)
    source_text: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    # 精确区分 8 项（管道/无部件资产）与 11 项（物理部件与第二接触面）键集合
    has_lining_fields: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="false"
    )
    material_value: Mapped[str | None] = mapped_column(Text, nullable=True)
    medium_value: Mapped[str | None] = mapped_column(Text, nullable=True)
    # 无损保存单值浮点（如 "239.23"）与进/出两端字符串（如 "420/355.28"）
    operating_temperature_c: Mapped[str | None] = mapped_column(Text, nullable=True)
    operating_pressure_mpa: Mapped[float | None] = mapped_column(Float, nullable=True)
    corrosion_allowance_mm: Mapped[float | None] = mapped_column(Float, nullable=True)
    design_life_years: Mapped[float | None] = mapped_column(Float, nullable=True)
    insulated: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    lining_present: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    lining_material: Mapped[str | None] = mapped_column(Text, nullable=True)
    lining_thickness_mm: Mapped[float | None] = mapped_column(Float, nullable=True)
    pwht: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    extra_values: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)


class MultiMediumReviewORM(Base):
    __tablename__ = "multi_medium_reviews"

    unit_id: Mapped[str] = mapped_column(
        Text, ForeignKey("condition_units.id", ondelete="CASCADE"), primary_key=True
    )
    exists: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    revision: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    confirmed_by: Mapped[str | None] = mapped_column(Text, nullable=True)
    confirmed_at: Mapped[str | None] = mapped_column(Text, nullable=True)
    confirmed_source: Mapped[str | None] = mapped_column(Text, nullable=True)


class UnitRecognitionORM(Base):
    __tablename__ = "unit_recognitions"

    unit_id: Mapped[str] = mapped_column(
        Text, ForeignKey("condition_units.id", ondelete="CASCADE"), primary_key=True
    )
    basis_revision: Mapped[int | None] = mapped_column(Integer, nullable=True)
    generated_at: Mapped[str | None] = mapped_column(Text, nullable=True)
    input_fingerprint: Mapped[str | None] = mapped_column(Text, nullable=True)
    surface_label: Mapped[str | None] = mapped_column(Text, nullable=True)
    wetted_material: Mapped[str | None] = mapped_column(Text, nullable=True)
    wetted_material_role: Mapped[str | None] = mapped_column(Text, nullable=True)
    # 独立于指纹的归档/失效状态标记
    archived: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    invalidated_at: Mapped[str | None] = mapped_column(Text, nullable=True)
    extra_metadata: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)


class RecognitionMechanismORM(Base):
    __tablename__ = "recognition_mechanisms"
    __table_args__ = (
        UniqueConstraint("unit_id", "position", name="uq_recognition_mechanisms_unit_pos"),
        Index("ix_recognition_mechanisms_unit_id", "unit_id"),
        Index("ix_recognition_mechanisms_code", "code"),
        Index("ix_recognition_mechanisms_name", "name"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=False), primary_key=True)
    unit_id: Mapped[str] = mapped_column(
        Text, ForeignKey("condition_units.id", ondelete="CASCADE"), nullable=False
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    code: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    name: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    source: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str | None] = mapped_column(Text, nullable=True)
    origin: Mapped[str | None] = mapped_column(Text, nullable=True)
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    decided_by: Mapped[str | None] = mapped_column(Text, nullable=True)
    decided_at: Mapped[str | None] = mapped_column(Text, nullable=True)
    engine_status: Mapped[str | None] = mapped_column(Text, nullable=True)
    evidence_level: Mapped[str | None] = mapped_column(Text, nullable=True)
    morphology: Mapped[str | None] = mapped_column(Text, nullable=True)
    recommended_ndt: Mapped[str | None] = mapped_column(Text, nullable=True)
    confirmation_gate: Mapped[str | None] = mapped_column(Text, nullable=True)
    confirmation_status: Mapped[str | None] = mapped_column(Text, nullable=True)
    # 识别证据/因子叶子 JSONB
    factor_matrix: Mapped[list[Any] | None] = mapped_column(JSONB, nullable=True)
    matched_triggers: Mapped[list[Any] | None] = mapped_column(JSONB, nullable=True)
    missing_checks: Mapped[list[Any] | None] = mapped_column(JSONB, nullable=True)
    contradictions: Mapped[list[Any] | None] = mapped_column(JSONB, nullable=True)
    sides: Mapped[list[Any] | None] = mapped_column(JSONB, nullable=True)
    temperature_assessment: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    extra_metadata: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)


class CmlPointORM(Base):
    __tablename__ = "cml_points"
    __table_args__ = (
        Index("ix_cml_points_asset_id", "asset_id"),
        Index("ix_cml_points_condition_unit_id", "condition_unit_id"),
    )

    name: Mapped[str] = mapped_column(Text, primary_key=True)
    asset_id: Mapped[str | None] = mapped_column(
        Text, ForeignKey("equipment_assets.id", ondelete="SET NULL"), nullable=True
    )
    condition_unit_id: Mapped[str | None] = mapped_column(
        Text, ForeignKey("condition_units.id", ondelete="SET NULL"), nullable=True
    )
    part_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    type: Mapped[str | None] = mapped_column(Text, nullable=True)
    desc: Mapped[str | None] = mapped_column(Text, nullable=True)
    drain: Mapped[str | None] = mapped_column(Text, nullable=True)
    char_tk: Mapped[float | None] = mapped_column(Float, nullable=True)
    renewal: Mapped[float | None] = mapped_column(Float, nullable=True)
    renewal_estimated: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    method: Mapped[str | None] = mapped_column(Text, nullable=True)
    measured_jit: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str | None] = mapped_column(Text, nullable=True)
    position: Mapped[str | None] = mapped_column(Text, nullable=True)
    drawing: Mapped[str | None] = mapped_column(Text, nullable=True)
    max_cr: Mapped[float | None] = mapped_column(Float, nullable=True)
    last_value: Mapped[float | None] = mapped_column(Float, nullable=True)
    last_date: Mapped[str | None] = mapped_column(Text, nullable=True)
    eva_row: Mapped[int | None] = mapped_column(Integer, nullable=True)
    eva_col: Mapped[int | None] = mapped_column(Integer, nullable=True)
    extra_metadata: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)


# ---------------------------------------------------------------------------
# 4. eCH Records, Inspection Tasks & Child Records
# ---------------------------------------------------------------------------


class EchRecordORM(Base):
    __tablename__ = "ech_records"
    __table_args__ = (
        CheckConstraint(THICKNESS_SOURCE_SQL, name="valid_thickness_source"),
        Index("ix_ech_records_equipment_id", "equipment_id"),
    )

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    equipment_id: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    condition_date: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    event: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    description: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    template: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    scope: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    scope_desc: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    narrative: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    approved_by: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    approved_at: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    thickness_source: Mapped[str | None] = mapped_column(String(32), nullable=True)
    # 检验证据表单正文叶子（rows/sections/cares/annotations 及扩展键）
    document: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)


class InspectionTaskORM(Base):
    __tablename__ = "inspection_tasks"
    __table_args__ = (
        CheckConstraint("task_type IN ('测厚任务','数据核实任务')", name="valid_task_type"),
        CheckConstraint(
            "status IN ('待确认','在期','超期','已闭环','已驳回')", name="valid_status"
        ),
        UniqueConstraint("loop_id", "position", name="uq_inspection_tasks_loop_pos"),
        Index("ix_inspection_tasks_loop_id", "loop_id"),
        Index("ix_inspection_tasks_status", "status"),
        Index("ix_inspection_tasks_due_date", "due_date"),
        Index("ix_inspection_tasks_ech_id", "ech_id"),
    )

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    loop_id: Mapped[str] = mapped_column(
        Text, ForeignKey("corrosion_loops.id", ondelete="CASCADE"), nullable=False
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    task_type: Mapped[str] = mapped_column(String(32), nullable=False, server_default="测厚任务")
    dm: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    description: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    method: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    interval: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    due_date: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    done_date: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    ech_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="待确认")
    trigger_type: Mapped[str] = mapped_column(Text, nullable=False, server_default="人工创建")
    # 兼容快照叶子
    target_fields: Mapped[list[Any] | None] = mapped_column(JSONB, nullable=True)
    asset_ids: Mapped[list[Any] | None] = mapped_column(JSONB, nullable=True)
    component_tags: Mapped[list[Any] | None] = mapped_column(JSONB, nullable=True)
    extra_metadata: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)


class TaskConditionUnitORM(Base):
    __tablename__ = "task_condition_units"
    __table_args__ = (
        UniqueConstraint("task_id", "position", name="uq_task_condition_units_task_pos"),
        UniqueConstraint("task_id", "unit_id", name="uq_task_condition_units_task_unit"),
        Index("ix_task_condition_units_task_id", "task_id"),
        Index("ix_task_condition_units_unit_id", "unit_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=False), primary_key=True)
    task_id: Mapped[str] = mapped_column(
        Text, ForeignKey("inspection_tasks.id", ondelete="CASCADE"), nullable=False
    )
    unit_id: Mapped[str] = mapped_column(
        Text, ForeignKey("condition_units.id", ondelete="CASCADE"), nullable=False
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False)


class TaskReturnORM(Base):
    __tablename__ = "task_returns"
    __table_args__ = (
        CheckConstraint(THICKNESS_SOURCE_SQL, name="valid_thickness_source"),
        UniqueConstraint("task_id", "return_id", name="uq_task_returns_task_return_id"),
        UniqueConstraint("task_id", "position", name="uq_task_returns_task_pos"),
        Index("ix_task_returns_task_id", "task_id"),
        Index("ix_task_returns_ech_id", "ech_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=False), primary_key=True)
    task_id: Mapped[str] = mapped_column(
        Text, ForeignKey("inspection_tasks.id", ondelete="CASCADE"), nullable=False
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    return_id: Mapped[str] = mapped_column(Text, nullable=False)
    done_date: Mapped[str | None] = mapped_column(Text, nullable=True)
    measured_thickness: Mapped[float | None] = mapped_column(Float, nullable=True)
    thickness_source: Mapped[str | None] = mapped_column(String(32), nullable=True)
    ech_id: Mapped[str | None] = mapped_column(
        Text, ForeignKey("ech_records.id", ondelete="SET NULL"), nullable=True
    )
    cml_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    conclusion: Mapped[str | None] = mapped_column(Text, nullable=True)
    inspector: Mapped[str | None] = mapped_column(Text, nullable=True)
    previous_thickness: Mapped[float | None] = mapped_column(Float, nullable=True)
    previous_date: Mapped[str | None] = mapped_column(Text, nullable=True)
    delta_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    current_rate: Mapped[float | None] = mapped_column(Float, nullable=True)
    recorded_at: Mapped[str | None] = mapped_column(Text, nullable=True)
    extra_metadata: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)


class TaskDueDateHistoryORM(Base):
    __tablename__ = "task_due_date_history"
    __table_args__ = (
        UniqueConstraint("task_id", "position", name="uq_task_due_date_history_task_pos"),
        Index("ix_task_due_date_history_task_id", "task_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=False), primary_key=True)
    task_id: Mapped[str] = mapped_column(
        Text, ForeignKey("inspection_tasks.id", ondelete="CASCADE"), nullable=False
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    from_date: Mapped[str | None] = mapped_column(Text, nullable=True)
    to_date: Mapped[str | None] = mapped_column(Text, nullable=True)
    source: Mapped[str | None] = mapped_column(Text, nullable=True)
    changed_by: Mapped[str | None] = mapped_column(Text, nullable=True)
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    advanced_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    iow_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    iow_status: Mapped[str | None] = mapped_column(Text, nullable=True)
    changed_at: Mapped[str | None] = mapped_column(Text, nullable=True)
    extra_metadata: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)


class TaskTriggerEvidenceORM(Base):
    __tablename__ = "task_trigger_evidence"
    __table_args__ = (
        UniqueConstraint("task_id", "position", name="uq_task_trigger_evidence_task_pos"),
        Index("ix_task_trigger_evidence_task_id", "task_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=False), primary_key=True)
    task_id: Mapped[str] = mapped_column(
        Text, ForeignKey("inspection_tasks.id", ondelete="CASCADE"), nullable=False
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    evidence_type: Mapped[str | None] = mapped_column(Text, nullable=True)
    summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    detected_at: Mapped[str | None] = mapped_column(Text, nullable=True)
    snapshot: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    extra_metadata: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)


class TaskVerificationResultORM(Base):
    __tablename__ = "task_verification_results"

    task_id: Mapped[str] = mapped_column(
        Text, ForeignKey("inspection_tasks.id", ondelete="CASCADE"), primary_key=True
    )
    # 无损保存单值浮点或进/出两端字符串
    verified_temperature_c: Mapped[str | None] = mapped_column(Text, nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    done_date: Mapped[str | None] = mapped_column(Text, nullable=True)
    verified_by: Mapped[str | None] = mapped_column(Text, nullable=True)
    verified_at: Mapped[str | None] = mapped_column(Text, nullable=True)
    source_task_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    auto_recognition_attempted: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    auto_recognition_ok: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    auto_recognition_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    raw_extra: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
