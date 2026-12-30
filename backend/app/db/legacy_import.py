"""旧 JSONB `legacy_*` 表 → 规范化 ORM 表的受控导入与核验工具。

用法（默认 --dry-run，零写入）：
    python -m app.db.legacy_import --dry-run
    python -m app.db.legacy_import --apply --report-out import-report.json
"""
from __future__ import annotations

import argparse
import copy
import json
import sys
from dataclasses import asdict, dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any

from sqlalchemy import delete, inspect, select, text
from sqlalchemy.orm import Session

from ..config import get_sqlalchemy_database_url
from ..legacy_member_fields import strip_retired_loop_member_fields
from ..loop_metadata import derive_loop_ids, recompute_loop_metadata
from ..recognition_adapter import effective_mechanism_names
from ..condition_review import is_recognition_valid
from .models import (
    CmlPointORM,
    ConditionUnitORM,
    CorrosionLoopORM,
    EchRecordORM,
    EquipmentAssetORM,
    InspectionTaskORM,
    LoopIowORM,
    LoopMemberORM,
    RecognitionMechanismORM,
    TaskDueDateHistoryORM,
    TaskReturnORM,
    TaskTriggerEvidenceORM,
    TaskVerificationResultORM,
    UnitRecognitionORM,
)
from .repository import OrmWorkspaceRepository
from .session import create_db_engine
from .workspace_mapper import (
    _CML_KNOWN_KEYS,
    _DDH_KNOWN_KEYS,
    _ECH_SCALAR_KEYS,
    _EQ_KNOWN_KEYS,
    _IOW_KNOWN_KEYS,
    _LOOP_KNOWN_KEYS,
    _MEMBER_KNOWN_KEYS,
    _PART_KNOWN_KEYS,
    _REC_KNOWN_KEYS,
    _REC_MECH_KNOWN_KEYS,
    _RETURN_KNOWN_KEYS,
    _SEC_KNOWN_KEYS,
    _TASK_KNOWN_KEYS,
    _TEV_KNOWN_KEYS,
    _VER_KNOWN_KEYS,
    _CR_VALUE_KNOWN_KEYS,
)

_ECH_KNOWN_ALL = _ECH_SCALAR_KEYS | frozenset({"rows", "sections", "cares", "annotations"})


@dataclass
class ImportReport:
    mode: str
    captured_at: str
    ok: bool = False
    source_counts: dict[str, int] = field(default_factory=dict)
    target_counts: dict[str, int] = field(default_factory=dict)
    unknown_fields: dict[str, list[str]] = field(default_factory=dict)
    diffs: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def _count_nested(state: dict[str, Any]) -> dict[str, int]:
    loops = state.get("loops") or {}
    eqs = state.get("equipment") or []
    parts = [p for e in eqs for p in (e.get("parts") or []) if isinstance(p, dict)]
    secs = [p["secondarySurface"] for p in parts if isinstance(p.get("secondarySurface"), dict)]
    tasks = [t for lp in loops.values() for t in (lp.get("tasks") or []) if isinstance(t, dict)]
    recs = []
    for e in eqs:
        if e.get("parts"):
            for p in e["parts"]:
                if isinstance(p.get("recognition"), dict):
                    recs.append(p["recognition"])
                sec = p.get("secondarySurface")
                if isinstance(sec, dict) and isinstance(sec.get("recognition"), dict):
                    recs.append(sec["recognition"])
        elif isinstance(e.get("recognition"), dict):
            recs.append(e["recognition"])
    return {
        "loops": len(loops),
        "equipment": len(eqs),
        "parts": len(parts),
        "secondary_surfaces": len(secs),
        "members": sum(len(lp.get("members") or []) for lp in loops.values()),
        "iows": sum(len(lp.get("iows") or []) for lp in loops.values()),
        "tasks": len(tasks),
        "returns": sum(len(t.get("returns") or []) for t in tasks),
        "due_date_history": sum(len(t.get("dueDateHistory") or []) for t in tasks),
        "trigger_evidence": sum(len(t.get("triggerEvidence") or []) for t in tasks),
        "verification_results": sum(1 for t in tasks if isinstance(t.get("verificationResult"), dict)),
        "recognitions": len(recs),
        "recognition_mechanisms": sum(len(r.get("mechanisms") or []) for r in recs),
        "cmls": len(state.get("cmls") or []),
        "echs": len(state.get("echs") or []),
    }


