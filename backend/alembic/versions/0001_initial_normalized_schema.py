"""Initial normalized ORM schema (renames legacy JSONB payload tables if present).

Revision ID: 0001_initial_normalized_schema
Revises:
Create Date: 2026-12-24
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0001_initial_normalized_schema"
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_LEGACY_TABLES = (
    "corrosion_loops",
    "equipment_assets",
    "cml_points",
    "ech_records",
    "damage_mechanisms",
)

_THICKNESS_SOURCE_SQL = (
    "thickness_source IS NULL OR thickness_source IN ('日常巡检','大修','定检','年度测厚')"
)


def _rename_legacy_tables_if_present() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    existing = set(insp.get_table_names())
    # Only treat tables as legacy JSONB tables when the core legacy shape (`payload` column) is present.
    is_legacy = False
    for name in ("corrosion_loops", "equipment_assets", "cml_points", "ech_records"):
        if name in existing:
            cols = {c["name"] for c in insp.get_columns(name)}
            if "payload" in cols:
                is_legacy = True
                break
    if not is_legacy:
        return
    for name in _LEGACY_TABLES:
        legacy_name = f"legacy_{name}"
        if name in existing and legacy_name not in existing:
            op.rename_table(name, legacy_name)


def _restore_legacy_tables_if_present() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    existing = set(insp.get_table_names())
    for name in _LEGACY_TABLES:
        legacy_name = f"legacy_{name}"
        if legacy_name in existing and name not in existing:
            op.rename_table(legacy_name, name)


def upgrade() -> None:
    _rename_legacy_tables_if_present()

    # 1. Reference Dictionary
    op.create_table(
        "damage_mechanisms",
        sa.Column("code", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("category", sa.Text(), server_default="", nullable=False),
        sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("code", name="pk_damage_mechanisms"),
    )

    # 2. Corrosion Loops
    op.create_table(
        "corrosion_loops",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), server_default="", nullable=False),
        sa.Column("plant", sa.Text(), server_default="", nullable=False),
        sa.Column("process", sa.Text(), server_default="", nullable=False),
        sa.Column("process_desc", sa.Text(), server_default="", nullable=False),
        sa.Column("seq", sa.Text(), server_default="", nullable=False),
        sa.Column("effective_date", sa.Text(), server_default="", nullable=False),
        sa.Column("corrosion", sa.Text(), server_default="", nullable=False),
        sa.Column("description", sa.Text(), server_default="", nullable=False),
        sa.Column("ledger", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("origin", sa.Text(), server_default="", nullable=False),
        sa.Column("source", sa.Text(), server_default="", nullable=False),
        sa.Column("modified", sa.Text(), server_default="", nullable=False),
        sa.Column("material_fallback", sa.Text(), nullable=True),
        sa.Column("extra_metadata", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_corrosion_loops"),
    )

    op.create_table(
        "loop_mechanism_entries",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("loop_id", sa.Text(), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("mechanism_name", sa.Text(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.CheckConstraint("kind IN ('declared','excluded')", name="valid_kind"),
        sa.ForeignKeyConstraint(
            ["loop_id"],
            ["corrosion_loops.id"],
            name="fk_loop_mechanism_entries_loop_id_corrosion_loops",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_loop_mechanism_entries"),
        sa.UniqueConstraint("loop_id", "kind", "position", name="uq_loop_mechanism_entries_loop_kind_pos"),
    )
    op.create_index("ix_loop_mechanism_entries_loop_id", "loop_mechanism_entries", ["loop_id"], unique=False)

    op.create_table(
        "loop_members",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("loop_id", sa.Text(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("tag", sa.Text(), server_default="", nullable=False),
        sa.Column("name", sa.Text(), server_default="", nullable=False),
        sa.Column("asset_id", sa.Text(), nullable=True),
        sa.Column("part_id", sa.Text(), nullable=True),
        sa.Column("condition_unit_id", sa.Text(), nullable=True),
        sa.Column("part_name", sa.Text(), nullable=True),
        sa.Column("member_kind", sa.Text(), nullable=True),
        sa.Column("kind", sa.Text(), nullable=True),
        sa.Column("scope_side", sa.Text(), nullable=True),
        sa.Column("scope_label", sa.Text(), nullable=True),
        sa.Column("scope_status", sa.Text(), nullable=True),
        sa.Column("origin", sa.Text(), nullable=True),
        sa.Column("material", sa.Text(), nullable=True),
        sa.Column("temp", sa.Text(), nullable=True),
        sa.Column("mech", sa.Text(), nullable=True),
        sa.Column("risk_eval", sa.Text(), nullable=True),
        sa.Column("ledger_row", sa.Integer(), nullable=True),
        sa.Column("ledger_tag", sa.Text(), nullable=True),
        sa.Column("pfd", sa.Text(), nullable=True),
        sa.Column("iow", sa.Text(), nullable=True),
        sa.Column("risk_matrix", sa.Text(), nullable=True),
        sa.Column("case_fix", sa.Text(), nullable=True),
        sa.Column("case_issue", sa.Text(), nullable=True),
        sa.Column("case_time", sa.Text(), nullable=True),
        sa.Column("data_incomplete", sa.Boolean(), nullable=True),
        sa.Column("daily_checks", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("major_checks", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("mech_excluded", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("extra_metadata", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.ForeignKeyConstraint(
            ["loop_id"],
            ["corrosion_loops.id"],
            name="fk_loop_members_loop_id_corrosion_loops",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_loop_members"),
        sa.UniqueConstraint("loop_id", "position", name="uq_loop_members_loop_pos"),
    )
    op.create_index("ix_loop_members_loop_id", "loop_members", ["loop_id"], unique=False)
    op.create_index("ix_loop_members_asset_id", "loop_members", ["asset_id"], unique=False)

    op.create_table(
        "loop_iows",
        sa.Column("pk", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("loop_id", sa.Text(), nullable=False),
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("variable", sa.Text(), server_default="", nullable=False),
        sa.Column("unit", sa.Text(), server_default="", nullable=False),
        sa.Column("tag", sa.Text(), server_default="", nullable=False),
        sa.Column("value", sa.Text(), server_default="", nullable=False),
        sa.Column("t_min", sa.Text(), server_default="", nullable=False),
        sa.Column("t_max", sa.Text(), server_default="", nullable=False),
        sa.Column("i_min", sa.Text(), server_default="", nullable=False),
        sa.Column("i_max", sa.Text(), server_default="", nullable=False),
        sa.Column("status", sa.String(length=16), server_default="未知", nullable=False),
        sa.Column("cum_hours", sa.Text(), server_default="", nullable=False),
        sa.Column("exceed_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("source", sa.Text(), server_default="", nullable=False),
        sa.Column("extra_metadata", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.CheckConstraint("status IN ('正常','偏离','越界','未知')", name="valid_status"),
        sa.ForeignKeyConstraint(
            ["loop_id"],
            ["corrosion_loops.id"],
            name="fk_loop_iows_loop_id_corrosion_loops",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("pk", name="pk_loop_iows"),
        sa.UniqueConstraint("loop_id", "id", name="uq_loop_iows_loop_id_biz_id"),
        sa.UniqueConstraint("loop_id", "position", name="uq_loop_iows_loop_pos"),
    )
    op.create_index("ix_loop_iows_loop_id", "loop_iows", ["loop_id"], unique=False)

    op.create_table(
        "iow_linked_mechanisms",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("iow_pk", sa.BigInteger(), nullable=False),
        sa.Column("mechanism_name", sa.Text(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["iow_pk"],
            ["loop_iows.pk"],
            name="fk_iow_linked_mechanisms_iow_pk_loop_iows",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_iow_linked_mechanisms"),
        sa.UniqueConstraint("iow_pk", "position", name="uq_iow_linked_mechanisms_iow_pos"),
    )
    op.create_index("ix_iow_linked_mechanisms_iow_pk", "iow_linked_mechanisms", ["iow_pk"], unique=False)

    # 3. Equipment, Condition Units, Reviews, Recognitions, CMLs
    op.create_table(
        "equipment_assets",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("position", sa.Integer(), server_default="0", nullable=False),
        sa.Column("short", sa.Text(), server_default="", nullable=False),
        sa.Column("group_name", sa.Text(), server_default="", nullable=False),
        sa.Column("sap_type", sa.Text(), server_default="", nullable=False),
        sa.Column("material", sa.Text(), server_default="", nullable=False),
        sa.Column("start", sa.Text(), server_default="", nullable=False),
        sa.Column("active", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("status", sa.Text(), server_default="", nullable=False),
        sa.Column("sap", sa.Text(), server_default="", nullable=False),
        sa.Column("hierarchy", sa.Text(), server_default="", nullable=False),
        sa.Column("description", sa.Text(), server_default="", nullable=False),
        sa.Column("reason", sa.Text(), server_default="", nullable=False),
        sa.Column("critical", sa.Text(), server_default="", nullable=False),
        sa.Column("hemp", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("perform_rbi", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("spare", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("last_modified", sa.Text(), server_default="", nullable=False),
        sa.Column("design_p", sa.Text(), server_default="", nullable=False),
        sa.Column("design_t", sa.Text(), server_default="", nullable=False),
        sa.Column("work_p", sa.Text(), server_default="", nullable=False),
        sa.Column("work_t", sa.Text(), server_default="", nullable=False),
        sa.Column("ca", sa.Text(), server_default="", nullable=False),
        sa.Column("insulation", sa.Text(), server_default="", nullable=False),
        sa.Column("medium", sa.Text(), server_default="", nullable=False),
        sa.Column("risk_eval", sa.Text(), server_default="", nullable=False),
        sa.Column("is_pipe", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("design_life", sa.Float(), nullable=True),
        sa.Column("pwht_seed", sa.Boolean(), nullable=True),
        sa.Column("dn", sa.Text(), nullable=True),
        sa.Column("from_to", sa.Text(), nullable=True),
        sa.Column("jurisdiction", sa.Text(), nullable=True),
        sa.Column("last_inspection", sa.Text(), nullable=True),
        sa.Column("manufacturer", sa.Text(), nullable=True),
        sa.Column("mfr", sa.Text(), nullable=True),
        sa.Column("next_inspection", sa.Text(), nullable=True),
        sa.Column("nominal_tk", sa.Float(), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("part_no", sa.Text(), nullable=True),
        sa.Column("safety_grade", sa.Text(), nullable=True),
        sa.Column("section", sa.Text(), nullable=True),
        sa.Column("serial", sa.Text(), nullable=True),
        sa.Column("side_note", sa.Text(), nullable=True),
        sa.Column("side_scheme", sa.Text(), nullable=True),
        sa.Column("supplier", sa.Text(), nullable=True),
        sa.Column("lining_candidate", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("part_recognition_report", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("side_evidence", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("side_snapshots", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("extra_metadata", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_equipment_assets"),
    )

    op.create_table(
        "condition_units",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("asset_id", sa.Text(), nullable=False),
        sa.Column("unit_kind", sa.String(length=32), nullable=False),
        sa.Column("parent_unit_id", sa.Text(), nullable=True),
        sa.Column("position", sa.Integer(), server_default="0", nullable=False),
        sa.Column("part_name", sa.Text(), nullable=True),
        sa.Column("side", sa.Text(), nullable=True),
        sa.Column("surface_key", sa.Text(), nullable=True),
        sa.Column("surface_label", sa.Text(), nullable=True),
        sa.Column("is_secondary_surface", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("material", sa.Text(), nullable=True),
        sa.Column("nominal_tk", sa.Float(), nullable=True),
        sa.Column("nominal_tk_raw", sa.Text(), nullable=True),
        sa.Column("nominal_tk_by_side", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("ca", sa.Float(), nullable=True),
        sa.Column("cml_name", sa.Text(), nullable=True),
        sa.Column("identification", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("scope_coverage_status", sa.Text(), nullable=True),
        sa.Column("scope_sides", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("mechs", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("source_conflict", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("extra_metadata", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.CheckConstraint(
            "unit_kind IN ('part','secondary_surface','asset')",
            name="valid_unit_kind",
        ),
        sa.ForeignKeyConstraint(
            ["asset_id"],
            ["equipment_assets.id"],
            name="fk_condition_units_asset_id_equipment_assets",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["parent_unit_id"],
            ["condition_units.id"],
            name="fk_condition_units_parent_unit_id_condition_units",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_condition_units"),
    )
    op.create_index("ix_condition_units_asset_id", "condition_units", ["asset_id"], unique=False)
    op.create_index("ix_condition_units_parent_unit_id", "condition_units", ["parent_unit_id"], unique=False)

    op.create_table(
        "condition_reviews",
        sa.Column("unit_id", sa.Text(), nullable=False),
        sa.Column("status", sa.String(length=16), server_default="待确定", nullable=False),
        sa.Column("revision", sa.Integer(), server_default="0", nullable=False),
        sa.Column("input_fingerprint", sa.Text(), server_default="", nullable=False),
        sa.Column("confirmed_by", sa.Text(), nullable=True),
        sa.Column("confirmed_at", sa.Text(), nullable=True),
        sa.Column("confirmed_source", sa.Text(), nullable=True),
        sa.Column("source_text", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("has_lining_fields", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("material_value", sa.Text(), nullable=True),
        sa.Column("medium_value", sa.Text(), nullable=True),
        sa.Column("operating_temperature_c", sa.Text(), nullable=True),
        sa.Column("operating_pressure_mpa", sa.Float(), nullable=True),
        sa.Column("corrosion_allowance_mm", sa.Float(), nullable=True),
        sa.Column("design_life_years", sa.Float(), nullable=True),
        sa.Column("insulated", sa.Boolean(), nullable=True),
        sa.Column("lining_present", sa.Boolean(), nullable=True),
        sa.Column("lining_material", sa.Text(), nullable=True),
        sa.Column("lining_thickness_mm", sa.Float(), nullable=True),
        sa.Column("pwht", sa.Boolean(), nullable=True),
        sa.Column("extra_values", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.CheckConstraint("status IN ('待确定','已确认')", name="valid_status"),
        sa.ForeignKeyConstraint(
            ["unit_id"],
            ["condition_units.id"],
            name="fk_condition_reviews_unit_id_condition_units",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("unit_id", name="pk_condition_reviews"),
    )

    op.create_table(
        "multi_medium_reviews",
        sa.Column("unit_id", sa.Text(), nullable=False),
        sa.Column("exists", sa.Boolean(), nullable=True),
        sa.Column("revision", sa.Integer(), server_default="0", nullable=False),
        sa.Column("confirmed_by", sa.Text(), nullable=True),
        sa.Column("confirmed_at", sa.Text(), nullable=True),
        sa.Column("confirmed_source", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(
            ["unit_id"],
            ["condition_units.id"],
            name="fk_multi_medium_reviews_unit_id_condition_units",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("unit_id", name="pk_multi_medium_reviews"),
    )

    op.create_table(
        "unit_recognitions",
        sa.Column("unit_id", sa.Text(), nullable=False),
        sa.Column("basis_revision", sa.Integer(), nullable=True),
        sa.Column("generated_at", sa.Text(), nullable=True),
        sa.Column("input_fingerprint", sa.Text(), nullable=True),
        sa.Column("surface_label", sa.Text(), nullable=True),
        sa.Column("wetted_material", sa.Text(), nullable=True),
        sa.Column("wetted_material_role", sa.Text(), nullable=True),
        sa.Column("archived", sa.Boolean(), nullable=True),
        sa.Column("invalidated_at", sa.Text(), nullable=True),
        sa.Column("extra_metadata", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.ForeignKeyConstraint(
            ["unit_id"],
            ["condition_units.id"],
            name="fk_unit_recognitions_unit_id_condition_units",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("unit_id", name="pk_unit_recognitions"),
    )

    op.create_table(
        "recognition_mechanisms",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("unit_id", sa.Text(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("code", sa.Text(), server_default="", nullable=False),
        sa.Column("name", sa.Text(), server_default="", nullable=False),
        sa.Column("source", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), nullable=True),
        sa.Column("origin", sa.Text(), nullable=True),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("decided_by", sa.Text(), nullable=True),
        sa.Column("decided_at", sa.Text(), nullable=True),
        sa.Column("engine_status", sa.Text(), nullable=True),
        sa.Column("evidence_level", sa.Text(), nullable=True),
        sa.Column("morphology", sa.Text(), nullable=True),
        sa.Column("recommended_ndt", sa.Text(), nullable=True),
        sa.Column("confirmation_gate", sa.Text(), nullable=True),
        sa.Column("confirmation_status", sa.Text(), nullable=True),
        sa.Column("factor_matrix", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("matched_triggers", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("missing_checks", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("contradictions", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("sides", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("temperature_assessment", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("extra_metadata", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.ForeignKeyConstraint(
            ["unit_id"],
            ["condition_units.id"],
            name="fk_recognition_mechanisms_unit_id_condition_units",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_recognition_mechanisms"),
        sa.UniqueConstraint("unit_id", "position", name="uq_recognition_mechanisms_unit_pos"),
    )
    op.create_index("ix_recognition_mechanisms_unit_id", "recognition_mechanisms", ["unit_id"], unique=False)
    op.create_index("ix_recognition_mechanisms_code", "recognition_mechanisms", ["code"], unique=False)
    op.create_index("ix_recognition_mechanisms_name", "recognition_mechanisms", ["name"], unique=False)

    op.create_table(
        "cml_points",
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("asset_id", sa.Text(), nullable=True),
        sa.Column("condition_unit_id", sa.Text(), nullable=True),
        sa.Column("part_name", sa.Text(), nullable=True),
        sa.Column("type", sa.Text(), nullable=True),
        sa.Column("desc", sa.Text(), nullable=True),
        sa.Column("drain", sa.Text(), nullable=True),
        sa.Column("char_tk", sa.Float(), nullable=True),
        sa.Column("renewal", sa.Float(), nullable=True),
        sa.Column("renewal_estimated", sa.Boolean(), nullable=True),
        sa.Column("method", sa.Text(), nullable=True),
        sa.Column("measured_jit", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), nullable=True),
        sa.Column("position", sa.Text(), nullable=True),
        sa.Column("drawing", sa.Text(), nullable=True),
        sa.Column("max_cr", sa.Float(), nullable=True),
        sa.Column("last_value", sa.Float(), nullable=True),
        sa.Column("last_date", sa.Text(), nullable=True),
        sa.Column("eva_row", sa.Integer(), nullable=True),
        sa.Column("eva_col", sa.Integer(), nullable=True),
        sa.Column("extra_metadata", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.ForeignKeyConstraint(
            ["asset_id"],
            ["equipment_assets.id"],
            name="fk_cml_points_asset_id_equipment_assets",
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["condition_unit_id"],
            ["condition_units.id"],
            name="fk_cml_points_condition_unit_id_condition_units",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("name", name="pk_cml_points"),
    )
    op.create_index("ix_cml_points_asset_id", "cml_points", ["asset_id"], unique=False)
    op.create_index("ix_cml_points_condition_unit_id", "cml_points", ["condition_unit_id"], unique=False)

    # 4. eCH Records, Inspection Tasks & Child Records
    op.create_table(
        "ech_records",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("equipment_id", sa.Text(), server_default="", nullable=False),
        sa.Column("condition_date", sa.Text(), server_default="", nullable=False),
        sa.Column("event", sa.Text(), server_default="", nullable=False),
        sa.Column("description", sa.Text(), server_default="", nullable=False),
        sa.Column("status", sa.Text(), server_default="", nullable=False),
        sa.Column("template", sa.Text(), server_default="", nullable=False),
        sa.Column("scope", sa.Text(), server_default="", nullable=False),
        sa.Column("scope_desc", sa.Text(), server_default="", nullable=False),
        sa.Column("narrative", sa.Text(), server_default="", nullable=False),
        sa.Column("approved_by", sa.Text(), server_default="", nullable=False),
        sa.Column("approved_at", sa.Text(), server_default="", nullable=False),
        sa.Column("thickness_source", sa.String(length=32), nullable=True),
        sa.Column("document", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.CheckConstraint(_THICKNESS_SOURCE_SQL, name="valid_thickness_source"),
        sa.PrimaryKeyConstraint("id", name="pk_ech_records"),
    )
    op.create_index("ix_ech_records_equipment_id", "ech_records", ["equipment_id"], unique=False)

    op.create_table(
        "inspection_tasks",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("loop_id", sa.Text(), nullable=False),
        sa.Column("position", sa.Integer(), server_default="0", nullable=False),
        sa.Column("task_type", sa.String(length=32), server_default="测厚任务", nullable=False),
        sa.Column("dm", sa.Text(), server_default="", nullable=False),
        sa.Column("description", sa.Text(), server_default="", nullable=False),
        sa.Column("method", sa.Text(), server_default="", nullable=False),
        sa.Column("interval", sa.Text(), server_default="", nullable=False),
        sa.Column("due_date", sa.Text(), server_default="", nullable=False),
        sa.Column("done_date", sa.Text(), server_default="", nullable=False),
        sa.Column("ech_id", sa.Text(), nullable=True),
        sa.Column("status", sa.String(length=16), server_default="待确认", nullable=False),
        sa.Column("trigger_type", sa.Text(), server_default="人工创建", nullable=False),
        sa.Column("target_fields", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("asset_ids", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("component_tags", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("extra_metadata", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.CheckConstraint(
            "task_type IN ('测厚任务','数据核实任务')", name="valid_task_type"
        ),
        sa.CheckConstraint(
            "status IN ('待确认','在期','超期','已闭环','已驳回')",
            name="valid_status",
        ),
        sa.ForeignKeyConstraint(
            ["loop_id"],
            ["corrosion_loops.id"],
            name="fk_inspection_tasks_loop_id_corrosion_loops",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_inspection_tasks"),
        sa.UniqueConstraint("loop_id", "position", name="uq_inspection_tasks_loop_pos"),
    )
    op.create_index("ix_inspection_tasks_loop_id", "inspection_tasks", ["loop_id"], unique=False)
    op.create_index("ix_inspection_tasks_status", "inspection_tasks", ["status"], unique=False)
    op.create_index("ix_inspection_tasks_due_date", "inspection_tasks", ["due_date"], unique=False)
    op.create_index("ix_inspection_tasks_ech_id", "inspection_tasks", ["ech_id"], unique=False)

    op.create_table(
        "task_condition_units",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("task_id", sa.Text(), nullable=False),
        sa.Column("unit_id", sa.Text(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["inspection_tasks.id"],
            name="fk_task_condition_units_task_id_inspection_tasks",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["unit_id"],
            ["condition_units.id"],
            name="fk_task_condition_units_unit_id_condition_units",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_task_condition_units"),
        sa.UniqueConstraint("task_id", "position", name="uq_task_condition_units_task_pos"),
        sa.UniqueConstraint("task_id", "unit_id", name="uq_task_condition_units_task_unit"),
    )
    op.create_index("ix_task_condition_units_task_id", "task_condition_units", ["task_id"], unique=False)
    op.create_index("ix_task_condition_units_unit_id", "task_condition_units", ["unit_id"], unique=False)

    op.create_table(
        "task_returns",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("task_id", sa.Text(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("return_id", sa.Text(), nullable=False),
        sa.Column("done_date", sa.Text(), nullable=True),
        sa.Column("measured_thickness", sa.Float(), nullable=True),
        sa.Column("thickness_source", sa.String(length=32), nullable=True),
        sa.Column("ech_id", sa.Text(), nullable=True),
        sa.Column("cml_name", sa.Text(), nullable=True),
        sa.Column("conclusion", sa.Text(), nullable=True),
        sa.Column("inspector", sa.Text(), nullable=True),
        sa.Column("previous_thickness", sa.Float(), nullable=True),
        sa.Column("previous_date", sa.Text(), nullable=True),
        sa.Column("delta_days", sa.Integer(), nullable=True),
        sa.Column("current_rate", sa.Float(), nullable=True),
        sa.Column("recorded_at", sa.Text(), nullable=True),
        sa.Column("extra_metadata", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.CheckConstraint(_THICKNESS_SOURCE_SQL, name="valid_thickness_source"),
        sa.ForeignKeyConstraint(
            ["ech_id"],
            ["ech_records.id"],
            name="fk_task_returns_ech_id_ech_records",
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["inspection_tasks.id"],
            name="fk_task_returns_task_id_inspection_tasks",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_task_returns"),
        sa.UniqueConstraint("task_id", "position", name="uq_task_returns_task_pos"),
        sa.UniqueConstraint("task_id", "return_id", name="uq_task_returns_task_return_id"),
    )
    op.create_index("ix_task_returns_task_id", "task_returns", ["task_id"], unique=False)
    op.create_index("ix_task_returns_ech_id", "task_returns", ["ech_id"], unique=False)

    op.create_table(
        "task_due_date_history",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("task_id", sa.Text(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("from_date", sa.Text(), nullable=True),
        sa.Column("to_date", sa.Text(), nullable=True),
        sa.Column("source", sa.Text(), nullable=True),
        sa.Column("changed_by", sa.Text(), nullable=True),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("advanced_days", sa.Integer(), nullable=True),
        sa.Column("iow_id", sa.Text(), nullable=True),
        sa.Column("iow_status", sa.Text(), nullable=True),
        sa.Column("changed_at", sa.Text(), nullable=True),
        sa.Column("extra_metadata", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["inspection_tasks.id"],
            name="fk_task_due_date_history_task_id_inspection_tasks",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_task_due_date_history"),
        sa.UniqueConstraint("task_id", "position", name="uq_task_due_date_history_task_pos"),
    )
    op.create_index("ix_task_due_date_history_task_id", "task_due_date_history", ["task_id"], unique=False)

    op.create_table(
        "task_trigger_evidence",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("task_id", sa.Text(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("evidence_type", sa.Text(), nullable=True),
        sa.Column("summary", sa.Text(), nullable=True),
        sa.Column("detected_at", sa.Text(), nullable=True),
        sa.Column("snapshot", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("extra_metadata", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["inspection_tasks.id"],
            name="fk_task_trigger_evidence_task_id_inspection_tasks",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_task_trigger_evidence"),
        sa.UniqueConstraint("task_id", "position", name="uq_task_trigger_evidence_task_pos"),
    )
    op.create_index("ix_task_trigger_evidence_task_id", "task_trigger_evidence", ["task_id"], unique=False)

    op.create_table(
        "task_verification_results",
        sa.Column("task_id", sa.Text(), nullable=False),
        sa.Column("verified_temperature_c", sa.Text(), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("done_date", sa.Text(), nullable=True),
        sa.Column("verified_by", sa.Text(), nullable=True),
        sa.Column("verified_at", sa.Text(), nullable=True),
        sa.Column("source_task_id", sa.Text(), nullable=True),
        sa.Column("auto_recognition_attempted", sa.Boolean(), nullable=True),
        sa.Column("auto_recognition_ok", sa.Boolean(), nullable=True),
        sa.Column("auto_recognition_reason", sa.Text(), nullable=True),
        sa.Column("raw_extra", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["inspection_tasks.id"],
            name="fk_task_verification_results_task_id_inspection_tasks",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("task_id", name="pk_task_verification_results"),
    )


def downgrade() -> None:
    for table_name in (
        "task_verification_results",
        "task_trigger_evidence",
        "task_due_date_history",
        "task_returns",
        "task_condition_units",
        "inspection_tasks",
        "ech_records",
        "cml_points",
        "recognition_mechanisms",
        "unit_recognitions",
        "multi_medium_reviews",
        "condition_reviews",
        "condition_units",
        "equipment_assets",
        "iow_linked_mechanisms",
        "loop_iows",
        "loop_members",
        "loop_mechanism_entries",
        "corrosion_loops",
        "damage_mechanisms",
    ):
        op.drop_table(table_name)
    _restore_legacy_tables_if_present()
