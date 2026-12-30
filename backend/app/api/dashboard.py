"""驾驶舱统计 API：按腐蚀减薄机理的检验覆盖与任务状态口径（全量实时计算）。"""
from __future__ import annotations

from fastapi import APIRouter, Depends

from ..db.workspace_uow import WorkspaceUnitOfWork
from ..mechanism_catalog import same_mechanism
from ..store import build_loop_summary, extract_loop_mechanisms
from .deps import get_workspace_read

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


@router.get("/overview", summary="腐蚀减薄总览数据")
def overview(workspace: WorkspaceUnitOfWork = Depends(get_workspace_read)) -> dict:
    loops_dict = workspace.state.get("loops", {})
    loop_summaries = [build_loop_summary(lp) for lp in loops_dict.values()]
    all_tasks = [t for lp in loops_dict.values() for t in (lp.get("tasks") or [])]

    all_mechs: list[str] = []
    for lp in loops_dict.values():
        for m in extract_loop_mechanisms(lp):
            if not any(same_mechanism(m, existing) for existing in all_mechs):
                all_mechs.append(m)

    effective_tasks = [t for t in all_tasks if t.get("status") != "已驳回"]
    uncovered = sum(
        1 for m in all_mechs
        if not any(same_mechanism(t.get("dm", ""), m) for t in effective_tasks)
    )

    return {
        "kpi": {
            "inTime": sum(x["inTime"] for x in loop_summaries),
            "overdue": sum(x["overdue"] for x in loop_summaries),
            "pendingConfirm": sum(x["pendingConfirm"] for x in loop_summaries),
            "closed": sum(x["closed"] for x in loop_summaries),
            "uncovered": uncovered,
        },
        "totalTasks": len(all_tasks),
        "loops": loop_summaries,
    }