def _collect_unknown_fields(state: dict[str, Any]) -> dict[str, list[str]]:
    found: dict[str, set[str]] = {}

    def record(scope: str, obj: Any, known: frozenset[str]) -> None:
        if not isinstance(obj, dict):
            return
        extra = set(obj.keys()) - known
        if extra:
            found.setdefault(scope, set()).update(extra)

    for lp in (state.get("loops") or {}).values():
        record("loop", lp, _LOOP_KNOWN_KEYS)
        for m in lp.get("members") or []:
            record("member", m, _MEMBER_KNOWN_KEYS)
        for iow in lp.get("iows") or []:
            record("iow", iow, _IOW_KNOWN_KEYS)
        for t in lp.get("tasks") or []:
            record("task", t, _TASK_KNOWN_KEYS)
            for r in t.get("returns") or []:
                record("task_return", r, _RETURN_KNOWN_KEYS)
            for h in t.get("dueDateHistory") or []:
                record("due_date_history", h, _DDH_KNOWN_KEYS)
            for ev in t.get("triggerEvidence") or []:
                record("trigger_evidence", ev, _TEV_KNOWN_KEYS)
            if isinstance(t.get("verificationResult"), dict):
                record("verification_result", t["verificationResult"], _VER_KNOWN_KEYS)

    for e in state.get("equipment") or []:
        record("equipment", e, _EQ_KNOWN_KEYS)
        if e.get("parts"):
            for p in e["parts"]:
                record("part", p, _PART_KNOWN_KEYS)
                if isinstance(p.get("conditionReview"), dict):
                    record("condition_review_values", p["conditionReview"].get("values"), _CR_VALUE_KNOWN_KEYS)
                if isinstance(p.get("recognition"), dict):
                    record("recognition", p["recognition"], _REC_KNOWN_KEYS)
                    for rm in p["recognition"].get("mechanisms") or []:
                        record("recognition_mechanism", rm, _REC_MECH_KNOWN_KEYS)
                sec = p.get("secondarySurface")
                if isinstance(sec, dict):
                    record("secondary_surface", sec, _SEC_KNOWN_KEYS)
                    if isinstance(sec.get("conditionReview"), dict):
                        record("condition_review_values", sec["conditionReview"].get("values"), _CR_VALUE_KNOWN_KEYS)
                    if isinstance(sec.get("recognition"), dict):
                        record("recognition", sec["recognition"], _REC_KNOWN_KEYS)
                        for rm in sec["recognition"].get("mechanisms") or []:
                            record("recognition_mechanism", rm, _REC_MECH_KNOWN_KEYS)
        else:
            if isinstance(e.get("conditionReview"), dict):
                record("condition_review_values", e["conditionReview"].get("values"), _CR_VALUE_KNOWN_KEYS)
            if isinstance(e.get("recognition"), dict):
                record("recognition", e["recognition"], _REC_KNOWN_KEYS)
                for rm in e["recognition"].get("mechanisms") or []:
                    record("recognition_mechanism", rm, _REC_MECH_KNOWN_KEYS)

    for c in state.get("cmls") or []:
        record("cml", c, _CML_KNOWN_KEYS)
    for ech in state.get("echs") or []:
        record("ech", ech, _ECH_KNOWN_ALL)

    return {k: sorted(v) for k, v in sorted(found.items())}


def read_legacy_tables(session: Session) -> dict[str, Any]:
    """只读读取 legacy_* 四张 JSONB 业务表（绝不修改旧表）。"""
    bind = session.get_bind()
    tables = set(inspect(bind).get_table_names())
    required = ("legacy_corrosion_loops", "legacy_equipment_assets", "legacy_cml_points", "legacy_ech_records")
    missing = [t for t in required if t not in tables]
    if missing:
        raise RuntimeError(f"缺少旧归档表：{', '.join(missing)}")
    loop_rows = session.execute(text("SELECT id, payload FROM legacy_corrosion_loops ORDER BY id")).fetchall()
    eq_rows = session.execute(text("SELECT payload FROM legacy_equipment_assets ORDER BY id")).fetchall()
    cml_rows = session.execute(text("SELECT payload FROM legacy_cml_points ORDER BY name")).fetchall()
    ech_rows = session.execute(text("SELECT payload FROM legacy_ech_records ORDER BY id DESC")).fetchall()
    return {
        "loops": {str(r[0]): copy.deepcopy(r[1]) for r in loop_rows},
        "equipment": [copy.deepcopy(r[0]) for r in eq_rows],
        "cmls": [copy.deepcopy(r[0]) for r in cml_rows],
        "echs": [copy.deepcopy(r[0]) for r in ech_rows],
    }


