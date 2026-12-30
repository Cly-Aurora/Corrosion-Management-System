"""工作区仓储与领域规则（多回路 + 设备/部件 + CML + IOW + 检验任务闭环）。"""
from __future__ import annotations

import re
import copy
import math
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation
from typing import Any

from .condition_review import ENGINEER, apply_verified_temperature, is_recognition_valid
from .condition_scope import (
    asset_unit_ids,
    all_condition_units,
    condition_unit_owner_id,
    find_unit,
    iow_target_pairs,
    loop_condition_units,
    resolve_cml_unit,
    resolve_condition_units,
    task_condition_unit_resolution,
    task_has_condition_unit,
)
from .contact_surfaces import (
    active_surfaces_for_part,
    is_secondary_surface,
    multi_medium_decision,
    multi_medium_gate_detail,
    owner_part_id,
    physical_owner_part,
    primary_surface_label,
    unit_surface_label,
)
from .loop_metadata import derive_loop_ids, derive_mech_status, extract_loop_mechanisms, recompute_loop_metadata
from .iow_rules import evaluate_iow_monthly_4_weeks
from .mechanism_catalog import same_mechanism
from .schemas import IOWStatus, TaskClosePayload
from .recognition_adapter import persist_component_recognition, previous_recognition_items
from .temperature_value import parse_temperature_storage
from .thickness_sources import (
    THICKNESS_SOURCES,
    compute_return_rate,
    recompute_source_history,
    return_sort_key,
)

TRIGGER_RATE_THRESHOLD = 0.25
TRIGGER_DROP_THRESHOLD = 1.5
TRIGGER_LIFE_THRESHOLD = 2.0
REVIEW_DUE_DAYS = 14
THICKNESS_SOURCE_OPTIONS = THICKNESS_SOURCES
OPEN_TASK_STATUSES = ("待确认", "在期", "超期")
TASK_TYPE_THICKNESS = "测厚任务"
TASK_TYPE_VERIFICATION = "数据核实任务"


class TaskRuleError(ValueError):
    """领域校验/冲突错误；API 按 status_code 映射 4xx。"""

    def __init__(self, status_code: int, detail: str) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


class ConditionGateError(TaskRuleError):
    """核认门禁未通过（409）。"""

    def __init__(self, detail: str) -> None:
        super().__init__(409, detail)


def now_iso() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def normalize_task_type(task: dict[str, Any] | None) -> str:
    value = (task or {}).get("taskType")
    return value if value in (TASK_TYPE_THICKNESS, TASK_TYPE_VERIFICATION) else TASK_TYPE_THICKNESS


def latest_return(task: dict[str, Any] | None) -> dict[str, Any] | None:
    returns = (task or {}).get("returns")
    if not isinstance(returns, list):
        return None
    candidates = [item for item in returns if isinstance(item, dict)]
    if not candidates:
        return None
    return max(candidates, key=return_sort_key)


def task_view(task: dict[str, Any]) -> dict[str, Any]:
    """API 返回用派生视图：附带 latestReturn（不把派生字段另存为事实）。"""
    view = copy.deepcopy(task)
    view["taskType"] = normalize_task_type(task)
    view["latestReturn"] = copy.deepcopy(latest_return(task))
    return view


def _fixed_actor(actor: str | None) -> str:
    return actor or ENGINEER


def _parse_strict_iso_date(value: Any) -> str | None:
    """严格 YYYY-MM-DD 且实际日历存在；否则 None。"""
    if not isinstance(value, str):
        return None
    text = value
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", text):
        return None
    try:
        return date.fromisoformat(text).isoformat()
    except ValueError:
        return None


