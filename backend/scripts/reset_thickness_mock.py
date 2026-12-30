"""CLI wrapper：``python scripts/reset_thickness_mock.py [--dry-run|--apply] [--backup-dir DIR]``。

默认 dry-run；不注册 API 路由，不直接写表（apply 仅经 app.thickness_mock.run_reset_cli 的真实 UoW）。
"""
from __future__ import annotations

import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.thickness_mock import main  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(main())