def normalize_state_for_comparison(state: dict[str, Any]) -> dict[str, Any]:
    """规整派生字段与旧库默认差异，以便严格 deep_equal 校验迁移往返。"""
    norm = copy.deepcopy(state)
    strip_retired_loop_member_fields(norm)
    derive_loop_ids(norm)
    for lp in (norm.get("loops") or {}).values():
        recompute_loop_metadata(lp)
        for task in lp.get("tasks") or []:
            if not isinstance(task, dict):
                continue
            task.setdefault("taskType", "测厚任务")
            task.setdefault("ech", "")
            task.setdefault("doneDate", "")
            task.setdefault("returns", [])
            task.setdefault("dueDateHistory", [])
            task.setdefault("triggerEvidence", [])
    for eq in norm.get("equipment") or []:
        if eq.get("parts"):
            for p in eq["parts"]:
                if isinstance(p.get("recognition"), dict):
                    items = copy.deepcopy(p["recognition"].get("mechanisms") or [])
                    p["recognizedMechanisms"] = items
                    p["effectiveMechanisms"] = effective_mechanism_names(items) if is_recognition_valid(p) else []
                sec = p.get("secondarySurface")
                if isinstance(sec, dict) and isinstance(sec.get("recognition"), dict):
                    items = copy.deepcopy(sec["recognition"].get("mechanisms") or [])
                    sec["recognizedMechanisms"] = items
                    sec["effectiveMechanisms"] = effective_mechanism_names(items) if is_recognition_valid(sec) else []
        elif isinstance(eq.get("recognition"), dict):
            items = copy.deepcopy(eq["recognition"].get("mechanisms") or [])
            eq["recognizedMechanisms"] = items
            eq["effectiveMechanisms"] = effective_mechanism_names(items) if is_recognition_valid(eq) else []
    # Sort equipment by id and cmls by name for order-independent comparison if legacy rows were sorted by PK
    norm["equipment"] = sorted(norm.get("equipment") or [], key=lambda x: str(x.get("id") or ""))
    norm["cmls"] = sorted(norm.get("cmls") or [], key=lambda x: str(x.get("name") or ""))
    norm["echs"] = sorted(norm.get("echs") or [], key=lambda x: str(x.get("id") or ""), reverse=True)
    return norm


def _diff_values(expected: Any, actual: Any, path: str = "$", *, limit: int = 50) -> list[str]:
    diffs: list[str] = []

    def walk(a: Any, b: Any, p: str) -> None:
        if len(diffs) >= limit:
            return
        if isinstance(a, bool) or isinstance(b, bool):
            if a is not b:
                diffs.append(f"{p}: expected={a!r} actual={b!r}")
            return
        if isinstance(a, (int, float)) and isinstance(b, (int, float)):
            if float(a) != float(b):
                diffs.append(f"{p}: expected={a!r} actual={b!r}")
            return
        if type(a) is not type(b):
            diffs.append(f"{p}: type mismatch expected={type(a).__name__}({a!r}) actual={type(b).__name__}({b!r})")
            return
        if isinstance(a, dict):
            all_keys = sorted(set(a.keys()) | set(b.keys()))
            for k in all_keys:
                if k not in a:
                    diffs.append(f"{p}.{k}: unexpected extra key {b[k]!r}")
                elif k not in b:
                    diffs.append(f"{p}.{k}: missing key expected={a[k]!r}")
                else:
                    walk(a[k], b[k], f"{p}.{k}")
        elif isinstance(a, list):
            if len(a) != len(b):
                diffs.append(f"{p}: length mismatch expected={len(a)} actual={len(b)}")
                return
            for idx, (xa, xb) in enumerate(zip(a, b)):
                walk(xa, xb, f"{p}[{idx}]")
        else:
            if a != b:
                diffs.append(f"{p}: expected={a!r} actual={b!r}")

    walk(expected, actual, path)
    return diffs


