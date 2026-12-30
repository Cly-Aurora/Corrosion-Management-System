"""E0901 筒体测厚四来源 Mock 重建 / 旧无来源数据清理维护工具。

- 默认 dry-run：只读 UoW 加载 state，在深拷贝上计算报告；不写备份、不 commit。
- ``--apply``：真实 ``WorkspaceUnitOfWork(session, write=True)`` 在事务咨询锁内加载 state，
  先写唯一备份文件并计算 SHA-256，再应用同一纯函数并单次 commit；任何异常 rollback、close、不提交。
- 不注册任何 API 路由；不改 schema/Alembic/seed，不访问 live（连接由 DATABASE_URL 决定）。
- 仅：删除无 ``thicknessSource`` 回传与 mockBatch 批次回传及其 eCH；按用户授权改写
  ``TASK-C005-02.triggerEvidence[*].snapshot.ech == ECH-0001286`` 恰好 1 处并写审计；
  只向 ``TASK-C005-01`` / ``CML-E0901-筒体`` 生成 14 条 mock 回传与 14 条新 eCH；
  恢复 ``CML-E0901-筒体`` 台账基线；不改封头 CML、不新建任务/CML。
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import os
import re
import sys
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Iterator

from .condition_scope import resolve_cml_unit, task_condition_unit_resolution
from .db.session import get_session_factory
from .db.workspace_uow import WorkspaceUnitOfWork
from .loop_metadata import recompute_loop_metadata
from .store import _thickness_ech_record, now_iso
from .thickness_sources import (
    THICKNESS_SOURCES,
    recompute_source_history,
    return_numeric_suffix,
    return_sort_key,
)

MOCK_BATCH = "e0901-thickness-trend-v1"
TARGET_LOOP_ID = "C005"
TARGET_TASK_ID = "TASK-C005-01"
EVIDENCE_TASK_ID = "TASK-C005-02"
TARGET_CML_NAME = "CML-E0901-筒体"
HEAD_CML_NAME = "CML-E0901-封头"
TARGET_UNIT_ID = "E0901-筒体"
TARGET_EQUIPMENT_ID = "E0901"
AUTHORIZED_ECH_ID = "ECH-0001286"
AUTHORIZED_CLEANUP_REASON = "用户授权清理无来源旧测试测厚回传及其 eCH"
MOCK_INSPECTOR = "卢克·古罗塔"
TARGET_LEDGER_BASELINE = {
    "lastValue": 50.0,
    "lastDate": "2022-01-12",
    "maxCr": 0.1,
    "status": "待实测",
}
MOCK_RECORDED_TIME_BASE = "T09:00:00+08:00"

# 设计 §2.4.2：2025-11-18(5) + 2026-05-14(5) + 2026-11-20(4) = 14 条；全部 CML-E0901-筒体。
E0901_THICKNESS_MOCK_ROWS: tuple[dict[str, Any], ...] = (
    {"doneDate": "2025-11-18", "thicknessSource": "日常巡检", "measuredThickness": 46.8, "cmlName": TARGET_CML_NAME},
    {"doneDate": "2025-11-18", "thicknessSource": "日常巡检", "measuredThickness": 46.3, "cmlName": TARGET_CML_NAME},
    {"doneDate": "2025-11-18", "thicknessSource": "大修", "measuredThickness": 46.6, "cmlName": TARGET_CML_NAME},
    {"doneDate": "2025-11-18", "thicknessSource": "定检", "measuredThickness": 46.5, "cmlName": TARGET_CML_NAME},
    {"doneDate": "2025-11-18", "thicknessSource": "年度测厚", "measuredThickness": 46.7, "cmlName": TARGET_CML_NAME},
    {"doneDate": "2026-05-14", "thicknessSource": "日常巡检", "measuredThickness": 45.9, "cmlName": TARGET_CML_NAME},
    {"doneDate": "2026-05-14", "thicknessSource": "大修", "measuredThickness": 45.6, "cmlName": TARGET_CML_NAME},
    {"doneDate": "2026-05-14", "thicknessSource": "大修", "measuredThickness": 45.2, "cmlName": TARGET_CML_NAME},
    {"doneDate": "2026-05-14", "thicknessSource": "定检", "measuredThickness": 45.4, "cmlName": TARGET_CML_NAME},
    {"doneDate": "2026-05-14", "thicknessSource": "年度测厚", "measuredThickness": 45.7, "cmlName": TARGET_CML_NAME},
    {"doneDate": "2026-11-20", "thicknessSource": "日常巡检", "measuredThickness": 45.0, "cmlName": TARGET_CML_NAME},
    {"doneDate": "2026-11-20", "thicknessSource": "大修", "measuredThickness": 44.9, "cmlName": TARGET_CML_NAME},
    {"doneDate": "2026-11-20", "thicknessSource": "定检", "measuredThickness": 44.7, "cmlName": TARGET_CML_NAME},
    {"doneDate": "2026-11-20", "thicknessSource": "年度测厚", "measuredThickness": 44.8, "cmlName": TARGET_CML_NAME},
)


# ------------------------------------------------------------------ 小工具
def _iter_loops(state: Any) -> list[dict[str, Any]]:
    loops = state.get("loops") if isinstance(state, dict) else None
    if isinstance(loops, dict):
        values = list(loops.values())
    elif isinstance(loops, list):
        values = list(loops)
    else:
        values = []
    return [loop for loop in values if isinstance(loop, dict)]


def _iter_tasks(state: Any) -> Iterator[tuple[dict[str, Any], dict[str, Any]]]:
    for loop in _iter_loops(state):
        tasks = loop.get("tasks")
        if not isinstance(tasks, list):
            continue
        for task in tasks:
            if isinstance(task, dict):
                yield loop, task


def _get_by_path(obj: Any, path: tuple[Any, ...]) -> Any:
    current = obj
    for segment in path:
        current = current[segment]
    return current


def _format_path(path: tuple[Any, ...]) -> str:
    return ".".join(str(part) for part in path)


def _scan_reference_hits(
    node: Any,
    candidate_ids: set[str],
    path: tuple[Any, ...] = (),
) -> list[tuple[tuple[Any, ...], str]]:
    """递归扫描值等于候选 eCH id 的字符串，返回 (路径, 值)。

    唯一排除：已知审计字段 ``echCleanup.removedEchId``（不把上次清理审计当保留引用）。
    候选 eCH 记录自身已在外层从 state 移除后再扫描，故其自身 id 不计。
    """
    hits: list[tuple[tuple[Any, ...], str]] = []
    if isinstance(node, dict):
        for key, value in node.items():
            child_path = path + (key,)
            if key == "removedEchId" and path and path[-1] == "echCleanup":
                continue
            if isinstance(value, str):
                if value in candidate_ids:
                    hits.append((child_path, value))
            elif isinstance(value, (dict, list)):
                hits.extend(_scan_reference_hits(value, candidate_ids, child_path))
    elif isinstance(node, list):
        for index, value in enumerate(node):
            child_path = path + (index,)
            if isinstance(value, str):
                if value in candidate_ids:
                    hits.append((child_path, value))
            elif isinstance(value, (dict, list)):
                hits.extend(_scan_reference_hits(value, candidate_ids, child_path))
    return hits


def _authorized_evidence_index(state: dict[str, Any], path: tuple[Any, ...], value: str) -> int | None:
    """仅 ``TASK-C005-02.triggerEvidence[*].snapshot.ech == ECH-0001286`` 是授权改写路径。"""
    if value != AUTHORIZED_ECH_ID or len(path) < 8:
        return None
    if path[-4] != "triggerEvidence" or path[-2:] != ("snapshot", "ech"):
        return None
    evidence_index = path[-3]
    if not isinstance(evidence_index, int):
        return None
    try:
        task_obj = _get_by_path(state, path[:-4])
        loop_obj = _get_by_path(state, path[:-6])
        snapshot = _get_by_path(state, path[:-1])
    except (KeyError, IndexError, TypeError):
        return None
    if not isinstance(task_obj, dict) or task_obj.get("id") != EVIDENCE_TASK_ID:
        return None
    if not isinstance(loop_obj, dict) or loop_obj.get("id") != TARGET_LOOP_ID:
        return None
    if not isinstance(snapshot, dict):
        return None
    return evidence_index


# ------------------------------------------------------------------ 纯函数
def _apply_reset_in_place(state: dict[str, Any], *, now: str) -> dict[str, Any]:
    if not isinstance(state, dict):
        raise ValueError("state 必须是字典")
    # ---- 1) 目标/绑定校验（未通过前不改任何字段） ----
    target_loop: dict[str, Any] | None = None
    loops = state.get("loops")
    if isinstance(loops, dict):
        candidate_loop = loops.get(TARGET_LOOP_ID)
        target_loop = candidate_loop if isinstance(candidate_loop, dict) else None
    elif isinstance(loops, list):
        target_loop = next(
            (loop for loop in loops if isinstance(loop, dict) and loop.get("id") == TARGET_LOOP_ID),
            None,
        )
    if target_loop is None:
        raise ValueError(f"未找到回路 {TARGET_LOOP_ID}，终止重置（不写入）")
    loop_tasks = target_loop.get("tasks")
    if not isinstance(loop_tasks, list):
        raise ValueError(f"回路 {TARGET_LOOP_ID} 缺少 tasks 列表，终止重置（不写入）")
    target_task = next(
        (t for t in loop_tasks if isinstance(t, dict) and t.get("id") == TARGET_TASK_ID),
        None,
    )
    if target_task is None:
        raise ValueError(f"未找到 {TARGET_TASK_ID}，终止重置（不写入）")
    if target_task.get("taskType") == "数据核实任务":
        raise ValueError(f"{TARGET_TASK_ID} 不是测厚任务，终止重置（不写入）")
    if not isinstance(target_task.get("returns"), list):
        raise ValueError(f"{TARGET_TASK_ID}.returns 缺失或不是列表，终止重置（不写入）")

    cmls = state.get("cmls")
    echs = state.get("echs")
    if not isinstance(cmls, list) or not isinstance(echs, list):
        raise ValueError("state.cmls / state.echs 缺失或不是列表，终止重置（不写入）")
    cml_matches = [c for c in cmls if isinstance(c, dict) and c.get("name") == TARGET_CML_NAME]
    if len(cml_matches) != 1:
        raise ValueError(f"缺少或重复 {TARGET_CML_NAME}，终止重置（不写入）")
    target_cml = cml_matches[0]
    if resolve_cml_unit(state, target_cml) != TARGET_UNIT_ID:
        raise ValueError(f"{TARGET_CML_NAME} 未归属 {TARGET_UNIT_ID}，终止重置（不写入）")
    resolution = task_condition_unit_resolution(state, target_task)
    if not resolution.get("ok") or TARGET_UNIT_ID not in (resolution.get("unitIds") or []):
        raise ValueError(f"{TARGET_TASK_ID} 未绑定 {TARGET_UNIT_ID}，终止重置（不写入）")

    # ---- 2) 执行前编号基线 ----
    max_ech_before = 1285
    for record in echs:
        if isinstance(record, dict):
            matched = re.search(r"(\d+)$", str(record.get("id", "")))
            if matched:
                max_ech_before = max(max_ech_before, int(matched.group(1)))
    max_return_suffix_by_task: dict[str, int] = {}
    for _loop, task in _iter_tasks(state):
        task_id = str(task.get("id") or "")
        suffix_max = max_return_suffix_by_task.get(task_id, 0)
        returns = task.get("returns")
        if isinstance(returns, list):
            for item in returns:
                if isinstance(item, dict):
                    suffix = return_numeric_suffix(item.get("returnId"))
                    if suffix is not None:
                        suffix_max = max(suffix_max, suffix)
        max_return_suffix_by_task[task_id] = suffix_max

    # ---- 3) 移除无来源/旧 mock 回传，收集其 ech 候选 ----
    removed_unsourced: list[dict[str, Any]] = []
    removed_mock: list[dict[str, Any]] = []
    candidate_ids: set[str] = set()
    for _loop, task in _iter_tasks(state):
        returns = task.get("returns")
        if not isinstance(returns, list):
            continue
        kept: list[Any] = []
        changed = False
        for item in returns:
            is_mock = isinstance(item, dict) and item.get("mockBatch") == MOCK_BATCH
            is_unsourced = isinstance(item, dict) and not str(item.get("thicknessSource") or "").strip()
            if is_mock or is_unsourced:
                changed = True
                ech = item.get("ech")
                ech_text = ech if isinstance(ech, str) and ech else None
                if ech_text:
                    candidate_ids.add(ech_text)
                entry = {
                    "taskId": task.get("id"),
                    "returnId": item.get("returnId"),
                    "doneDate": item.get("doneDate"),
                    "thicknessSource": item.get("thicknessSource"),
                    "ech": ech_text,
                }
                if is_mock:
                    removed_mock.append(entry)
                else:
                    removed_unsourced.append(entry)
            else:
                kept.append(item)
        if changed:
            returns[:] = kept

    candidate_ech_records = [
        record for record in echs
        if isinstance(record, dict) and record.get("id") in candidate_ids
    ]
    removed_ech_ids = [str(record["id"]) for record in candidate_ech_records]
    delete_ids = set(removed_ech_ids)
    echs[:] = [
        record for record in echs
        if not (isinstance(record, dict) and record.get("id") in delete_ids)
    ]

    # ---- 4) 全状态递归引用扫描 + 唯一授权改写 ----
    hits = _scan_reference_hits(state, delete_ids) if delete_ids else []
    authorized: list[tuple[tuple[Any, ...], str, int]] = []
    unauthorized: list[tuple[Any, ...]] = []
    for path, value in hits:
        evidence_index = _authorized_evidence_index(state, path, value)
        if evidence_index is None:
            unauthorized.append(path)
        else:
            authorized.append((path, value, evidence_index))
    if unauthorized:
        sample = "、".join(_format_path(path) for path in unauthorized[:5])
        raise ValueError(
            f"发现未授权的 eCH 保留引用（共 {len(unauthorized)} 处：{sample}），终止重置（不写入）"
        )
    if AUTHORIZED_ECH_ID in delete_ids and len(authorized) != 1:
        raise ValueError(
            f"授权证据改写路径必须恰好匹配 1 处，实际 {len(authorized)} 处，终止重置（不写入）"
        )
    evidence_rewrites: list[dict[str, Any]] = []
    for path, _value, evidence_index in authorized:
        snapshot = _get_by_path(state, path[:-1])
        snapshot.pop("ech", None)
        snapshot["echCleanup"] = {
            "removedEchId": AUTHORIZED_ECH_ID,
            "reason": AUTHORIZED_CLEANUP_REASON,
            "at": now,
        }
        evidence_rewrites.append({
            "taskId": EVIDENCE_TASK_ID,
            "triggerEvidenceIndex": evidence_index,
            "removedEchId": AUTHORIZED_ECH_ID,
            "removedKey": "ech",
            "cleanupKey": "echCleanup",
            "path": f"{EVIDENCE_TASK_ID}.triggerEvidence[{evidence_index}].snapshot.ech",
            "at": now,
        })

    # ---- 5) 生成 14 条 mock 回传 + 14 条新 eCH ----
    first_return_seq = max_return_suffix_by_task.get(TARGET_TASK_ID, 0) + 1
    date_ordinals: dict[str, int] = {}
    group_ordinals: dict[tuple[str, str], int] = {}
    new_returns: list[dict[str, Any]] = []
    new_ech_records: list[dict[str, Any]] = []
    added_return_summaries: list[dict[str, Any]] = []
    for offset, row in enumerate(E0901_THICKNESS_MOCK_ROWS):
        done_date = row["doneDate"]
        source = row["thicknessSource"]
        measured = row["measuredThickness"]
        ech_id = f"ECH-{max_ech_before + 1 + offset:07d}"
        date_ordinal = date_ordinals.get(done_date, 0)
        date_ordinals[done_date] = date_ordinal + 1
        group_key = (done_date, source)
        group_ordinal = group_ordinals.get(group_key, 0) + 1
        group_ordinals[group_key] = group_ordinal
        base_dt = datetime.fromisoformat(f"{done_date}{MOCK_RECORDED_TIME_BASE}")
        recorded_at = (base_dt + timedelta(seconds=date_ordinal)).isoformat(timespec="seconds")
        return_id = f"{TARGET_TASK_ID}-R{first_return_seq + offset:02d}"
        conclusion = f"【演示数据】E0901 筒体{source}测厚回传：{measured:g} mm（{done_date}）"
        mock_key = f"{MOCK_BATCH}:{done_date}:{source}:{group_ordinal}"
        new_returns.append({
            "returnId": return_id,
            "doneDate": done_date,
            "measuredThickness": measured,
            "ech": ech_id,
            "cmlName": TARGET_CML_NAME,
            "conclusion": conclusion,
            "inspector": MOCK_INSPECTOR,
            "previousThickness": None,
            "previousDate": None,
            "deltaDays": None,
            "currentRate": None,
            "recordedAt": recorded_at,
            "thicknessSource": source,
            "mockBatch": MOCK_BATCH,
            "mockKey": mock_key,
        })
        ech_record = _thickness_ech_record(
            ech_id=ech_id,
            task=target_task,
            primary_asset=TARGET_EQUIPMENT_ID,
            done_date=done_date,
            measured=float(measured),
            conclusion=conclusion,
            actor=MOCK_INSPECTOR,
            thickness_source=source,
        )
        ech_record["description"] = (
            f"【演示数据】{target_task.get('desc') or 'E0901 筒体测厚'}（{done_date} · {source}）"
        )
        new_ech_records.append(ech_record)
        added_return_summaries.append({
            "taskId": TARGET_TASK_ID,
            "returnId": return_id,
            "ech": ech_id,
            "doneDate": done_date,
            "thicknessSource": source,
            "measuredThickness": measured,
        })

    target_task["returns"].extend(new_returns)
    target_task["returns"].sort(key=return_sort_key)
    echs.extend(new_ech_records)
    # 现有 eCH 排序习惯：conditionDate 最新在前；同日期 id 升序（两次稳定排序）
    echs.sort(key=lambda record: str(record.get("id") or "") if isinstance(record, dict) else "")
    echs.sort(
        key=lambda record: str(record.get("conditionDate") or "") if isinstance(record, dict) else "",
        reverse=True,
    )

    # ---- 6) 同 CML+来源链重算；恢复筒体 CML 基线；重算回路元数据 ----
    for source in THICKNESS_SOURCES:
        recompute_source_history(state, TARGET_CML_NAME, source)
    target_cml.update(copy.deepcopy(TARGET_LEDGER_BASELINE))
    recompute_loop_metadata(target_loop)

    return {
        "mockBatch": MOCK_BATCH,
        "maxEchBefore": max_ech_before,
        "maxReturnSuffixByTask": max_return_suffix_by_task,
        "removedUnsourcedReturns": removed_unsourced,
        "removedMockReturns": removed_mock,
        "removedUnsourcedCount": len(removed_unsourced),
        "removedMockCount": len(removed_mock),
        "removedEchIds": removed_ech_ids,
        "removedEchCount": len(removed_ech_ids),
        "evidenceRewrites": evidence_rewrites,
        "evidenceRewriteCount": len(evidence_rewrites),
        "addedReturns": added_return_summaries,
        "addedReturnCount": len(added_return_summaries),
        "addedEchIds": [record["id"] for record in new_ech_records],
        "addedEchCount": len(new_ech_records),
        "cmlRestore": {"name": TARGET_CML_NAME, **copy.deepcopy(TARGET_LEDGER_BASELINE)},
        "cmlRestoreCount": 1,
    }


def apply_e0901_mock_reset(state: dict[str, Any], *, now: str) -> dict[str, Any]:
    """就地应用 E0901 筒体 mock 重置并返回可核账报告。

    先在深拷贝上执行完整校验/引用扫描/变更；任何 ValueError 都发生在写真实 state 之前，
    因此授权引用异常时原 state 完全不变。校验通过后再对原 state 执行同一确定性变更，
    保持嵌套对象引用仍然有效。
    """
    working = copy.deepcopy(state)
    report = _apply_reset_in_place(working, now=now)
    _apply_reset_in_place(state, now=now)
    return report


# ------------------------------------------------------------------ 备份 / CLI
def _backup_stamp(now: str | None) -> str:
    try:
        moment = datetime.fromisoformat(str(now))
    except (TypeError, ValueError):
        moment = datetime.now().astimezone()
    return moment.strftime("%Y%m%d-%H%M%S")


def _write_backup(backup_dir: str | os.PathLike[str], state: dict[str, Any], now: str | None) -> tuple[str, str]:
    """写唯一备份文件（不覆盖已有文件），返回 (路径, SHA-256)。失败抛异常，不应用变更。"""
    directory = Path(backup_dir)
    directory.mkdir(parents=True, exist_ok=True)
    stamp = _backup_stamp(now)
    payload = json.dumps(state, ensure_ascii=False, indent=2).encode("utf-8")
    digest = hashlib.sha256(payload).hexdigest()
    for attempt in range(0, 10000):
        name = (
            f"thickness-mock-reset-{stamp}.json"
            if attempt == 0
            else f"thickness-mock-reset-{stamp}-{attempt:02d}.json"
        )
        path = directory / name
        try:
            handle = open(path, "xb")
        except FileExistsError:
            continue
        try:
            with handle:
                handle.write(payload)
                handle.flush()
                os.fsync(handle.fileno())
        except Exception:
            try:
                path.unlink()
            except OSError:
                pass
            raise
        return str(path), digest
    raise RuntimeError("无法生成唯一备份文件名，终止 apply")


def run_reset_cli(
    apply: bool = False,
    backup_dir: str | os.PathLike[str] | None = None,
    now: str | None = None,
) -> dict[str, Any]:
    """CLI 可测入口：dry-run 只读零写；apply 真实 Session + WorkspaceUnitOfWork(write=True)。"""
    effective_now = now or now_iso()
    directory = Path(backup_dir) if backup_dir is not None else Path("backups")
    session = get_session_factory()()
    uow: WorkspaceUnitOfWork | None = None
    try:
        uow = WorkspaceUnitOfWork(session, write=apply)
        if not apply:
            snapshot = copy.deepcopy(uow.state)
            report = apply_e0901_mock_reset(snapshot, now=effective_now)
            report.update({
                "dryRun": True,
                "applied": False,
                "committed": False,
                "backupPath": None,
                "backupSha256": None,
            })
            return report

        backup_path, backup_sha = _write_backup(directory, uow.state, effective_now)
        report = apply_e0901_mock_reset(uow.state, now=effective_now)
        uow.commit()
        report.update({
            "dryRun": False,
            "applied": True,
            "committed": True,
            "backupPath": backup_path,
            "backupSha256": backup_sha,
        })
        return report
    except Exception:
        if apply:
            try:
                if uow is not None:
                    uow.rollback()
                else:
                    session.rollback()
            except Exception:
                try:
                    session.rollback()
                except Exception:
                    pass
        raise
    finally:
        try:
            session.close()
        except Exception:
            pass


_CREDENTIAL_URL_RE = re.compile(r"://[^/\s@]+@")
_CREDENTIAL_KEY_RE = re.compile(r"(?i)(password\s*[=:]\s*)(\S+)")


def _sanitize_error_message(exc: BaseException) -> str:
    message = str(exc) or exc.__class__.__name__
    message = _CREDENTIAL_URL_RE.sub("://***@", message)
    message = _CREDENTIAL_KEY_RE.sub(r"\1***", message)
    return f"{exc.__class__.__name__}: {message}"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="python -m app.thickness_mock",
        description="E0901 筒体测厚 mock 重置：默认 dry-run；--apply 才写库（先备份、单事务）。",
    )
    flags = parser.add_mutually_exclusive_group()
    flags.add_argument("--dry-run", action="store_true", help="只计算并打印报告（默认），不写库、不写备份")
    flags.add_argument("--apply", action="store_true", help="在事务锁内先备份，再应用并单次 commit")
    parser.add_argument("--backup-dir", default="backups", help="apply 前备份目录（默认：backups）")
    args = parser.parse_args(argv)
    try:
        report = run_reset_cli(apply=bool(args.apply), backup_dir=args.backup_dir)
    except Exception as exc:  # 不打印 traceback/凭据；清晰错误 + 非零退出
        print(f"E0901 测厚 mock 重置失败：{_sanitize_error_message(exc)}", file=sys.stderr)
        return 1
    print(json.dumps(report, ensure_ascii=False, indent=2, default=str))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
