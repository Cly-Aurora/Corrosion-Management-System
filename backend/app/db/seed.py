"""纯种子数据加载（无数据库副作用）。"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from ..legacy_member_fields import strip_retired_loop_member_fields

DATA_DIR = Path(__file__).resolve().parents[2] / "data"
SEED_FILE = DATA_DIR / "seed_c005.json"


def load_seed_state(seed_file: Path = SEED_FILE) -> dict[str, Any]:
    """从 seed_c005.json 构造工作区状态字典；不连接、不写入数据库。"""
    if not seed_file.exists():
        return {"loops": {}, "equipment": [], "cmls": [], "echs": []}
    with seed_file.open("r", encoding="utf-8") as f:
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
    return state
