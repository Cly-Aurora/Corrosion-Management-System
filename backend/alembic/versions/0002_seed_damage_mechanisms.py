"""Seed 29 GB/T 30579-2022 Ch. 5 damage mechanisms reference dictionary.

Revision ID: 0002_seed_damage_mechanisms
Revises: 0001_initial_normalized_schema
Create Date: 2026-12-24
"""
from __future__ import annotations

import json
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

from app.mechanism_catalog import MECHANISMS

revision: str = "0002_seed_damage_mechanisms"
down_revision: Union[str, Sequence[str], None] = "0001_initial_normalized_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    stmt = sa.text(
        """
        INSERT INTO damage_mechanisms (code, name, category, payload, updated_at)
        VALUES (:code, :name, :category, :payload, now())
        ON CONFLICT (code) DO UPDATE SET
            name = EXCLUDED.name,
            category = EXCLUDED.category,
            payload = EXCLUDED.payload,
            updated_at = now()
        """
    ).bindparams(sa.bindparam("payload", type_=postgresql.JSONB))
    for item in MECHANISMS:
        bind.execute(
            stmt,
            {
                "code": str(item["code"]),
                "name": str(item["name"]),
                "category": str(item.get("category", "")),
                "payload": item,
            },
        )


def downgrade() -> None:
    bind = op.get_bind()
    codes = [str(item["code"]) for item in MECHANISMS]
    if codes:
        bind.execute(
            sa.text("DELETE FROM damage_mechanisms WHERE code = ANY(:codes)"),
            {"codes": codes},
        )
    _ = json