def _finite_number(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    try:
        num = float(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return num if math.isfinite(num) else None


def _decimal_of(value: Any) -> Decimal | None:
    num = _finite_number(value)
    if num is None:
        return None
    try:
        dec = Decimal(str(num))
    except InvalidOperation:
        return None
    return dec if dec.is_finite() else None


def _unit_is_pending(unit: dict[str, Any]) -> bool:
    review = unit.get("conditionReview")
    return not isinstance(review, dict) or review.get("status") != "已确认"


def _unit_label(unit: dict[str, Any]) -> str:
    name = unit_surface_label(unit)
    uid = str(unit.get("id") or "")
    return f"{name}({uid})" if name and name != uid else uid


def _pending_detail(units: list[dict[str, Any]]) -> str:
    labels = "、".join(_unit_label(u) for u in units)
    return f"以下核认单元工况待确定，请先在设备详情→风险评估中核认工况：{labels}"


def _state_with_loop(state: dict[str, Any], loop: dict[str, Any]) -> dict[str, Any]:
    loops = state.get("loops")
    if isinstance(loops, dict) and loops.get(loop.get("id")) is loop:
        return state
    merged_loops = dict(loops) if isinstance(loops, dict) else {}
    merged_loops[loop.get("id", "__loop__")] = loop
    overlay = dict(state)
    overlay["loops"] = merged_loops
    return overlay


def _gate_units_confirmed(state: dict[str, Any], unit_ids: list[str]) -> None:
    units_map = all_condition_units(state)
    pending = [
        units_map[uid]
        for uid in unit_ids
        if uid in units_map and _unit_is_pending(units_map[uid])
    ]
    missing = [uid for uid in unit_ids if uid not in units_map]
    if missing:
        raise TaskRuleError(422, f"目标核认单元不存在：{'、'.join(missing)}")
    if pending:
        raise ConditionGateError(_pending_detail(pending))


def _resolve_task_units_or_422(state: dict[str, Any], task: dict[str, Any]) -> dict[str, Any]:
    res = task_condition_unit_resolution(state, task)
    if not res.get("ok") or not res.get("unitIds"):
        unresolved = "、".join(res.get("unresolved") or []) or "空目标"
        raise TaskRuleError(422, f"任务目标核认单元无法解析：{unresolved}")
    return res


def _fmt_decimal(value: Decimal) -> str:
    text = format(value.normalize(), "f")
    return text if text not in ("-0", "") else "0"


def _next_return_id(task: dict[str, Any]) -> str:
    returns = task.get("returns") if isinstance(task.get("returns"), list) else []
    max_seq = len(returns)
    for item in returns:
        if isinstance(item, dict):
            m = re.search(r"-R(\d+)$", str(item.get("returnId") or ""))
            if m:
                max_seq = max(max_seq, int(m.group(1)))
    return f"{task['id']}-R{max_seq + 1:02d}"


def _append_due_history(task: dict[str, Any], entry: dict[str, Any]) -> None:
    history = task.get("dueDateHistory")
    if not isinstance(history, list):
        history = []
        task["dueDateHistory"] = history
    history.append(entry)


def _iow_history_entry(
    old_due: Any,
    new_due: str,
    *,
    source: str,
    changed_by: str,
    reason: str,
    advanced_days: int | None,
    iow_id: str | None,
    iow_status: str | None,
    changed_at: str,
) -> dict[str, Any]:
    return {
        "from": old_due if isinstance(old_due, str) else ("" if old_due is None else str(old_due)),
        "to": new_due,
        "source": source,
        "changedBy": changed_by,
        "changedAt": changed_at,
        "reason": reason,
        "advancedDays": advanced_days,
        "iowId": iow_id,
        "iowStatus": iow_status,
    }


def _to_float(val: Any) -> float | None:
    try:
        s = str(val).strip()
        if not s:
            return None
        return float(s)
    except (ValueError, TypeError):
        return None


def evaluate_iow_status(
    value: str,
    t_min: str,
    t_max: str,
    i_min: str,
    i_max: str,
) -> IOWStatus:
    """根据 PI 实时值与目标/完整性限值派生四档状态，未设侧视为不限。"""
    v = _to_float(value)
    if v is None:
        return "未知"

    imin = _to_float(i_min)
    imax = _to_float(i_max)
    if (imin is not None and v < imin) or (imax is not None and v > imax):
        return "越界"

    tmin = _to_float(t_min)
    tmax = _to_float(t_max)
    if (tmin is not None and v < tmin) or (tmax is not None and v > tmax):
        return "偏离"

    return "正常"


def advance_due_date(due: str, days: int) -> str:
    if not isinstance(due, str) or not due.strip():
        return due
    try:
        dt = date.fromisoformat(due.strip())
        return (dt - timedelta(days=days)).isoformat()
    except (ValueError, TypeError):
        return due


def build_loop_summary(loop: dict[str, Any]) -> dict[str, Any]:
    tasks = loop.get("tasks", []) or []
    mechs = extract_loop_mechanisms(loop)
    return {
        "id": loop["id"],
        "name": loop.get("name", loop["id"]),
        "parent": loop.get("plant", ""),
        "product": loop["id"],
        "hierarchy": f"万华化学（宁波）/ {loop.get('plant', '')} / {loop.get('process', '')}",
        "active": True,
        "effective": loop.get("effective", "2026-01-01"),
        "area": loop.get("process", ""),
        "color": "#4f8f45",
        "connected": "—",
        "material": loop.get("material", "—"),
        "dms": len(mechs),
        "inTime": sum(1 for t in tasks if t.get("status") == "在期"),
        "overdue": sum(1 for t in tasks if t.get("status") == "超期"),
        "pendingConfirm": sum(1 for t in tasks if t.get("status") == "待确认"),
        "closed": sum(1 for t in tasks if t.get("status") == "已闭环"),
        "dismissed": sum(1 for t in tasks if t.get("status") == "已驳回"),
        "status": derive_mech_status(tasks),
        "modified": loop.get("modified", "2026-12-14 已同步"),
        "ledger": True,
    }


def next_ech_id(state: dict[str, Any]) -> str:
    echs = state.get("echs", [])
    if not isinstance(echs, list):
        echs = []
    max_num = 1285
    for e in echs:
        m = re.search(r"(\d+)$", str(e.get("id", "")))
        if m:
            max_num = max(max_num, int(m.group(1)))
    return f"ECH-{max_num + 1:07d}"


def _next_task_id(loop: dict[str, Any]) -> str:
    loop_id = loop["id"]
    tasks = loop.get("tasks", []) or []
    max_num = 0
    for t in tasks:
        m = re.search(r"(\d+)$", str(t.get("id", "")))
        if m:
            max_num = max(max_num, int(m.group(1)))
    return f"TASK-{loop_id}-{max(max_num, len(tasks)) + 1:02d}"


def _ensure_trigger_fields(task: dict[str, Any]) -> None:
    task.setdefault("triggerType", "人工创建")
    if not isinstance(task.get("triggerEvidence"), list):
        task["triggerEvidence"] = []


# ============================================================================
# 新任务规则（Task 1B）：长期测厚、数据核实、改期、IOW 目标与门禁
# ============================================================================


def _related_iows(loop: dict[str, Any], dm: str) -> list[dict[str, Any]]:
    related: list[dict[str, Any]] = []
    for iow in loop.get("iows", []) or []:
        if not isinstance(iow, dict):
            continue
        linked = iow.get("linkedDms")
        if not isinstance(linked, list):
            continue
        if any(same_mechanism(dm, str(item)) for item in linked if str(item).strip()):
            related.append(iow)
    return related


def apply_iow_evaluation(
    loop: dict[str, Any],
    iow_id: str,
    value: str,
    state: dict[str, Any],
) -> dict[str, Any]:
    """录入 PI 值：先整回路核认门禁；仅对已确认+有效识别匹配的 (unit, dm) 追证/新建/提前。"""
    ws_state = state
    overlay = _state_with_loop(ws_state, loop)
    iow = next((i for i in loop.get("iows", []) if isinstance(i, dict) and i.get("id") == iow_id), None)
    if not iow:
        raise ValueError(f"IOW {iow_id} not found")

    unit_ids = loop_condition_units(overlay, loop)
    _gate_units_confirmed(overlay, unit_ids)

    # 门禁通过后才允许修改任何 IOW 值/状态/计数。
    iow["value"] = str(value if value is not None else "").strip()
    new_status = evaluate_iow_status(
        iow["value"], iow.get("tMin", ""), iow.get("tMax", ""), iow.get("iMin", ""), iow.get("iMax", "")
    )
    iow["status"] = new_status

    advanced: list[str] = []
    advanced_task_refs: set[int] = set()
    advanced_task_ids: set[str] = set()
    created_tasks: list[dict[str, Any]] = []
    evidenced_tasks: list[str] = []
    target_pairs: list[tuple[str, str]] = []
    if new_status in ("偏离", "越界"):
        iow["exceedCount"] = int(iow.get("exceedCount") or 0) + 1
        days = 180 if new_status == "越界" else 60
        if isinstance(iow.get("linkedDms"), list) and any(str(x).strip() for x in iow.get("linkedDms")):
            target_dms = [str(x) for x in iow.get("linkedDms") if str(x).strip()]
        else:
            target_dms = extract_loop_mechanisms(loop)
        target_pairs = iow_target_pairs(overlay, loop, iow, target_dms=target_dms)
        tasks = loop.setdefault("tasks", [])
        initial_due = (date.today() + timedelta(days=14 if new_status == "越界" else 45)).isoformat()
        changed_at = now_iso()
        for unit_id, dm in target_pairs:
            target_asset, _part = find_unit(overlay, unit_id)
            asset_id = str((target_asset or {}).get("id") or unit_id)
            asset_ids = [asset_id]
            matched_open: list[dict[str, Any]] = []
            for task in tasks:
                if not isinstance(task, dict):
                    continue
                if task.get("status") not in OPEN_TASK_STATUSES:
                    continue
                if not same_mechanism(str(task.get("dm") or ""), dm):
                    continue
                if not task_has_condition_unit(overlay, task, unit_id):
                    continue
                matched_open.append(task)

            # 1) 提前：仅匹配的 待确认/在期 任务（两类任务同一规则）；超期不提前。
            for task in matched_open:
                if task.get("status") not in ("待确认", "在期"):
                    continue
                # 同一次 IOW 评估中一个任务即使被多个 (unit, dm) 命中，也只提前一次。
                task_id = str(task.get("id") or "")
                if id(task) in advanced_task_refs or (task_id and task_id in advanced_task_ids):
                    continue
                old_due = task.get("dueDate", "")
                new_due = advance_due_date(old_due, days)
                if isinstance(new_due, str) and new_due != old_due:
                    task["dueDate"] = new_due
                    advanced_task_refs.add(id(task))
                    if task_id:
                        advanced_task_ids.add(task_id)
                    _append_due_history(
                        task,
                        _iow_history_entry(
                            old_due,
                            new_due,
                            source="IOW评估",
                            changed_by="IOW评估",
                            reason=f"IOW{new_status}：提前{days}天",
                            advanced_days=days,
                            iow_id=str(iow.get("id") or ""),
                            iow_status=new_status,
                            changed_at=changed_at,
                        ),
                    )
                    if task.get("id") not in advanced:
                        advanced.append(task["id"])

            evidence_snapshot: dict[str, Any] = {
                "iowId": iow["id"],
                "variable": iow.get("variable", ""),
                "tag": iow.get("tag", ""),
                "value": iow.get("value", ""),
                "unit": iow.get("unit", ""),
                "status": new_status,
                "tMin": iow.get("tMin", ""),
                "tMax": iow.get("tMax", ""),
                "iMin": iow.get("iMin", ""),
                "iMax": iow.get("iMax", ""),
                "linkedDms": list(target_dms),
                "advancedDays": days,
                "unitId": unit_id,
            }
            evidence = {
                "type": "IOW越界",
                "summary": (
                    f"{iow.get('variable', '')}（{iow.get('tag', '')}={iow.get('value', '')} "
                    f"{iow.get('unit', '')}）{new_status}，核认单元 {unit_id} 关联机理 {dm}：到期日提前 {days} 天"
                ),
                "detectedAt": changed_at,
                "snapshot": copy.deepcopy(evidence_snapshot),
            }

            # 2) 沿用优先级 待确认0/在期1/超期2 选一个任务追加 IOW 证据；
            #    只有该对 (unit, dm) 没有任何 OPEN 任务时才新建。
            if matched_open:
                priority = {"待确认": 0, "在期": 1, "超期": 2}
                target = sorted(
                    matched_open,
                    key=lambda t: (
                        priority.get(t.get("status"), 9),
                        str(t.get("dueDate") or "9999-12-31"),
                        str(t.get("id")),
                    ),
                )[0]
                _ensure_trigger_fields(target)
                target["triggerType"] = "IOW越界"
                target["triggerEvidence"].append(copy.deepcopy(evidence))
                if target.get("id") not in evidenced_tasks:
                    evidenced_tasks.append(target["id"])
                continue

            new_task: dict[str, Any] = {
                "id": _next_task_id(loop),
                "loopId": loop["id"],
                "taskType": TASK_TYPE_THICKNESS,
                "conditionUnitIds": [unit_id],
                "assetIds": asset_ids,
                "componentTags": [unit_id],
                "dm": dm,
                "desc": (
                    f"{_unit_label(all_condition_units(overlay).get(unit_id) or {'id': unit_id})} "
                    f"{iow.get('variable', '')}（{iow.get('tag', '')}={iow.get('value', '')}）{new_status}触发 {dm} 加密测厚"
                ),
                "method": "超声测厚",
                "interval": "IOW 触发",
                "dueDate": initial_due,
                "doneDate": "",
                "ech": "",
                "status": "待确认",
                "triggerType": "IOW越界",
                "triggerEvidence": [copy.deepcopy(evidence)],
                "returns": [],
                "dueDateHistory": [],
            }
            tasks.append(new_task)
            created_tasks.append(new_task)
            evidenced_tasks.append(new_task["id"])

    recompute_loop_metadata(loop)
    return {
        "iow": iow,
        "advancedTasks": advanced,
        "createdTasks": created_tasks,
        "evidencedTasks": evidenced_tasks,
    }


def _iow_warning_id(iow_id: str, window_key: str) -> str:
    slug = re.sub(r"[^A-Za-z0-9]+", "-", str(window_key or "")).strip("-") or "window"
    return f"WARN-{iow_id}-{slug}"


def _iow_effective_target_dms(loop: dict[str, Any], iow: dict[str, Any]) -> list[str]:
    linked = iow.get("linkedDms")
    if isinstance(linked, list) and any(str(x).strip() for x in linked):
        return [str(x).strip() for x in linked if str(x).strip()]
    return extract_loop_mechanisms(loop)


def _unique_unit_and_asset_ids(
    overlay: dict[str, Any],
    target_pairs: list[tuple[str, str]],
) -> tuple[list[str], list[str], str]:
    unit_ids: list[str] = []
    asset_ids: list[str] = []
    first_dm = ""
    for unit_id, dm in target_pairs:
        if not first_dm and dm:
            first_dm = dm
        if unit_id not in unit_ids:
            unit_ids.append(unit_id)
        target_asset, _part = find_unit(overlay, unit_id)
        asset_id = str((target_asset or {}).get("id") or unit_id)
        if asset_id not in asset_ids:
            asset_ids.append(asset_id)
    return unit_ids, asset_ids, first_dm


def _build_iow_window_task(
    overlay: dict[str, Any],
    loop: dict[str, Any],
    iow: dict[str, Any],
    *,
    target_pairs: list[tuple[str, str]],
    rule: str,
    rule_class: str,
    window_key: str,
    summary: str,
    snapshot: dict[str, Any],
    detected_at: str,
) -> dict[str, Any]:
    unit_ids, asset_ids, dm = _unique_unit_and_asset_ids(overlay, target_pairs)
    all_units = all_condition_units(overlay)
    label_parts = [_unit_label(all_units.get(uid) or {"id": uid}) for uid in unit_ids]
    due_days = 14 if rule_class == "A" else 30
    return {
        "id": _next_task_id(loop),
        "loopId": loop["id"],
        "taskType": TASK_TYPE_THICKNESS,
        "conditionUnitIds": unit_ids,
        "assetIds": asset_ids,
        "componentTags": list(unit_ids),
        "dm": dm,
        "desc": f"{'、'.join(label_parts)} {iow.get('variable', '')} 命中 {rule}（{window_key}），生成待审批加密测厚任务",
        "method": "超声测厚",
        "interval": f"IOW {rule} 触发",
        "dueDate": (date.today() + timedelta(days=due_days)).isoformat(),
        "doneDate": "",
        "ech": "",
        "status": "待确认",
        "triggerType": "IOW越界",
        "triggerEvidence": [
            {
                "type": "IOW越界",
                "summary": summary,
                "detectedAt": detected_at,
                "snapshot": copy.deepcopy(snapshot),
            }
        ],
        "returns": [],
        "dueDateHistory": [],
    }


def apply_iow_weekly_evaluation(
    loop: dict[str, Any],
    iow_id: str,
    weekly_series: list[dict[str, Any]],
    *,
    state: dict[str, Any],
    limits: dict[str, Any] | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """按周粒度/近 4 个完整自然周执行 A1/A2/B1 规则，保证同窗口幂等与 A 覆盖 B。"""
    overlay = _state_with_loop(state, loop)
    iow = next((i for i in loop.get("iows", []) if isinstance(i, dict) and i.get("id") == iow_id), None)
    if not iow:
        raise ValueError(f"IOW {iow_id} not found")

    if isinstance(limits, dict):
        for key in ("tMin", "tMax", "iMin", "iMax"):
            if key in limits and limits[key] is not None:
                iow[key] = str(limits[key]).strip()

    ev = evaluate_iow_monthly_4_weeks({**iow, "weeklySeries": list(weekly_series or [])}, now=now)
    iow["weeklySeries"] = copy.deepcopy(ev["weeks"])
    iow["monthlyEval"] = copy.deepcopy(ev)

    if ev["ruleClass"] == "A":
        iow["status"] = "越界"
    elif ev["ruleClass"] == "B":
        iow["status"] = "偏离"
    elif ev["validWeeks"] > 0:
        iow["status"] = "正常"

    window_key = ev["windowKey"]
    ts = ev["evaluatedAt"]
    warnings = iow.setdefault("warnings", [])
    if not isinstance(warnings, list):
        warnings = []
        iow["warnings"] = warnings
    window_tasks = iow.setdefault("windowTasks", {})
    if not isinstance(window_tasks, dict):
        window_tasks = {}
        iow["windowTasks"] = window_tasks

    existing_warning = next((w for w in warnings if isinstance(w, dict) and w.get("windowKey") == window_key), None)
    tasks = loop.setdefault("tasks", [])
    target_dms = _iow_effective_target_dms(loop, iow)

    created_task: dict[str, Any] | None = None
    warning_out: dict[str, Any] | None = existing_warning
    deduplicated = False
    skipped_reason = ""

    base_snapshot = {
        "iowId": iow["id"],
        "variable": iow.get("variable", ""),
        "tag": iow.get("tag", ""),
        "unit": iow.get("unit", ""),
        "windowKey": window_key,
        "rule": ev["activeRule"],
        "ruleClass": ev["ruleClass"],
        "validWeeks": ev["validWeeks"],
        "excursionWeeks": ev["excursionWeeks"],
        "superseded": ev["superseded"],
        "tMin": iow.get("tMin", ""),
        "tMax": iow.get("tMax", ""),
        "iMin": iow.get("iMin", ""),
        "iMax": iow.get("iMax", ""),
        "linkedDms": list(target_dms),
    }

    if ev["ruleClass"] == "A":
        # A 覆盖 B：同窗口若已存在 B1 预警或同时命中 B1，标记/留痕为 SUPERSEDED
        if ev["b1"] or existing_warning is not None:
            if existing_warning is not None:
                existing_warning["status"] = "SUPERSEDED"
                existing_warning["supersededByRule"] = ev["activeRule"]
                existing_warning["updatedAt"] = ts
                existing_warning["snapshot"] = copy.deepcopy(base_snapshot)
                warning_out = existing_warning
            else:
                warning_out = {
                    "id": _iow_warning_id(iow["id"], window_key),
                    "iowId": iow["id"],
                    "loopId": loop["id"],
                    "windowKey": window_key,
                    "rule": "B1",
                    "ruleClass": "B",
                    "status": "SUPERSEDED",
                    "supersededByRule": ev["activeRule"],
                    "summary": f"{iow.get('variable', '')}（{window_key}）命中 B1，但已被同窗口 {ev['activeRule']} 覆盖",
                    "convertedTaskId": None,
                    "createdAt": ts,
                    "updatedAt": ts,
                    "snapshot": copy.deepcopy(base_snapshot),
                }
                warnings.append(warning_out)

        existing_tid = window_tasks.get(window_key)
        if existing_tid and any(isinstance(t, dict) and t.get("id") == existing_tid for t in tasks):
            deduplicated = True
        else:
            target_pairs = iow_target_pairs(overlay, loop, iow, target_dms=target_dms)
            if target_pairs:
                summary = (
                    f"{iow.get('variable', '')} 近 4 周（{window_key}）命中 {ev['activeRule']}（{ev['badge']}），"
                    f"有效周 {ev['validWeeks']}/4，越限周 {ev['excursionWeeks']}/4"
                )
                created_task = _build_iow_window_task(
                    overlay,
                    loop,
                    iow,
                    target_pairs=target_pairs,
                    rule=ev["activeRule"],
                    rule_class="A",
                    window_key=window_key,
                    summary=summary,
                    snapshot=base_snapshot,
                    detected_at=ts,
                )
                tasks.append(created_task)
                window_tasks[window_key] = created_task["id"]
                iow["exceedCount"] = int(iow.get("exceedCount") or 0) + 1
            else:
                skipped_reason = "当前回路暂无已确认且匹配关联机理的有效核认单元，暂未自动生成待审批任务"

    elif ev["ruleClass"] == "B":
        summary = f"{iow.get('variable', '')} 近 4 周（{window_key}）命中 B1 趋势预警（末 3 周持续恶化逼近限值）"
        if existing_warning is not None:
            if existing_warning.get("status") != "CONVERTED":
                existing_warning["status"] = "ACTIVE"
            existing_warning["summary"] = summary
            existing_warning["updatedAt"] = ts
            existing_warning["snapshot"] = copy.deepcopy(base_snapshot)
            warning_out = existing_warning
        else:
            warning_out = {
                "id": _iow_warning_id(iow["id"], window_key),
                "iowId": iow["id"],
                "loopId": loop["id"],
                "windowKey": window_key,
                "rule": "B1",
                "ruleClass": "B",
                "status": "ACTIVE",
                "supersededByRule": None,
                "summary": summary,
                "convertedTaskId": None,
                "createdAt": ts,
                "updatedAt": ts,
                "snapshot": copy.deepcopy(base_snapshot),
            }
            warnings.append(warning_out)

    recompute_loop_metadata(loop)
    return {
        "iow": iow,
        "monthlyEval": ev,
        "createdTask": created_task,
        "warning": warning_out,
        "deduplicated": deduplicated,
        "skippedReason": skipped_reason,
    }


def convert_iow_warning_to_task(
    loop: dict[str, Any],
    iow_id: str,
    warning_id: str,
    *,
    state: dict[str, Any],
) -> dict[str, Any]:
    """将单条 ACTIVE 的 B1 预警记录人工转化为 1 张待审批检验任务。"""
    overlay = _state_with_loop(state, loop)
    iow = next((i for i in loop.get("iows", []) if isinstance(i, dict) and i.get("id") == iow_id), None)
    if not iow:
        raise ValueError(f"IOW {iow_id} not found")
    warnings = iow.get("warnings") if isinstance(iow.get("warnings"), list) else []
    warning = next((w for w in warnings if isinstance(w, dict) and w.get("id") == warning_id), None)
    if not warning:
        raise ValueError(f"Warning {warning_id} not found")

    st = str(warning.get("status") or "")
    if st == "SUPERSEDED":
        raise TaskRuleError(409, "该 B1 预警已被同窗口 A 类任务覆盖（SUPERSEDED），不可转为任务")
    if st == "CONVERTED":
        raise TaskRuleError(409, "该 B1 预警已转为检验任务，请勿重复转化")

    target_dms = _iow_effective_target_dms(loop, iow)
    target_pairs = iow_target_pairs(overlay, loop, iow, target_dms=target_dms)
    if not target_pairs:
        raise TaskRuleError(409, "当前回路暂无已确认且匹配关联机理的有效核认单元，无法转化为检验任务")

    ts = now_iso()
    window_key = str(warning.get("windowKey") or "")
    snapshot = copy.deepcopy(warning.get("snapshot") or {})
    snapshot["warningId"] = warning_id
    snapshot["rule"] = "B1"
    snapshot["ruleClass"] = "B"
    snapshot["convertedFromWarning"] = True

    summary = f"由 B1 预警 {warning_id} 人工转化：{warning.get('summary') or ''}"
    created_task = _build_iow_window_task(
        overlay,
        loop,
        iow,
        target_pairs=target_pairs,
        rule="B1",
        rule_class="B",
        window_key=window_key,
        summary=summary,
        snapshot=snapshot,
        detected_at=ts,
    )
    loop.setdefault("tasks", []).append(created_task)
    warning["status"] = "CONVERTED"
    warning["convertedTaskId"] = created_task["id"]
    warning["updatedAt"] = ts

    recompute_loop_metadata(loop)
    return {
        "iow": iow,
        "warning": warning,
        "createdTask": created_task,
    }


def _thickness_ech_record(
    *,
    ech_id: str,
    task: dict[str, Any],
    primary_asset: str,
    done_date: str,
    measured: float,
    conclusion: str,
    actor: str,
    thickness_source: str,
) -> dict[str, Any]:
    found_val = f"{measured:.2f} mm"
    conclusion_text = conclusion.strip() or f"已回传 {task.get('desc', '')} 测厚结果。"
    return {
        "id": ech_id,
        "equipment": primary_asset,
        "conditionDate": done_date,
        "event": "检验",
        "description": task.get("desc", ech_id),
        "status": "已批准",
        "template": "腐蚀检验模板",
        "scope": task["id"],
        "scopeDesc": f"{task.get('dm', '')} · {task.get('method', '')}",
        "thicknessSource": thickness_source,
        "narrative": conclusion_text,
        "cares": [],
        "annotations": [],
        "approvedBy": actor,
        "approvedAt": f"{done_date} 16:00",
        "rows": {
            "done": [{"code": task.get("method", "超声测厚"), "value": "YES", "part": "COMPONENT", "chk": True}],
            "found": [{"code": "MEASURED THICKNESS", "value": found_val, "part": "COMPONENT", "ob": "OB1"}],
            "planned": [],
        },
        "sections": {
            "done": {
                "planned": True, "part": primary_asset, "method": task.get("method", "超声测厚"),
                "date": done_date, "value": True,
            },
            "found": {
                "what": f"实测壁厚 {found_val}", "photo": False, "severity": "低", "remark": conclusion_text,
            },
        },
    }


def _new_thickness_cml_for_unit(
    loop: dict[str, Any],
    state: dict[str, Any],
    unit_id: str,
    cml_count: int,
) -> dict[str, Any]:
    owner_id = condition_unit_owner_id(state, unit_id) or unit_id
    asset, part = find_unit(state, owner_id)
    if asset is None:
        raise TaskRuleError(422, f"核认单元 {unit_id} 对应资产不存在，无法新建 CML")
    asset_id = str(asset.get("id"))
    part_name = str((part or {}).get("partName") or "")
    cml_name = f"CML-{owner_id}-01"
    return {
        "name": cml_name,
        "desc": f"{asset_id} {part_name or asset.get('short') or unit_id} 数据核实新建测点",
        "type": "壁厚",
        "drain": "",
        "renewal": 2.0,
        "method": "超声测厚",
        "measuredJit": "",
        "charTk": 0.0,
        "position": part_name or "本体",
        "assetId": asset_id,
        "partName": part_name,
        "conditionUnitId": owner_id,
        "maxCr": 0.10,
        "lastDate": "",
        "lastValue": None,
        "drawing": loop.get("seq") or loop.get("id") or "",
        "evaRow": 1,
        "evaCol": cml_count + 1,
        "status": "待实测",
    }


def _maybe_create_data_verification_task(
    state: dict[str, Any],
    loop: dict[str, Any],
    source_task: dict[str, Any],
    *,
    unit_ids: list[str],
    owner_unit: str | None,
    cml: dict[str, Any],
    current_rate: float | None,
    ech_id: str,
    done_date: str,
    now: str,
) -> tuple[list[dict[str, Any]], str | None]:
    """本次回传后按严格条件生成/更新数据核实任务；返回 (tasks, autoSkipped)。"""
    distinct_units = list(dict.fromkeys(unit_ids))
    if not distinct_units:
        return [], "任务目标单元不唯一或 CML 归属单元与任务目标不一致，本次未触发数据核实任务"
    normalized_from_multiple = len(distinct_units) > 1
    if not normalized_from_multiple:
        target_unit_id = distinct_units[0]
    else:
        owners = {condition_unit_owner_id(state, uid) for uid in distinct_units}
        owners.discard(None)
        if len(owners) != 1 or not all(condition_unit_owner_id(state, uid) for uid in distinct_units):
            return [], "任务目标单元不唯一或 CML 归属单元与任务目标不一致，本次未触发数据核实任务"
        target_unit_id = next(iter(owners))
    target_owner_id = condition_unit_owner_id(state, target_unit_id)
    if owner_unit is None or target_owner_id is None or owner_unit != target_owner_id:
        return [], "任务目标单元不唯一或 CML 归属单元与任务目标不一致，本次未触发数据核实任务"
    unit_id = target_unit_id
    unit = all_condition_units(state).get(unit_id)
    if not unit:
        return [], "目标核认单元不存在，本次未触发数据核实任务"
    review = unit.get("conditionReview")
    if not isinstance(review, dict) or review.get("status") != "已确认":
        return [], "目标核认单元工况待确定，本次未生成数据核实任务"
    if current_rate is None:
        return [], "本次腐蚀速率无法计算（currentRate=null），未生成数据核实任务"
    values = review.get("values") if isinstance(review.get("values"), dict) else {}
    ca_dec = _decimal_of(values.get("corrosionAllowanceMm"))
    life_dec = _decimal_of(values.get("designLifeYears"))
    if ca_dec is None or life_dec is None or ca_dec < 0 or life_dec <= 0:
        return [], "腐蚀裕量或设计寿命缺失/非法，阈值不可用，未生成数据核实任务"
    threshold = ca_dec / life_dec
    rate_dec = Decimal(str(current_rate))
    if not (rate_dec > threshold):
        return [], (
            f"本次腐蚀速率 {_fmt_decimal(rate_dec)} mm/年 未超过阈值 "
            f"{_fmt_decimal(threshold)} mm/年，未生成数据核实任务"
        )
    dm = str(source_task.get("dm") or "")
    related = _related_iows(loop, dm)
    related_statuses = {
        str(iow.get("id") or ""): str(iow.get("status") or "") for iow in related
    }
    if any(str(iow.get("status") or "").strip() in ("偏离", "越界") for iow in related):
        return [], "关联 IOW 处于报警状态（偏离/越界），未生成数据核实任务"

    snapshot: dict[str, Any] = {
        "threshold": float(threshold),
        "CA": float(ca_dec),
        "ca": float(ca_dec),
        "designLife": float(life_dec),
        "currentRate": current_rate,
        "iowStatuses": related_statuses,
        "sourceTaskId": source_task["id"],
        "ech": ech_id,
        "unitId": unit_id,
        "cmlName": cml.get("name", ""),
        "doneDate": done_date,
    }
    evidence = {
        "type": "腐蚀速率超阈值",
        "summary": (
            f"{_unit_label(unit)} 本次腐蚀速率 {_fmt_decimal(rate_dec)} mm/年 > 阈值 "
            f"{_fmt_decimal(threshold)} mm/年（CA {_fmt_decimal(ca_dec)} / 设计寿命 {_fmt_decimal(life_dec)} 年）"
        ),
        "detectedAt": now,
        "snapshot": copy.deepcopy(snapshot),
    }
    tasks = loop.get("tasks")
    if not isinstance(tasks, list):
        tasks = []
        loop["tasks"] = tasks
    for existing in tasks:
        if not isinstance(existing, dict):
            continue
        if normalize_task_type(existing) != TASK_TYPE_VERIFICATION:
            continue
        if existing.get("status") not in OPEN_TASK_STATUSES:
            continue
        target_fields = existing.get("targetFields")
        if not isinstance(target_fields, list) or "temperature" not in target_fields:
            continue
        res = task_condition_unit_resolution(state, existing)
        resolved_units = res.get("unitIds") or [] if res.get("ok") else []
        if normalized_from_multiple:
            already_exists = any(condition_unit_owner_id(state, uid) == target_owner_id for uid in resolved_units)
        else:
            already_exists = unit_id in resolved_units
        if already_exists:
            _ensure_trigger_fields(existing)
            existing["triggerEvidence"].append(copy.deepcopy(evidence))
            return [existing], None

    asset, _part = find_unit(state, unit_id)
    asset_id = str((asset or {}).get("id") or unit_id)
    due_date = (date.fromisoformat(done_date) + timedelta(days=REVIEW_DUE_DAYS)).isoformat()
    new_task: dict[str, Any] = {
        "id": _next_task_id(loop),
        "loopId": loop["id"],
        "taskType": TASK_TYPE_VERIFICATION,
        "conditionUnitIds": [unit_id],
        "assetIds": [asset_id],
        "componentTags": [unit_id],
        "dm": dm,
        "desc": (
            f"{_unit_label(unit)} {dm} 本次腐蚀速率 {_fmt_decimal(rate_dec)} mm/年超过阈值，"
            f"来源测厚任务 {source_task['id']}，进行数据核实"
        ),
        "method": "数据核实",
        "interval": "异常触发",
        "dueDate": due_date,
        "doneDate": "",
        "ech": "",
        "status": "待确认",
        "triggerType": "腐蚀速率超阈值",
        "triggerEvidence": [copy.deepcopy(evidence)],
        "returns": [],
        "dueDateHistory": [],
        "targetFields": ["temperature"],
        "verificationResult": None,
    }
    tasks.append(new_task)
    return [new_task], None


def submit_thickness_return(
    state: dict[str, Any],
    loop: dict[str, Any],
    task: dict[str, Any],
    payload: TaskClosePayload,
    actor: str = ENGINEER,
) -> dict[str, Any]:
    """长期测厚回传：追加 Return/新 eCH，按同 CML+来源重算链；不写 CML 台账字段，不闭环、不改 dueDate。"""
    ws_state = state
    actor = _fixed_actor(actor)
    if normalize_task_type(task) != TASK_TYPE_THICKNESS:
        raise TaskRuleError(409, "该任务不是测厚任务，不能回传测厚结果")
    if task.get("status") not in ("在期", "超期"):
        raise TaskRuleError(409, "仅「在期 / 超期」的测厚任务可回传测厚结果")
    thickness_source = str(getattr(payload, "thicknessSource", "") or "").strip()
    if thickness_source not in THICKNESS_SOURCE_OPTIONS:
        raise TaskRuleError(422, "thicknessSource 必填且只能为：日常巡检、大修、定检、年度测厚")

    measured = _finite_number(getattr(payload, "measuredThickness", None))
    if measured is None or measured <= 0:
        raise TaskRuleError(422, "measuredThickness 必须是有限正数")
    done_date = _parse_strict_iso_date(getattr(payload, "doneDate", ""))
    if done_date is None:
        raise TaskRuleError(422, "doneDate 缺失或不是合法日历日期（YYYY-MM-DD）")

    resolution = _resolve_task_units_or_422(ws_state, task)
    unit_ids = list(resolution["unitIds"])
    target_owner_ids = {
        condition_unit_owner_id(ws_state, uid) for uid in unit_ids
    }
    target_owner_ids.discard(None)
    units_map = all_condition_units(ws_state)
    cmls_raw = ws_state.get("cmls")
    cml_list = cmls_raw if isinstance(cmls_raw, list) else []
    cml_name_input = str(getattr(payload, "cmlName", "") or "").strip()
    selected_cml: dict[str, Any] | None = None
    owner_unit: str | None = None
    new_cml: dict[str, Any] | None = None

    if cml_name_input:
        matches = [c for c in cml_list if isinstance(c, dict) and c.get("name") == cml_name_input]
        if len(matches) != 1:
            raise TaskRuleError(422, f"CML {cml_name_input} 不存在或名称不唯一，不能回传")
        selected_cml = matches[0]
        owner_unit = resolve_cml_unit(ws_state, selected_cml)
        if owner_unit is None or owner_unit not in target_owner_ids:
            raise TaskRuleError(422, f"CML {cml_name_input} 的核认单元归属不明确或不属于任务目标单元")
    else:
        owned: list[tuple[dict[str, Any], str]] = []
        for cml in cml_list:
            if not isinstance(cml, dict):
                continue
            owner = resolve_cml_unit(ws_state, cml)
            if owner is not None and owner in target_owner_ids:
                owned.append((cml, owner))
        if len(owned) > 1:
            raise TaskRuleError(422, "任务目标单元对应多张 CML，请显式指定 cmlName")
        if len(owned) == 1:
            selected_cml, owner_unit = owned[0]
        else:
            if len(unit_ids) != 1:
                raise TaskRuleError(422, "任务目标为多个核认单元且没有可用 CML，请显式指定 cmlName")
            owner_unit = condition_unit_owner_id(ws_state, unit_ids[0])
            if owner_unit is None:
                raise TaskRuleError(422, f"目标核认单元 {unit_ids[0]} 不存在，无法确定 CML 归属")
            planned_name = f"CML-{owner_unit}-01"
            if any(isinstance(c, dict) and c.get("name") == planned_name for c in cml_list):
                raise TaskRuleError(422, f"测点 {planned_name} 已存在但归属不明确，不能自动新建/回传")
            new_cml = _new_thickness_cml_for_unit(loop, ws_state, owner_unit, len(cml_list))
            selected_cml = new_cml

    echs_raw = ws_state.get("echs")
    echs_list = echs_raw if isinstance(echs_raw, list) else []
    ech_input = str(getattr(payload, "ech", "") or "").strip()
    if ech_input:
        if any(isinstance(e, dict) and str(e.get("id")) == ech_input for e in echs_list):
            raise TaskRuleError(409, f"eCH {ech_input} 已存在，每次回传必须生成未使用的新 eCH")
        ech_id = ech_input
    else:
        ech_id = next_ech_id(ws_state)

    now = now_iso()
    conclusion = str(getattr(payload, "conclusion", "") or "").strip()
    return_record: dict[str, Any] = {
        "returnId": _next_return_id(task),
        "doneDate": done_date,
        "measuredThickness": measured,
        "ech": ech_id,
        "cmlName": selected_cml.get("name", ""),
        "conclusion": conclusion,
        "inspector": actor,
        "previousThickness": None,
        "previousDate": None,
        "deltaDays": None,
        "currentRate": None,
        "recordedAt": now,
        "thicknessSource": thickness_source,
    }

    # ---- 所有校验已通过，开始写入 ----
    if not isinstance(cmls_raw, list):
        ws_state["cmls"] = cml_list
    if new_cml is not None:
        cml_list.append(new_cml)
        selected_cml = new_cml
        owner_now = resolve_cml_unit(ws_state, selected_cml)
        if owner_now != owner_unit:
            raise TaskRuleError(422, "新建 CML 归属校验失败，未回传")
    if not isinstance(echs_raw, list):
        ws_state["echs"] = echs_list

    asset, _part = find_unit(ws_state, owner_unit or "")
    primary_asset = str((asset or {}).get("id") or (task.get("assetIds") or [loop.get("id", "")])[0] or "")
    ech_record = _thickness_ech_record(
        ech_id=ech_id, task=task, primary_asset=primary_asset, done_date=done_date,
        measured=measured, conclusion=conclusion, actor=actor, thickness_source=thickness_source,
    )
    echs_list.insert(0, ech_record)

    # CML 台账字段 lastValue/lastDate/status/maxCr 不由回传改写（仅保留导入/创建时的台账基线）。
    selected_cml["conditionUnitId"] = owner_unit
    if selected_cml.get("assetId") in (None, "") and asset is not None:
        selected_cml["assetId"] = asset.get("id")
    if new_cml is not None:
        selected_cml["charTk"] = round(measured + 1.5, 2)
        selected_cml["renewal"] = round(max(2.0, selected_cml["charTk"] * 0.75), 2)

    task.setdefault("taskType", TASK_TYPE_THICKNESS)
    returns = task.get("returns")
    if not isinstance(returns, list):
        returns = []
        task["returns"] = returns
    new_return = return_record
    returns.append(new_return)
    # 不写 doneDate/ech/measuredThickness/conclusion/inspector 等终态兼容字段，不闭环、不改 dueDate。
    original_status = task.get("status")
    if original_status == "在期":
        due = _parse_strict_iso_date(task.get("dueDate"))
        if due is not None and done_date > due:
            task["status"] = "超期"
    task.setdefault("dueDateHistory", [])

    # 先重算同 CML + 同来源链，本次速率/DV 只使用重算后 new_return 的 currentRate。
    recompute_source_history(
        _state_with_loop(ws_state, loop), selected_cml.get("name", ""), thickness_source
    )
    current_rate = new_return.get("currentRate")

    dv_tasks, auto_skipped = _maybe_create_data_verification_task(
        ws_state, loop, task,
        unit_ids=unit_ids, owner_unit=owner_unit, cml=selected_cml,
        current_rate=current_rate, ech_id=ech_id, done_date=done_date, now=now,
    )
    recompute_loop_metadata(loop)
    loop["modified"] = f"{done_date} 回传测厚结果"
    result: dict[str, Any] = {
        "ok": True,
        "task": task,
        "ech": ech_record,
        "cml": selected_cml,
        "return": new_return,
        "dataVerificationTasks": dv_tasks,
    }
    if auto_skipped:
        result["autoSkipped"] = auto_skipped
    return result


def close_task_and_writeback(
    loop: dict[str, Any],
    task: dict[str, Any],
    payload: TaskClosePayload,
    state: dict[str, Any],
) -> tuple[dict[str, Any] | None, dict[str, Any] | None, list[dict[str, Any]]]:
    """兼容旧函数签名：返回 (ech, cml, [])；新路径不再生成旧复查任务。"""
    result = submit_thickness_return(state, loop, task, payload)
    return result["ech"], result["cml"], []


def submit_data_verification_return(
    state: dict[str, Any],
    loop: dict[str, Any],
    task: dict[str, Any],
    payload: TaskClosePayload,
    actor: str = ENGINEER,
) -> dict[str, Any]:
    """数据核实回传：验证/更新唯一目标单元温度，一次性终态闭环，无 eCH/CML。"""
    ws_state = state
    actor = _fixed_actor(actor)
    if normalize_task_type(task) != TASK_TYPE_VERIFICATION:
        raise TaskRuleError(409, "该任务不是数据核实任务")
    if task.get("status") not in ("在期", "超期"):
        raise TaskRuleError(409, "仅「在期 / 超期」的数据核实任务可回传核实结果")
    verified = parse_temperature_storage(getattr(payload, "verifiedTemperatureC", None))
    if verified is None:
        raise TaskRuleError(
            422,
            "verifiedTemperatureC 必须是有限数值，或进/出两端值（如 420/355.28 或 进420/出355.28）",
        )
    note_raw = getattr(payload, "verificationNote", None)
    if not isinstance(note_raw, str):
        raise TaskRuleError(422, "verificationNote 必须是字符串")
    note = note_raw.strip()
    if len(note) < 1 or len(note) > 500:
        raise TaskRuleError(422, "verificationNote 必填且去除首尾空白后长度须为 1–500 字符")
    done_date = _parse_strict_iso_date(getattr(payload, "doneDate", ""))
    if done_date is None:
        raise TaskRuleError(422, "doneDate 缺失或不是合法日历日期（YYYY-MM-DD）")

    resolution = task_condition_unit_resolution(ws_state, task)
    unit_ids = list(dict.fromkeys(resolution.get("unitIds") or []))
    if not resolution.get("ok") or len(unit_ids) != 1:
        unresolved = "、".join(resolution.get("unresolved") or []) or "空目标"
        raise TaskRuleError(422, f"数据核实任务目标须解析为唯一核认单元（当前：{unresolved}）")
    unit_id = unit_ids[0]
    units_map = all_condition_units(ws_state)
    unit = units_map.get(unit_id)
    if unit is None:
        raise TaskRuleError(422, f"目标核认单元 {unit_id} 不存在")
    review = unit.get("conditionReview")
    if not isinstance(review, dict) or review.get("status") != "已确认":
        raise ConditionGateError(f"目标核认单元 {_unit_label(unit)} 工况待确定，请先在设备详情→风险评估核认工况")

    now = now_iso()
    # r1 B1：apply 可能清空识别；先完整快照，供自动识别被门禁/异常阻止时恢复。
    old_recognition = copy.deepcopy(unit.get("recognition")) if isinstance(unit.get("recognition"), dict) else None
    existing_items = previous_recognition_items(unit)
    old_recognized = copy.deepcopy(unit.get("recognizedMechanisms")) if isinstance(unit.get("recognizedMechanisms"), list) else []
    old_effective = copy.deepcopy(unit.get("effectiveMechanisms")) if isinstance(unit.get("effectiveMechanisms"), list) else []
    try:
        update = apply_verified_temperature(unit, verified, operator=actor, now=now)
    except ValueError as exc:
        raise TaskRuleError(422, str(exc)) from exc
    temperature_changed = bool(update.get("changed"))

    def restore_failed_auto() -> None:
        if temperature_changed:
            if old_recognition is not None:
                restored = copy.deepcopy(old_recognition)
                # 独立于指纹的失效状态：即使后续温度改回旧值/指纹重新相等，也不能再成为有效识别或建单依据。
                restored["archived"] = True
                restored["invalidatedAt"] = now
                unit["recognition"] = restored
            else:
                unit.pop("recognition", None)
            unit["recognizedMechanisms"] = copy.deepcopy(existing_items)
            unit["effectiveMechanisms"] = []
        else:
            if old_recognition is not None:
                unit["recognition"] = copy.deepcopy(old_recognition)
            else:
                unit.pop("recognition", None)
            unit["recognizedMechanisms"] = copy.deepcopy(old_recognized)
            unit["effectiveMechanisms"] = copy.deepcopy(old_effective)

    auto_recognition: dict[str, Any] = {"attempted": False, "ok": False, "reason": ""}
    asset_for_unit, part_for_unit = find_unit(ws_state, unit_id)
    if asset_for_unit is None:
        auto_recognition["reason"] = "无法定位目标核认单元所属设备或接触面，未运行自动识别"
        restore_failed_auto()
    else:
        gate_detail = multi_medium_gate_detail(asset_for_unit, part_for_unit)
        if gate_detail:
            auto_recognition["reason"] = gate_detail
            restore_failed_auto()
        else:
            auto_recognition["attempted"] = True
            try:
                persist_component_recognition(
                    ws_state,
                    asset_for_unit,
                    part_for_unit,
                    values=(unit.get("conditionReview") or {}).get("values"),
                    existing_items=existing_items,
                )
                auto_recognition["ok"] = True
                auto_recognition["reason"] = ""
            except Exception as exc:  # 门禁/识别/持久化异常都不能撤销已成功的核实闭环
                auto_recognition["ok"] = False
                auto_recognition["reason"] = str(exc) or exc.__class__.__name__
                restore_failed_auto()
    verification = {
        "verifiedTemperatureC": verified,
        "note": note,
        "verifiedBy": actor,
        "verifiedAt": now,
        "sourceTaskId": task["id"],
        "doneDate": done_date,
        "autoRecognition": copy.deepcopy(auto_recognition),
    }
    task["status"] = "已闭环"
    task["doneDate"] = done_date
    task["ech"] = ""
    task["verificationResult"] = verification
    task.setdefault("taskType", TASK_TYPE_VERIFICATION)
    recompute_loop_metadata(loop)
    loop["modified"] = f"{done_date} 数据核实完成"
    return {
        "ok": True,
        "task": task,
        "conditionReview": unit["conditionReview"],
        "recognitionInvalidated": bool(update.get("recognitionInvalidated")),
        "ech": None,
        "cml": None,
        "verificationResult": verification,
        "temperatureChanged": temperature_changed,
        "autoRecognition": auto_recognition,
    }


def ensure_adjudication_thickness_task(
    state: dict[str, Any],
    loop: dict[str, Any],
    asset: dict[str, Any],
    target: dict[str, Any],
    mechanism_name: str,
    *,
    today: date | None = None,
    mechanism_code: str = "",
    mechanism_status: str = "",
) -> dict[str, Any]:
    """严格首次人工生效后按物理部件×机理去重，生成/复用一条待确认测厚任务；不 save。"""
    generation_day = today or date.today()
    part = physical_owner_part(asset, target) or (target if target is asset else None)
    if not isinstance(part, dict):
        return {"created": False, "reason": "no_loop", "taskId": None, "loopId": None, "status": None}
    surfaces = active_surfaces_for_part(part)
    surface_ids = [str(item.get("id")) for item in surfaces if isinstance(item, dict) and item.get("id")]
    if not surface_ids:
        return {"created": False, "reason": "no_loop", "taskId": None, "loopId": None, "status": None}
    tasks = loop.get("tasks")
    if not isinstance(tasks, list):
        tasks = []
        loop["tasks"] = tasks
    for existing in tasks:
        if not isinstance(existing, dict) or normalize_task_type(existing) != TASK_TYPE_THICKNESS:
            continue
        if not same_mechanism(existing.get("dm"), mechanism_name):
            continue
        resolved = resolve_condition_units(
            state,
            unitIds=existing.get("conditionUnitIds"),
            assetIds=existing.get("assetIds"),
            componentTags=existing.get("componentTags"),
        )
        existing_units = set(resolved.get("unitIds") or []) if resolved.get("ok") else set()
        if existing_units & set(surface_ids):
            return {
                "created": False, "reason": "existing", "taskId": existing.get("id"),
                "loopId": loop.get("id"), "status": existing.get("status"),
            }
    task_id = _next_task_id(loop)
    due_date = (generation_day + timedelta(days=30)).isoformat()
    part_name = str(part.get("partName") or part.get("name") or asset.get("short") or "").strip()
    desc = f"首次人工核认自动生成：{asset.get('id')} {part_name} · {mechanism_name} 测厚任务"
    task = {
        "id": task_id, "loopId": loop.get("id"), "taskType": TASK_TYPE_THICKNESS,
        "conditionUnitIds": surface_ids, "assetIds": [asset.get("id")],
        "componentTags": list(surface_ids), "dm": mechanism_name, "desc": desc,
        "method": "超声测厚", "interval": "每1次大修", "dueDate": due_date,
        "doneDate": "", "ech": "", "status": "待确认", "triggerType": "人工创建",
        "triggerEvidence": [{
            "type": "人工核认",
            "summary": "首次人工核认生效自动生成待确认测厚任务",
            "detectedAt": now_iso(),
            "snapshot": {
                "assetId": asset.get("id"), "partId": part.get("id") or "",
                "mechanismCode": mechanism_code, "mechanismName": mechanism_name,
                "status": mechanism_status, "conditionUnitIds": list(surface_ids),
            },
        }],
        "returns": [], "dueDateHistory": [],
    }
    tasks.append(task)
    recompute_loop_metadata(loop)
    loop["modified"] = f"{now_iso()} 首次人工核认自动生成测厚任务"
    return {"created": True, "reason": "created", "taskId": task_id, "loopId": loop.get("id"), "status": "待确认"}


def attach_existing_member(
    state: dict[str, Any],
    loop: dict[str, Any],
    *,
    asset_id: str,
    part_id: str | None = None,
    condition_unit_id: str | None = None,
) -> dict[str, Any]:
    """从当前设备主档选择并挂载已有整台/部件/启用第二面；失败不改 state，不 save。"""
    aid = str(asset_id or "").strip()
    pid = str(part_id or "").strip()
    uid = str(condition_unit_id or "").strip()
    if not aid:
        raise TaskRuleError(422, "assetId 必填")
    asset = next((a for a in state.get("equipment", []) if isinstance(a, dict) and str(a.get("id")) == aid), None)
    if asset is None:
        raise TaskRuleError(404, f"设备/管道 {aid} 不存在")
    parts = asset.get("parts") if isinstance(asset.get("parts"), list) else []
    if uid and not pid:
        raise TaskRuleError(422, "单独指定 conditionUnitId 时必须同时提供 partId")
    if asset.get("isPipe") and (pid or uid):
        raise TaskRuleError(422, "管道只能按整条管道挂载，不能指定部件或接触面")

    target_units: list[str] = []
    base_member: dict[str, Any] = {
        "assetId": aid, "origin": "picker", "mech": "", "temp": str((asset.get("conditionReview") or {}).get("values", {}).get("operatingTemperatureC") or asset.get("temp") or asset.get("workT") or ""),
        "material": str(asset.get("material") or ""), "riskEval": str(asset.get("riskEval") or ""),
    }
    if pid:
        if not parts:
            raise TaskRuleError(422, f"资产 {aid} 没有物理部件")
        part = next((p for p in parts if isinstance(p, dict) and str(p.get("id")) == pid), None)
        if part is None:
            raise TaskRuleError(422, f"partId={pid} 不属于设备 {aid}")
        part_name = str(part.get("partName") or pid)
        if uid:
            if uid == pid:
                if multi_medium_decision(part) is not True or not isinstance(part.get("secondarySurface"), dict):
                    raise TaskRuleError(422, f"{uid} 不是多介质拆分部件，请直接按部件挂载")
                target_units = [pid]
                label = primary_surface_label(part)
                member = {
                    **base_member, "memberKind": "part", "kind": "part", "partId": pid,
                    "conditionUnitId": pid, "partName": part_name, "tag": pid,
                    "name": f"{asset.get('short') or asset.get('name') or aid} · {part_name} · {label}",
                    "scopeSide": str(part.get("side") or "").strip() or None,
                    "scopeStatus": "primary_surface", "scopeLabel": label,
                    "material": str(part.get("material") or base_member["material"]),
                    "temp": str((part.get("conditionReview") or {}).get("values", {}).get("operatingTemperatureC") or base_member["temp"]),
                }
            else:
                unit = all_condition_units(state).get(uid)
                if unit is None:
                    raise TaskRuleError(422, f"第二接触面 {uid} 不存在或未启用")
                if (not is_secondary_surface(unit) or owner_part_id(unit) != pid
                        or str(unit.get("parentPartId") or owner_part_id(unit)) != pid):
                    raise TaskRuleError(422, f"{uid} 不是部件 {pid} 的启用中第二接触面")
                if str(asset.get("id")) != aid:
                    raise TaskRuleError(422, "第二接触面与资产不匹配")
                target_units = [uid]
                label = unit_surface_label(unit)
                member = {
                    **base_member, "memberKind": "surface", "kind": "surface", "partId": pid,
                    "conditionUnitId": uid, "partName": part_name, "tag": uid,
                    "name": f"{asset.get('short') or asset.get('name') or aid} · {part_name} · {label}",
                    "scopeSide": str(unit.get("side") or "").strip() or None,
                    "scopeStatus": "second_surface", "scopeLabel": label,
                    "material": str(part.get("material") or base_member["material"]),
                    "temp": str((unit.get("conditionReview") or part.get("conditionReview") or {}).get("values", {}).get("operatingTemperatureC") or base_member["temp"]),
                }
        else:
            active = active_surfaces_for_part(part)
            target_units = [str(s.get("id")) for s in active if isinstance(s, dict) and s.get("id")]
            member = {
                **base_member, "memberKind": "part", "kind": "part", "partId": pid,
                "partName": part_name, "tag": pid,
                "name": f"{asset.get('short') or asset.get('name') or aid} · {part_name}",
                "scopeSide": None, "scopeStatus": "all_surfaces", "scopeLabel": "全部接触面",
                "material": str(part.get("material") or base_member["material"]),
                "temp": str((part.get("conditionReview") or {}).get("values", {}).get("operatingTemperatureC") or base_member["temp"]),
            }
    elif asset.get("isPipe"):
        target_units = asset_unit_ids(asset)
        member = {
            **base_member, "memberKind": "pipe", "kind": "pipe", "tag": aid,
            "name": str(asset.get("short") or asset.get("name") or aid),
        }
    else:
        target_units = asset_unit_ids(asset)
        if not target_units:
            raise TaskRuleError(422, f"资产 {aid} 没有可挂载的核认单元")
        member = {
            **base_member, "memberKind": "asset", "kind": "asset", "tag": aid,
            "name": str(asset.get("short") or asset.get("name") or aid),
            "scopeStatus": "all_surfaces" if parts else None,
            "scopeLabel": "全部接触面" if parts else "",
            "partName": "",
        }
        if not parts:
            member.pop("scopeStatus", None) if member.get("scopeStatus") is None else None

    if not target_units:
        raise TaskRuleError(422, f"资产 {aid} 没有可挂载的核认单元")
    covered = set(loop_condition_units(state, loop))
    if all(str(unit_id) in covered for unit_id in target_units):
        raise TaskRuleError(409, "目标核认单元已被当前回路全部覆盖，无需重复挂载")
    loop.setdefault("members", []).append(member)
    derive_loop_ids(state)
    recompute_loop_metadata(loop)
    loop["modified"] = f"{date.today().isoformat()} 新增回路成员"
    return {"member": member}


def update_task_due_date(
    state: dict[str, Any] | None,
    loop: dict[str, Any],
    task_id: str,
    new_date: str,
    actor: str = ENGINEER,
    method: str | None = None,
) -> dict[str, Any]:
    """人工改期：仅待确认两类任务；严格 ISO 日历日期；相同日期 no-op；固定服务端工程师。"""
    _ = state
    actor = _fixed_actor(actor)
    task = next((t for t in loop.get("tasks", []) if isinstance(t, dict) and t.get("id") == task_id), None)
    if task is None:
        raise TaskRuleError(404, f"Task {task_id} not found")
    normalized = _parse_strict_iso_date(new_date)
    if normalized is None:
        raise TaskRuleError(422, "dueDate 缺失或不是合法日历日期（YYYY-MM-DD）")
    if task.get("status") != "待确认":
        raise TaskRuleError(409, "仅「待确认」任务可由人工改期；确认后已锁定（IOW 自动提前除外）")
    old_due = task.get("dueDate")
    date_changed = not (isinstance(old_due, str) and old_due.strip() == normalized)
    method_changed = False
    new_method = None
    if method is not None:
        if normalize_task_type(task) != TASK_TYPE_THICKNESS:
            raise TaskRuleError(409, "数据核实任务只能调整到期日，不能修改测厚方式")
        new_method = str(method).strip()
        if not new_method or len(new_method) > 64:
            raise TaskRuleError(422, "method 必须为去除首尾空白后 1–64 字符")
        method_changed = new_method != str(task.get("method") or "").strip()
    if not date_changed and not method_changed:
        return {"ok": True, "task": task, "changed": False, "methodChanged": False, "history": None}
    entry = None
    if date_changed:
        entry = _iow_history_entry(
            old_due if isinstance(old_due, str) else ("" if old_due is None else str(old_due)),
            normalized,
            source="人工改期",
            changed_by=actor,
            reason="工程师自定义检验日期",
            advanced_days=None,
            iow_id=None,
            iow_status=None,
            changed_at=now_iso(),
        )
        task["dueDate"] = normalized
        _append_due_history(task, entry)
    if method_changed:
        task["method"] = new_method
    return {"ok": True, "task": task, "changed": True, "methodChanged": method_changed, "history": entry}
