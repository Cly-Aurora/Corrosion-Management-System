"""PostgreSQL 持久化仓储：使用独立数据库 ims_corrosion，与 static-equipment-pdm 完全隔离。"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import psycopg
from psycopg.types.json import Jsonb

from .config import settings
from .legacy_member_fields import strip_retired_loop_member_fields
from .mechanism_catalog import MECHANISMS

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
SEED_FILE = DATA_DIR / "seed_c005.json"


def load_workspace_readonly(dsn: str | None = None) -> dict[str, Any]:
    """只读入口：直接 SELECT 四表 payload；不建表、不实例化仓储、不清理或保存旧字段。"""
    with psycopg.connect(dsn or settings.database_url) as conn:
        loop_rows = conn.execute("SELECT id, payload FROM corrosion_loops ORDER BY id").fetchall()
        eq_rows = conn.execute("SELECT payload FROM equipment_assets ORDER BY id").fetchall()
        cml_rows = conn.execute("SELECT payload FROM cml_points ORDER BY name").fetchall()
        ech_rows = conn.execute("SELECT payload FROM ech_records ORDER BY id DESC").fetchall()
    return {
        "loops": {row[0]: row[1] for row in loop_rows},
        "equipment": [row[0] for row in eq_rows],
        "cmls": [row[0] for row in cml_rows],
        "echs": [row[0] for row in ech_rows],
    }


class WorkspaceRepository:
    """基于 PostgreSQL (ims_corrosion) 的工作区状态仓储。"""

    def __init__(
        self,
        dsn: str = settings.database_url,
        seed_file: Path = SEED_FILE,
    ) -> None:
        self.dsn = dsn
        self.seed_file = seed_file
        self._ensure_schema()

    def _connect(self) -> psycopg.Connection[Any]:
        return psycopg.connect(self.dsn)

    def _ensure_schema(self) -> None:
        ddl = """
        CREATE TABLE IF NOT EXISTS corrosion_loops (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            plant TEXT NOT NULL DEFAULT '',
            process TEXT NOT NULL DEFAULT '',
            seq TEXT NOT NULL DEFAULT '',
            material TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT '未覆盖',
            payload JSONB NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS equipment_assets (
            id TEXT PRIMARY KEY,
            loop_id TEXT NOT NULL DEFAULT '',
            short TEXT NOT NULL DEFAULT '',
            group_name TEXT NOT NULL DEFAULT '',
            is_pipe BOOLEAN NOT NULL DEFAULT false,
            material TEXT NOT NULL DEFAULT '',
            payload JSONB NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS cml_points (
            name TEXT PRIMARY KEY,
            last_value DOUBLE PRECISION,
            last_date TEXT NOT NULL DEFAULT '',
            max_cr DOUBLE PRECISION,
            payload JSONB NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS ech_records (
            id TEXT PRIMARY KEY,
            equipment TEXT NOT NULL DEFAULT '',
            condition_date TEXT NOT NULL DEFAULT '',
            payload JSONB NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS damage_mechanisms (
            code TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            category TEXT NOT NULL DEFAULT '',
            payload JSONB NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        """
        with self._connect() as conn:
            with conn.transaction():
                conn.execute(ddl)
                for item in MECHANISMS:
                    conn.execute(
                        """
                        INSERT INTO damage_mechanisms (code, name, category, payload, updated_at)
                        VALUES (%s, %s, %s, %s, now())
                        ON CONFLICT (code) DO UPDATE SET
                            name = EXCLUDED.name,
                            category = EXCLUDED.category,
                            payload = EXCLUDED.payload,
                            updated_at = now()
                        """,
                        (item["code"], item["name"], item.get("category", ""), Jsonb(item)),
                    )

    def load_mechanisms(self) -> list[dict[str, Any]]:
        """按条款号自然顺序读取 29 类腐蚀减薄标准字典。"""
        with self._connect() as conn:
            rows = conn.execute("SELECT payload FROM damage_mechanisms").fetchall()
        items = [row[0] for row in rows]
        return sorted(items, key=lambda x: int(str(x.get("code", "5.0")).split(".")[-1]))

    def load(self) -> dict[str, Any]:
        with self._connect() as conn:
            loop_rows = conn.execute("SELECT id, payload FROM corrosion_loops ORDER BY id").fetchall()
            eq_rows = conn.execute("SELECT payload FROM equipment_assets ORDER BY id").fetchall()
            cml_rows = conn.execute("SELECT payload FROM cml_points ORDER BY name").fetchall()
            ech_rows = conn.execute("SELECT payload FROM ech_records ORDER BY id DESC").fetchall()

        if loop_rows or eq_rows or cml_rows or ech_rows:
            state = {
                "loops": {row[0]: row[1] for row in loop_rows},
                "equipment": [row[0] for row in eq_rows],
                "cmls": [row[0] for row in cml_rows],
                "echs": [row[0] for row in ech_rows],
            }
            if strip_retired_loop_member_fields(state):
                self.save(state)
            return state
        return self.load_seed()

    def load_seed(self) -> dict[str, Any]:
        if not self.seed_file.exists():
            return {"loops": {}, "equipment": [], "cmls": [], "echs": []}
        with self.seed_file.open("r", encoding="utf-8") as f:
            raw = json.load(f)
        ledger = raw.get("loopLedger", {})
        loop_id = ledger.get("id", "C005")
        loop_meta = next((x for x in raw.get("loops", []) if x.get("id") == loop_id), {})
        loop_obj = {
            **ledger,
            "material": loop_meta.get("material", ledger.get("material", "")),
            "effective": loop_meta.get("effective", "2010-06-01"),
            "modified": loop_meta.get("modified", "2026-12-14 由台账导入"),
            "ledger": True,
            "mechanisms": ["Cl-点蚀", "CUI", "高温H2S/H2腐蚀"],
        }
        state = {
            "loops": {loop_id: loop_obj},
            "equipment": raw.get("equipment", []),
            "cmls": raw.get("cmls", []),
            "echs": raw.get("echs", []),
        }
        strip_retired_loop_member_fields(state)
        self.save(state)
        return state

    def save(self, state: dict[str, Any]) -> None:
        loops: dict[str, dict[str, Any]] = state.get("loops", {})
        equipment: list[dict[str, Any]] = state.get("equipment", [])
        cmls: list[dict[str, Any]] = state.get("cmls", [])
        echs: list[dict[str, Any]] = state.get("echs", [])

        with self._connect() as conn:
            with conn.transaction():
                # 1. corrosion_loops
                loop_ids = list(loops.keys())
                if loop_ids:
                    conn.execute("DELETE FROM corrosion_loops WHERE NOT (id = ANY(%s))", (loop_ids,))
                else:
                    conn.execute("DELETE FROM corrosion_loops")
                for lid, lp in loops.items():
                    conn.execute(
                        """
                        INSERT INTO corrosion_loops (id, name, plant, process, seq, material, status, payload, updated_at)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, now())
                        ON CONFLICT (id) DO UPDATE SET
                            name = EXCLUDED.name,
                            plant = EXCLUDED.plant,
                            process = EXCLUDED.process,
                            seq = EXCLUDED.seq,
                            material = EXCLUDED.material,
                            status = EXCLUDED.status,
                            payload = EXCLUDED.payload,
                            updated_at = now()
                        """,
                        (
                            lid,
                            lp.get("name", lid),
                            lp.get("plant", ""),
                            lp.get("process", ""),
                            lp.get("seq", ""),
                            lp.get("material", ""),
                            lp.get("status", "未覆盖"),
                            Jsonb(lp),
                        ),
                    )

                # 2. equipment_assets
                eq_ids = [e["id"] for e in equipment if e.get("id")]
                if eq_ids:
                    conn.execute("DELETE FROM equipment_assets WHERE NOT (id = ANY(%s))", (eq_ids,))
                else:
                    conn.execute("DELETE FROM equipment_assets")
                for eq in equipment:
                    eid = eq.get("id")
                    if not eid:
                        continue
                    conn.execute(
                        """
                        INSERT INTO equipment_assets (id, loop_id, short, group_name, is_pipe, material, payload, updated_at)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, now())
                        ON CONFLICT (id) DO UPDATE SET
                            loop_id = EXCLUDED.loop_id,
                            short = EXCLUDED.short,
                            group_name = EXCLUDED.group_name,
                            is_pipe = EXCLUDED.is_pipe,
                            material = EXCLUDED.material,
                            payload = EXCLUDED.payload,
                            updated_at = now()
                        """,
                        (
                            eid,
                            eq.get("loopId", "C005"),
                            eq.get("short", eid),
                            eq.get("group", ""),
                            bool(eq.get("isPipe", False)),
                            eq.get("material", ""),
                            Jsonb(eq),
                        ),
                    )

                # 3. cml_points
                cml_names = [c["name"] for c in cmls if c.get("name")]
                if cml_names:
                    conn.execute("DELETE FROM cml_points WHERE NOT (name = ANY(%s))", (cml_names,))
                else:
                    conn.execute("DELETE FROM cml_points")
                for c in cmls:
                    cname = c.get("name")
                    if not cname:
                        continue
                    conn.execute(
                        """
                        INSERT INTO cml_points (name, last_value, last_date, max_cr, payload, updated_at)
                        VALUES (%s, %s, %s, %s, %s, now())
                        ON CONFLICT (name) DO UPDATE SET
                            last_value = EXCLUDED.last_value,
                            last_date = EXCLUDED.last_date,
                            max_cr = EXCLUDED.max_cr,
                            payload = EXCLUDED.payload,
                            updated_at = now()
                        """,
                        (
                            cname,
                            c.get("lastValue"),
                            c.get("lastDate", ""),
                            c.get("maxCr"),
                            Jsonb(c),
                        ),
                    )

                # 4. ech_records
                ech_ids = [e["id"] for e in echs if e.get("id")]
                if ech_ids:
                    conn.execute("DELETE FROM ech_records WHERE NOT (id = ANY(%s))", (ech_ids,))
                else:
                    conn.execute("DELETE FROM ech_records")
                for e in echs:
                    ech_id = e.get("id")
                    if not ech_id:
                        continue
                    conn.execute(
                        """
                        INSERT INTO ech_records (id, equipment, condition_date, payload, updated_at)
                        VALUES (%s, %s, %s, %s, now())
                        ON CONFLICT (id) DO UPDATE SET
                            equipment = EXCLUDED.equipment,
                            condition_date = EXCLUDED.condition_date,
                            payload = EXCLUDED.payload,
                            updated_at = now()
                        """,
                        (
                            ech_id,
                            e.get("equipment", ""),
                            e.get("conditionDate", ""),
                            Jsonb(e),
                        ),
                    )
