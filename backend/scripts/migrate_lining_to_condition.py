"""衬里独立部件迁移 CLI：默认只读 dry-run；--apply 先备份并校验；--restore 恢复业务 state。"""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import os
import sys
import tempfile
from datetime import datetime
from pathlib import Path
from typing import Any

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.lining_migration import LiningMigrationError, migrate_lining_to_condition  # noqa: E402

ROOT_DIR = Path(__file__).resolve().parents[2]
DEFAULT_BACKUP_DIR = ROOT_DIR / "backups"
BACKUP_FORMAT = "workspace-backup-v1"
BACKUP_KIND = "pre-lining-condition-migration"


def _load_readonly() -> dict[str, Any]:
    # 延迟导入：CLI 模块导入图不加载 store/可写仓储；dry-run 只调用这个纯 SELECT 入口。
    from app.repository import load_workspace_readonly

    return load_workspace_readonly()


def _validate_backup(payload: Any) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise ValueError("备份必须是 JSON 对象")
    if payload.get("format") != BACKUP_FORMAT:
        raise ValueError("备份 format 不是 workspace-backup-v1")
    if payload.get("kind") != BACKUP_KIND:
        raise ValueError("备份 kind 不是 pre-lining-condition-migration")
    state = payload.get("state")
    if not isinstance(state, dict):
        raise ValueError("备份缺少 state 对象")
    for key in ("loops", "equipment", "cmls", "echs"):
        if not isinstance(state.get(key), type({} if key == "loops" else [])):
            raise ValueError(f"备份 state.{key} 类型不合法")
    return payload


def _write_backup(original: dict[str, Any], report: dict[str, Any], backup_dir: Path) -> tuple[Path, str]:
    backup_dir.mkdir(parents=True, exist_ok=True)
    start = datetime.now().astimezone()
    stamp = start.strftime("%Y%m%d-%H%M%S-%f")
    target = backup_dir / f"pre-lining-condition-migration-{stamp}.json"
    while target.exists():
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
        target = backup_dir / f"pre-lining-condition-migration-{stamp}.json"
    wrapper = {
        "format": BACKUP_FORMAT,
        "kind": BACKUP_KIND,
        "capturedAt": start.isoformat(timespec="seconds"),
        "state": original,
        "report": report,
    }
    text = json.dumps(wrapper, ensure_ascii=False, indent=2)
    fd, tmp_name = tempfile.mkstemp(prefix=".pre-lining-", suffix=".tmp", dir=str(backup_dir))
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(text)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_name, target)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise
    raw = target.read_bytes()
    loaded = _validate_backup(json.loads(raw.decode("utf-8")))
    if loaded.get("state") != original:
        raise ValueError("备份回读 state 与迁移前原像不一致，拒绝写入数据库")
    if loaded.get("report") != report:
        raise ValueError("备份回读 report 与 dry-run 报告不一致，拒绝写入数据库")
    return target, hashlib.sha256(raw).hexdigest()


def _apply_backup(backup_dir: Path) -> dict[str, Any]:
    original = _load_readonly()
    migrated = copy.deepcopy(original)
    report = migrate_lining_to_condition(migrated)
    if not report.get("changed"):
        return {"mode": "apply", "changed": False, "backup": None, "report": report}
    backup_path, backup_sha256 = _write_backup(original, report, backup_dir)
    # 只有备份落盘且回读等于迁移前原像后才加载可写仓储。
    from app.repository import WorkspaceRepository, load_workspace_readonly

    repo = WorkspaceRepository()
    repo.save(migrated)
    persisted = load_workspace_readonly()
    if persisted != migrated:
        raise RuntimeError("迁移写库后只读回验不一致；请停止服务并用此备份执行 --restore")
    return {
        "mode": "apply",
        "changed": True,
        "backup": str(backup_path),
        "backupSha256": backup_sha256,
        "report": report,
    }


def _restore_backup(path: Path) -> dict[str, Any]:
    raw = path.read_bytes()
    backup = _validate_backup(json.loads(raw.decode("utf-8")))
    from app.repository import WorkspaceRepository, load_workspace_readonly

    repo = WorkspaceRepository()
    repo.save(copy.deepcopy(backup["state"]))
    restored = load_workspace_readonly()
    if restored != backup["state"]:
        raise RuntimeError("恢复后只读回验业务 state 不一致")
    return {
        "mode": "restore",
        "ok": True,
        "backup": str(path),
        "backupSha256": hashlib.sha256(raw).hexdigest(),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="衬里独立部件迁移（默认只读 dry-run）")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--apply", action="store_true", help="先备份并校验，再执行一次迁移")
    group.add_argument("--restore", type=Path, help="按统一备份包装的 state 恢复业务数据")
    parser.add_argument(
        "--backup-dir", type=Path, default=DEFAULT_BACKUP_DIR,
        help="备份目录（默认项目 backups/）",
    )
    args = parser.parse_args(argv)
    try:
        if args.restore is not None:
            result = _restore_backup(args.restore)
        elif args.apply:
            result = _apply_backup(args.backup_dir)
        else:
            original = _load_readonly()
            migrated = copy.deepcopy(original)
            report = migrate_lining_to_condition(migrated)
            result = {"mode": "dry-run", "changed": report["changed"], "report": report}
    except (LiningMigrationError, ValueError, OSError, RuntimeError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