def _target_has_business_data(session: Session) -> bool:
    for model in (CorrosionLoopORM, EquipmentAssetORM, CmlPointORM, EchRecordORM):
        if session.execute(select(model).limit(1)).first() is not None:
            return True
    return False


def _clear_business_tables(session: Session) -> None:
    for model in (
        TaskVerificationResultORM,
        TaskTriggerEvidenceORM,
        TaskDueDateHistoryORM,
        TaskReturnORM,
        InspectionTaskORM,
        LoopIowORM,
        LoopMemberORM,
        CorrosionLoopORM,
        EchRecordORM,
        CmlPointORM,
        RecognitionMechanismORM,
        UnitRecognitionORM,
        ConditionUnitORM,
        EquipmentAssetORM,
    ):
        session.execute(delete(model))
    session.flush()


def import_legacy_workspace(
    session: Session,
    *,
    dry_run: bool = False,
    replace: bool = False,
) -> ImportReport:
    """将 legacy_* JSONB 业务表导入规范化 ORM 表，单事务执行并严格 deep_equal 校验。"""
    report = ImportReport(
        mode="dry-run" if dry_run else "apply",
        captured_at=datetime.now().astimezone().isoformat(timespec="seconds"),
    )
    try:
        legacy_state = read_legacy_tables(session)
        report.source_counts = _count_nested(legacy_state)
        report.unknown_fields = _collect_unknown_fields(legacy_state)
        if report.unknown_fields:
            report.warnings.append(
                f"发现未识别字段，将无损写入 extra_metadata: {report.unknown_fields}"
            )

        if _target_has_business_data(session):
            if not replace:
                raise RuntimeError("目标业务表非空，默认拒绝导入；演练/测试请显式传 --replace")
            _clear_business_tables(session)

        repo = OrmWorkspaceRepository()
        repo.sync_state(session, legacy_state, None)
        session.flush()

        reloaded = repo.load_state(session)
        report.target_counts = _count_nested(reloaded)

        expected_norm = normalize_state_for_comparison(legacy_state)
        actual_norm = normalize_state_for_comparison(reloaded)
        report.diffs = _diff_values(expected_norm, actual_norm)
        if report.diffs:
            report.errors.append(f"往返核验发现 {len(report.diffs)} 处差异，已回滚")
            session.rollback()
            report.ok = False
            return report

        report.ok = True
        if dry_run:
            session.rollback()
        else:
            session.commit()
        return report
    except Exception as exc:
        session.rollback()
        report.ok = False
        report.errors.append(f"{exc.__class__.__name__}: {exc}")
        return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="旧 JSONB legacy_* 表 → 规范化 ORM 导入工具")
    mode_group = parser.add_mutually_exclusive_group()
    mode_group.add_argument("--dry-run", action="store_true", help="试导入并核验后回滚（默认）")
    mode_group.add_argument("--apply", action="store_true", help="正式写入事务（校验通过才提交）")
    parser.add_argument("--replace", action="store_true", help="仅测试/演练：先清空新业务表再导入")
    parser.add_argument("--dsn", default=None, help="覆盖 DATABASE_URL")
    parser.add_argument("--report-out", type=Path, default=None, help="将 JSON 报告写入文件")
    args = parser.parse_args(argv)

    dry_run = not args.apply
    engine = create_db_engine(get_sqlalchemy_database_url(args.dsn))
    try:
        with Session(engine, expire_on_commit=False) as session:
            report = import_legacy_workspace(session, dry_run=dry_run, replace=bool(args.replace))
    finally:
        engine.dispose()

    payload = json.dumps(report.to_dict(), ensure_ascii=False, indent=2)
    if args.report_out is not None:
        args.report_out.parent.mkdir(parents=True, exist_ok=True)
        args.report_out.write_text(payload, encoding="utf-8", newline="\n")
    print(payload)
    return 0 if report.ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
