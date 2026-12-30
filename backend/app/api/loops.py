"""多回路腐蚀管理、设备建档、Excel 导入、IOW 与检验任务闭环 API。"""
from __future__ import annotations

import copy
from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from ..db.seed import load_seed_state
from ..db.workspace_uow import WorkspaceUnitOfWork
from .deps import get_workspace_read, get_workspace_write

from ..condition_review import (
    ENGINEER,
    ConditionReviewError,
    effective_recognition_material,
    find_condition_unit,
    is_recognition_valid,
    new_condition_review,
    validate_and_save_review,
)
from ..condition_scope import (
    all_condition_units,
    asset_unit_ids,
    find_unit,
    loop_condition_units,
    resolve_condition_units,
    resolve_cml_unit,
    task_condition_unit_resolution,
)
from ..contact_surfaces import (
    ELIGIBLE_PART_NAMES,
    active_surfaces_for_part,
    attach_multi_medium_clues,
    is_secondary_surface,
    multi_medium_decision,
    multi_medium_gate_detail,
    owner_part_id,
    physical_owner_part,
    secondary_surface_id,
    unit_surface_label,
)
from ..importer import (
    _derive_loop_ids,
    _insulated_flag,
    _normalize_medium,
    _unique_number,
    build_secondary_surface,
    import_excel_bytes,
)
from ..mechanism_catalog import CATEGORIES, MECHANISM_ALIASES, MECHANISMS, STANDARD, same_mechanism
from ..recognition_adapter import (
    RecognitionGateError,
    adjudicate_component_mechanism,
    effective_mechanism_names,
    persist_component_recognition,
    previous_recognition_items,
    recognize_component_mechanisms,
    recognize_loop_mechanisms,
)
from ..schemas import (
    ConditionReviewPayload,
    IOWCreatePayload,
    IOWValueUpdate,
    IOWWeeklyEvaluatePayload,
    LoopCreatePayload,
    LoopMemberAttachBatchPayload,
    LoopMemberAttachPayload,
    LoopMemberCreatePayload,
    LoopNarrativeUpdate,
    MechanismAdjudicatePayload,
    MultiMediumReviewPayload,
    RecognizeApplyPayload,
    TaskClosePayload,
    TaskCreatePayload,
    TaskDismissPayload,
    TaskDueDatePayload,
)
from ..side_model import canonical_asset_id
from ..temperature_value import parse_temperature_prefill
from ..store import (
    ConditionGateError,
    TaskRuleError,
    _next_task_id,
    apply_iow_evaluation,
    apply_iow_weekly_evaluation,
    attach_existing_member,
    close_task_and_writeback,
    convert_iow_warning_to_task,
    evaluate_iow_status,
    ensure_adjudication_thickness_task,
    latest_return,
    next_ech_id,
    normalize_task_type,
    now_iso,
    recompute_loop_metadata,
    build_loop_summary,
    submit_data_verification_return,
    submit_thickness_return,
    task_view,
    update_task_due_date,
)
from ..workspace_compat import LegacyWorkspaceError

router = APIRouter(tags=["loops"])


def _get_loop_or_404(state: dict[str, Any], loop_id: str) -> dict[str, Any]:
    loop = state.get("loops", {}).get(loop_id)
    if not loop:
        raise HTTPException(status_code=404, detail=f"Loop {loop_id} not found")
    return loop


def _rule_http(exc: Exception) -> HTTPException:
    code = getattr(exc, "status_code", 422)
    detail = getattr(exc, "detail", str(exc))
    return HTTPException(status_code=int(code), detail=detail)


def _pending_unit_labels(state: dict[str, Any], unit_ids: list[str]) -> list[str]:
    units = all_condition_units(state)
    labels: list[str] = []
    for uid in unit_ids:
        unit = units.get(uid)
        if unit is None:
            continue
        review = unit.get("conditionReview")
        if not isinstance(review, dict) or review.get("status") != "已确认":
            name = unit_surface_label(unit) or unit.get("name") or unit.get("short") or uid
            labels.append(f"{name}({uid})")
    return labels


def _physical_owner_part(asset: dict[str, Any], unit: dict[str, Any] | None) -> dict[str, Any] | None:
    return physical_owner_part(asset, unit)


def _multi_medium_gate_detail(asset: dict[str, Any], unit: dict[str, Any] | None) -> str | None:
    return multi_medium_gate_detail(asset, unit)


def _loop_multi_medium_gate_detail(state: dict[str, Any], unit_ids: list[str]) -> str | None:
    for unit_id in unit_ids:
        asset, part = find_unit(state, unit_id)
        if asset is None or part is None:
            continue
        detail = _multi_medium_gate_detail(asset, part)
        if detail:
            return detail
    return None


OPEN_TASK_STATUSES = frozenset({"待确认", "在期", "超期"})


def _secondary_surface_has_data(surface: dict[str, Any]) -> bool:
    for key in ("recognizedMechanisms", "effectiveMechanisms", "recognition", "sourceConflict"):
        if surface.get(key):
            return True
    review = surface.get("conditionReview")
    if isinstance(review, dict):
        if review.get("status") == "已确认" or review.get("confirmedBy") or review.get("confirmedAt"):
            return True
        try:
            if int(review.get("revision") or 0) > 0:
                return True
        except (TypeError, ValueError):
            pass
        values = review.get("values")
        if isinstance(values, dict):
            for value in values.values():
                if value is not None and value != "" and value != [] and value != {}:
                    return True
    return False


def _open_tasks_targeting(state: dict[str, Any], unit_id: str) -> list[dict[str, str]]:
    hits: list[dict[str, str]] = []
    for loop_id, loop in (state.get("loops") or {}).items():
        if not isinstance(loop, dict):
            continue
        for task in loop.get("tasks", []) or []:
            if not isinstance(task, dict) or task.get("status") not in OPEN_TASK_STATUSES:
                continue
            resolution = task_condition_unit_resolution(state, task)
            # 即使同一 OPEN 任务还带未知/失效目标导致 ok=false，只要解析结果仍明确
            # 含该第二面，就不得停用，避免留下无法解析的在办任务。
            if unit_id in (resolution.get("unitIds") or []):
                hits.append({"loopId": str(loop_id), "taskId": str(task.get("id") or "")})
    return hits


def _loop_response_view(loop: dict[str, Any]) -> dict[str, Any]:
    """响应中的派生视图：任务附带 taskType 默认值与 latestReturn（不写回状态）。"""
    view = copy.deepcopy(loop)
    for task in view.get("tasks", []) or []:
        if isinstance(task, dict):
            task["taskType"] = normalize_task_type(task)
            task["latestReturn"] = latest_return(task)
    return view


def _manual_member_prefill(payload: LoopMemberCreatePayload) -> dict[str, Any]:
    """手工新增成员只使用请求显式提供的有效字段，缺失一律 null。"""
    fields = getattr(payload, "model_fields_set", set())
    material = None
    if "material" in fields and isinstance(payload.material, str) and payload.material.strip():
        material = payload.material.strip()
    medium = _normalize_medium(payload.medium) if "medium" in fields else None
    temp = parse_temperature_prefill(payload.temp) if "temp" in fields else None
    pressure = _unique_number(payload.workP) if "workP" in fields else None
    ca = _unique_number(payload.ca) if "ca" in fields else None
    if ca is not None and ca < 0:
        ca = None
    life = _unique_number(payload.designLifeYears) if "designLifeYears" in fields else None
    if life is not None and life <= 0:
        life = None
    insulated = _insulated_flag(payload.insulation) if "insulation" in fields else None
    pwht = payload.pwht if ("pwht" in fields and isinstance(payload.pwht, bool)) else None
    return {
        "material": material,
        "medium": medium,
        "operatingTemperatureC": temp,
        "operatingPressureMpa": pressure,
        "insulated": insulated,
        "pwht": pwht,
        "corrosionAllowanceMm": ca,
        "designLifeYears": life,
        "sourceText": {
            "insulation": payload.insulation.strip() if "insulation" in fields and isinstance(payload.insulation, str) else "",
            "temperatureRaw": payload.temp.strip() if "temp" in fields and isinstance(payload.temp, str) else "",
        },
    }


@router.get("/bootstrap", summary="获取工作区全量实时状态")
def bootstrap_workspace(
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_read),
) -> dict[str, Any]:
    loops_dict = workspace.state.get("loops", {})
    for lp in loops_dict.values():
        recompute_loop_metadata(lp)
    return {
        "loops": [build_loop_summary(lp) for lp in loops_dict.values()],
        "loopDataMap": {lid: _loop_response_view(lp) for lid, lp in loops_dict.items()},
        "equipment": attach_multi_medium_clues(workspace.state.get("equipment", [])),
        "cmls": workspace.state.get("cmls", []),
        "echs": workspace.state.get("echs", []),
        "mechanisms": workspace.load_mechanisms(),
        "mechanismMeta": {"standard": STANDARD, "categories": CATEGORIES, "aliases": MECHANISM_ALIASES},
    }


@router.get("/mechanisms", summary="GB/T 30579-2022 第 5 章腐蚀减薄标准字典")
def list_mechanisms(
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_read),
) -> dict[str, Any]:
    return {
        "standard": STANDARD,
        "categories": CATEGORIES,
        "aliases": MECHANISM_ALIASES,
        "mechanisms": workspace.load_mechanisms(),
    }


@router.post("/workspace/reset-empty", summary="清空工作区（用于验证冷启动）")
def reset_empty(
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_write),
) -> dict[str, Any]:
    workspace.state["loops"] = {}
    workspace.state["equipment"] = []
    workspace.state["cmls"] = []
    workspace.state["echs"] = []
    workspace.commit()
    return {"ok": True}


@router.post("/workspace/reset-seed", summary="恢复 C005 初始台账数据")
def reset_seed(
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_write),
) -> dict[str, Any]:
    fresh = load_seed_state()
    for loop in fresh.get("loops", {}).values():
        recompute_loop_metadata(loop)
    workspace.state.clear()
    workspace.state.update(fresh)
    workspace.commit()
    return {"ok": True, "loops": len(workspace.state.get("loops", {}))}


@router.post("/import/excel", summary="导入设备与管道 Excel 台账")
async def import_excel(
    file: UploadFile = File(...),
    loop_id: str = Form(default=""),
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_write),
) -> dict[str, Any]:
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="上传文件为空")
    try:
        result = import_excel_bytes(raw, target_loop_id=loop_id, state=workspace.state, persist=False)
    except LegacyWorkspaceError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Excel 解析失败: {exc}") from exc
    workspace.commit()
    return result


@router.get("/loops", summary="腐蚀回路清单")
def list_loops(
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_read),
) -> list[dict[str, Any]]:
    return [build_loop_summary(lp) for lp in workspace.state.get("loops", {}).values()]


@router.post("/loops", summary="新建腐蚀回路")
def create_loop(
    payload: LoopCreatePayload,
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_write),
) -> dict[str, Any]:
    lid = payload.id.strip().upper()
    if not lid:
        raise HTTPException(status_code=400, detail="回路编号不能为空")
    loops = workspace.state.setdefault("loops", {})
    if lid in loops:
        raise HTTPException(status_code=409, detail=f"回路 {lid} 已存在")

    mechs = [m.strip() for m in payload.mechanisms if m.strip()]
    loop_obj = {
        "id": lid,
        "seq": payload.seq.strip() or f"MANUAL-{lid}-2026",
        "name": payload.name.strip() or lid,
        "plant": payload.plant.strip() or "宁波造气装置",
        "process": payload.process.strip() or "气化工序",
        "description": payload.description.strip(),
        "processDesc": payload.processDesc.strip(),
        "corrosion": payload.corrosion.strip(),
        "material": payload.material.strip() or "碳钢 / 不锈钢",
        "source": "手工新建台账",
        "members": [],
        "iows": [],
        "tasks": [],
        "mechanisms": mechs,
        "effective": date.today().isoformat(),
        "modified": f"{date.today().isoformat()} 手工新建",
        "ledger": True,
    }
    recompute_loop_metadata(loop_obj)
    loops[lid] = loop_obj
    workspace.commit()
    return {"ok": True, "loop": loop_obj, "summary": build_loop_summary(loop_obj)}


@router.get("/loops/{loop_id}", summary="腐蚀回路详情")
def get_loop(
    loop_id: str,
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_read),
) -> dict[str, Any]:
    return _loop_response_view(_get_loop_or_404(workspace.state, loop_id))


@router.patch("/loops/{loop_id}/narrative", summary="更新回路/工艺/腐蚀描述")
def update_narrative(
    loop_id: str,
    payload: LoopNarrativeUpdate,
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_write),
) -> dict[str, Any]:
    loop = _get_loop_or_404(workspace.state, loop_id)
    key = "processDesc" if payload.field == "process" else payload.field
    loop[key] = payload.value
    loop["modified"] = f"{date.today().isoformat()} 描述更新"
    workspace.commit()
    return {"ok": True, "field": payload.field, "value": payload.value}


@router.post("/loops/{loop_id}/members", summary="为回路新增设备或管线成员")
def add_member(
    loop_id: str,
    payload: LoopMemberCreatePayload,
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_write),
) -> dict[str, Any]:
    state = workspace.state
    loop = _get_loop_or_404(state, loop_id)
    raw_tag = payload.tag.strip()
    if not raw_tag:
        raise HTTPException(status_code=400, detail="设备/管道位号不能为空")

    eq_list = state.setdefault("equipment", [])
    # 非管道：所有设备位号只剥尾部管程/壳程。既有主档优先精确命中，其次规范 ID。
    canonical = canonical_asset_id({"设备位号": raw_tag}) if not payload.isPipe else raw_tag
    existing_asset = next(
        (e for e in eq_list if e.get("id") in {raw_tag, canonical}), None
    )
    members = loop.setdefault("members", [])
    loop["members"] = members

    def _remember_manual(member: dict[str, Any]) -> None:
        existing_member = next((m for m in members if m.get("tag") == member["tag"]), None)
        if existing_member is None:
            members.append(member)

    def _finalize() -> dict[str, Any]:
        _derive_loop_ids(state)
        recompute_loop_metadata(loop)
        loop["modified"] = f"{date.today().isoformat()} 新增成员"
        workspace.commit()
        return {"ok": True, "loop": loop}

    # ---- 已有带部件设备的严格部件级契约：验证在任何写入之前完成。
    if existing_asset is not None and not existing_asset.get("isPipe"):
        asset_parts = [p for p in existing_asset.get("parts", []) or [] if isinstance(p, dict) and p.get("id")]
        if asset_parts:
            asset_id = str(existing_asset["id"])
            options = "；".join(
                f"{p['id']}（scopeSides: {'/'.join(p.get('scopeSides') or []) or '无'}）"
                for p in asset_parts
            )
            part_id = (payload.partId or "").strip()
            if not part_id:
                raise HTTPException(
                    status_code=422,
                    detail=f"设备 {asset_id} 已有部件，必须显式提供 partId；可选部件：{options}",
                )
            part = next((p for p in asset_parts if p.get("id") == part_id), None)
            if part is None:
                raise HTTPException(
                    status_code=422,
                    detail=f"partId={part_id} 不属于设备 {asset_id}；可选部件：{options}",
                )
            allowed_sides = [s for s in (part.get("scopeSides") or []) if s in ("tube", "shell")]
            raw_side = (payload.scopeSide or "").strip()
            normalized_side = {"管程": "tube", "壳程": "shell"}.get(raw_side, raw_side)
            if allowed_sides:
                if normalized_side:
                    if normalized_side not in allowed_sides:
                        raise HTTPException(
                            status_code=422,
                            detail=f"scopeSide={raw_side} 不适用于部件 {part_id}；可选侧别：{' / '.join(allowed_sides)}",
                        )
                    scope_side = normalized_side
                elif len(allowed_sides) == 1:
                    scope_side = allowed_sides[0]
                else:
                    raise HTTPException(
                        status_code=422,
                        detail=f"部件 {part_id} 有多个 scopeSides，必须提供 scopeSide；可选侧别：{' / '.join(allowed_sides)}",
                    )
            else:
                if normalized_side:
                    raise HTTPException(
                        status_code=422,
                        detail=f"scopeSide={raw_side} 不适用于部件 {part_id}；该部件 scopeSides=[]，无可选侧别",
                    )
                scope_side = None
            if scope_side:
                scope_label = {"tube": "管程", "shell": "壳程"}[scope_side]
                scope_status = "resolved"
                tag = f"{part_id}@{scope_side}"
            else:
                scope_label = ""
                scope_status = "manual_unscoped" if existing_asset.get("sideScheme") == "tube_shell" else "not_applicable"
                tag = part_id
            member = {
                "tag": tag,
                "assetId": asset_id,
                "partId": part_id,
                "partName": part.get("partName", ""),
                "memberKind": "part",
                "scopeSide": scope_side,
                "scopeLabel": scope_label,
                "scopeStatus": scope_status,
                "origin": "manual",
                "name": payload.name.strip() or f"{existing_asset.get('short') or asset_id} · {part.get('partName', '')}",
                "material": part.get("material") or payload.material.strip() or existing_asset.get("material", ""),
                "temp": payload.temp.strip() or existing_asset.get("workT", ""),
                "mech": payload.mech.strip() or "Cl-点蚀",
                "riskEval": payload.riskEval.strip() or "Ⅲ",
            }
            _remember_manual(member)
            return _finalize()

    # ---- 资产级：管道、尚无可核认部件的既有资产，或未知位号的手工建档。
    prefill = _manual_member_prefill(payload)
    if existing_asset is None:
        tag = raw_tag if payload.isPipe else canonical
        asset = {
            "id": tag,
            "short": payload.name.strip() or tag,
            "group": "工艺管道" if payload.isPipe else (payload.group.strip() or "容器类"),
            "sapType": "GC1" if payload.isPipe else "静设备",
            "material": payload.material.strip() or "20G",
            "start": date.today().isoformat(),
            "active": True,
            "status": "在役",
            "sap": "",
            "hierarchy": f"{loop.get('plant', '')} / {loop.get('process', '')}",
            "description": payload.name.strip() or tag,
            "reason": "手工建档",
            "critical": payload.riskEval or "Ⅲ",
            "hemp": True,
            "performRbi": True,
            "spare": False,
            "lastModified": f"{date.today().isoformat()} · 手工建档",
            "designP": payload.designP,
            "designT": payload.temp,
            "workP": payload.workP,
            "workT": payload.temp,
            "ca": payload.ca,
            "insulation": payload.insulation or "无",
            "medium": payload.medium or "工艺介质",
            "riskEval": payload.riskEval or "Ⅲ",
            "isPipe": payload.isPipe,
            "origin": "manual",
            "loopId": loop_id,
            "loopIds": [loop_id],
            "designLife": prefill.get("designLifeYears"),
            "pwhtSeed": prefill.get("pwht"),
            "conditionReview": new_condition_review(prefill),
            "recognizedMechanisms": [],
            "effectiveMechanisms": [],
        }
        eq_list.append(asset)
    else:
        asset = existing_asset
        tag = str(asset["id"])

    has_asset_level_unit = asset_unit_ids(asset) == [tag]
    if has_asset_level_unit and "conditionReview" not in asset:
        # 仅资产自身是有效核认单元时补建资产级工况；已识别设备只认可核认部件。
        asset["conditionReview"] = new_condition_review(prefill)
        asset.pop("recognition", None)
        asset["recognizedMechanisms"] = []
        asset["effectiveMechanisms"] = []

    if payload.nominalTk is not None and has_asset_level_unit:
        cmls = state.setdefault("cmls", [])
        cml_name = f"CML-{tag}-01"
        if not any(c.get("name") == cml_name for c in cmls):
            cmls.append({
                "name": cml_name,
                "desc": f"{tag} 初始壁厚测点",
                "type": "壁厚",
                "drain": "",
                "renewal": round(max(2.0, payload.nominalTk * 0.75), 2),
                "method": "超声测厚",
                "measuredJit": "",
                "charTk": payload.nominalTk,
                "position": "直管段" if payload.isPipe else "筒体",
                "maxCr": 0.10,
                "lastDate": date.today().isoformat(),
                "lastValue": payload.nominalTk,
                "drawing": loop.get("seq") or loop_id,
                "evaRow": 1,
                "evaCol": len(cmls) + 1,
                "status": "已测量",
                "assetId": tag,
                "conditionUnitId": tag,
            })

    if asset.get("isPipe"):
        member = {
            "tag": tag,
            "assetId": tag,
            "partId": "",
            "partName": "",
            "memberKind": "pipe",
            "scopeSide": None,
            "scopeLabel": "",
            "scopeStatus": "not_applicable",
            "origin": "manual",
            "name": payload.name.strip() or asset.get("short") or tag,
            "material": payload.material.strip() or asset.get("material", ""),
            "temp": payload.temp.strip() or asset.get("workT", ""),
            "mech": payload.mech.strip() or "Cl-点蚀",
            "riskEval": payload.riskEval.strip() or "Ⅲ",
        }
    else:
        member = {
            "tag": tag,
            "assetId": tag,
            "partId": "",
            "partName": "",
            "memberKind": "asset",
            "scopeSide": None,
            "scopeLabel": "",
            "scopeStatus": "manual_unscoped",
            "origin": "manual",
            "name": payload.name.strip() or asset.get("short") or tag,
            "material": payload.material.strip() or asset.get("material", ""),
            "temp": payload.temp.strip() or asset.get("workT", ""),
            "mech": payload.mech.strip() or "Cl-点蚀",
            "riskEval": payload.riskEval.strip() or "Ⅲ",
        }
    _remember_manual(member)
    return _finalize()


@router.post("/loops/{loop_id}/iows", summary="新增 IOW 完整性操作窗口")
def add_iow(
    loop_id: str,
    payload: IOWCreatePayload,
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_write),
) -> dict[str, Any]:
    loop = _get_loop_or_404(workspace.state, loop_id)
    iows = loop.setdefault("iows", [])
    iow_id = f"IOW-{loop_id}-{len(iows) + 1:02d}"
    st = evaluate_iow_status(payload.value, payload.tMin, payload.tMax, payload.iMin, payload.iMax)
    iow = {
        "id": iow_id,
        "variable": payload.variable.strip(),
        "unit": payload.unit.strip(),
        "tag": payload.tag.strip(),
        "value": payload.value.strip(),
        "tMin": payload.tMin.strip(),
        "tMax": payload.tMax.strip(),
        "iMin": payload.iMin.strip(),
        "iMax": payload.iMax.strip(),
        "exceedCount": 1 if st in ("偏离", "越界") else 0,
        "cumHours": "0 小时",
        "status": st,
        "linkedDms": payload.linkedDms,
    }
    iows.append(iow)
    workspace.commit()
    return {"ok": True, "iow": iow}


@router.post("/loops/{loop_id}/iows/{iow_id}/evaluate", summary="更新 PI 值并触发 IOW 检验频次调整或建议任务")
def evaluate_iow(
    loop_id: str,
    iow_id: str,
    payload: IOWValueUpdate,
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_write),
) -> dict[str, Any]:
    loop = _get_loop_or_404(workspace.state, loop_id)
    iow = next((i for i in loop.get("iows", []) if i.get("id") == iow_id), None)
    if not iow:
        raise HTTPException(status_code=404, detail=f"IOW {iow_id} not found")
    try:
        result = apply_iow_evaluation(loop, iow_id, payload.value, state=workspace.state)
    except TaskRuleError as exc:
        raise _rule_http(exc) from exc
    workspace.commit()
    return {"ok": True, **result}


@router.post(
    "/loops/{loop_id}/iows/{iow_id}/evaluate-weekly",
    summary="按近 4 个完整自然周执行 IOW A1/A2/B1 规则评估（幂等 + A 覆盖 B）",
)
def evaluate_iow_weekly(
    loop_id: str,
    iow_id: str,
    payload: IOWWeeklyEvaluatePayload,
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_write),
) -> dict[str, Any]:
    loop = _get_loop_or_404(workspace.state, loop_id)
    iow = next((i for i in loop.get("iows", []) if isinstance(i, dict) and i.get("id") == iow_id), None)
    if not iow:
        raise HTTPException(status_code=404, detail=f"IOW {iow_id} not found")
    limits = {
        k: v
        for k, v in (
            ("tMin", payload.tMin),
            ("tMax", payload.tMax),
            ("iMin", payload.iMin),
            ("iMax", payload.iMax),
        )
        if v is not None
    }
    weekly_dicts = [w.model_dump(exclude_none=True) for w in payload.weeklySeries]
    try:
        result = apply_iow_weekly_evaluation(
            loop,
            iow_id,
            weekly_dicts,
            state=workspace.state,
            limits=limits or None,
        )
    except TaskRuleError as exc:
        raise _rule_http(exc) from exc
    workspace.commit()
    return {"ok": True, **result}


@router.get("/loops/{loop_id}/iows/warnings", summary="查询回路下全部 IOW B1 预警记录")
def list_iow_warnings(
    loop_id: str,
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_read),
) -> dict[str, Any]:
    loop = _get_loop_or_404(workspace.state, loop_id)
    warnings: list[dict[str, Any]] = []
    for iow in loop.get("iows", []) or []:
        if not isinstance(iow, dict):
            continue
        for w in iow.get("warnings") or []:
            if isinstance(w, dict):
                warnings.append(w)
    return {"ok": True, "loopId": loop_id, "warnings": warnings}


@router.post(
    "/loops/{loop_id}/iows/{iow_id}/warnings/{warning_id}/convert",
    summary="将 ACTIVE 状态的 B1 预警人工转化为待审批检验任务",
)
def convert_iow_warning(
    loop_id: str,
    iow_id: str,
    warning_id: str,
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_write),
) -> dict[str, Any]:
    loop = _get_loop_or_404(workspace.state, loop_id)
    iow = next((i for i in loop.get("iows", []) if isinstance(i, dict) and i.get("id") == iow_id), None)
    if not iow:
        raise HTTPException(status_code=404, detail=f"IOW {iow_id} not found")
    try:
        result = convert_iow_warning_to_task(loop, iow_id, warning_id, state=workspace.state)
    except ValueError as exc:
        if isinstance(exc, TaskRuleError):
            raise _rule_http(exc) from exc
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    workspace.commit()
    return {"ok": True, **result}


@router.post("/loops/{loop_id}/members/attach", summary="从当前设备清单挂载回路成员")
def attach_member(
    loop_id: str,
    payload: LoopMemberAttachPayload,
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_write),
) -> dict[str, Any]:
    loop = _get_loop_or_404(workspace.state, loop_id)
    try:
        result = attach_existing_member(
            workspace.state, loop, asset_id=payload.assetId,
            part_id=payload.partId, condition_unit_id=payload.conditionUnitId,
        )
    except TaskRuleError as exc:
        raise _rule_http(exc) from exc
    workspace.commit()
    return {"ok": True, "member": result["member"], "loop": loop}


@router.post("/loops/{loop_id}/members/attach-batch", summary="从当前设备清单批量原子挂载回路成员")
def attach_members_batch(
    loop_id: str,
    payload: LoopMemberAttachBatchPayload,
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_write),
) -> dict[str, Any]:
    state = workspace.state
    loop = _get_loop_or_404(state, loop_id)
    loop_snapshot = copy.deepcopy(loop)
    eq_loop_snapshot = [
        (e, copy.deepcopy(e.get("loopIds")), e.get("loopId"), "loopIds" in e, "loopId" in e)
        for e in (state.get("equipment") or [])
        if isinstance(e, dict)
    ]
    attached: list[dict[str, Any]] = []
    try:
        for item in payload.items:
            result = attach_existing_member(
                state,
                loop,
                asset_id=item.assetId,
                part_id=item.partId,
                condition_unit_id=item.conditionUnitId,
            )
            attached.append(result["member"])
    except TaskRuleError as exc:
        loop.clear()
        loop.update(loop_snapshot)
        for eq, old_ids, old_id, had_ids, had_id in eq_loop_snapshot:
            if had_ids:
                eq["loopIds"] = old_ids
            else:
                eq.pop("loopIds", None)
            if had_id:
                eq["loopId"] = old_id
            else:
                eq.pop("loopId", None)
        raise _rule_http(exc) from exc
    workspace.commit()
    return {"ok": True, "members": attached, "count": len(attached), "loop": loop}


@router.post("/loops/{loop_id}/tasks", summary="新建检验任务（默认待确认或直接待执行）")
def create_task(
    loop_id: str,
    payload: TaskCreatePayload,
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_write),
) -> dict[str, Any]:
    state = workspace.state
    loop = _get_loop_or_404(state, loop_id)
    tasks = loop.get("tasks") if isinstance(loop.get("tasks"), list) else []
    resolution = resolve_condition_units(
        state,
        unitIds=payload.conditionUnitIds,
        assetIds=payload.assetIds,
        componentTags=payload.componentTags,
    )
    if not resolution.get("ok"):
        unresolved = "、".join(resolution.get("unresolved") or []) or "空目标"
        raise HTTPException(status_code=422, detail=f"任务目标核认单元无法解析：{unresolved}")
    unit_ids = list(resolution["unitIds"])
    pending = _pending_unit_labels(state, unit_ids)
    if pending:
        raise HTTPException(
            status_code=409,
            detail="以下核认单元工况待确定，请先核认后再创建任务：" + "、".join(pending),
        )
    units_map = all_condition_units(state)

    def _unit_label(uid: str) -> str:
        asset, part = find_unit(state, uid)
        unit = part if part is not None else asset
        name = unit_surface_label(unit) if isinstance(unit, dict) else ""
        return f"{name}({uid})" if name and name != uid else (name or uid)

    effective_by_unit: dict[str, list[str]] = {}
    missing_effective: list[str] = []
    for uid in unit_ids:
        unit = units_map.get(uid)
        recipes: list[str] = []
        if isinstance(unit, dict) and is_recognition_valid(unit):
            recognition = unit.get("recognition") if isinstance(unit.get("recognition"), dict) else {}
            recipes = effective_mechanism_names(recognition.get("mechanisms"))
        effective_by_unit[uid] = recipes
        if not recipes:
            missing_effective.append(uid)
    if missing_effective:
        raise HTTPException(
            status_code=409,
            detail="以下核认单元尚无人工核认的生效机理（需人工核认为确定/疑似）："
            + "、".join(_unit_label(uid) for uid in missing_effective),
        )
    requested_dm = payload.dm.strip()
    if not requested_dm:
        raise HTTPException(
            status_code=422,
            detail="损伤机理不能为空；请选择目标核认单元共同的人工生效机理",
        )
    not_effective = [
        uid for uid in unit_ids
        if not any(same_mechanism(requested_dm, name) for name in effective_by_unit.get(uid, []))
    ]
    if not_effective:
        candidates = "；".join(
            f"{_unit_label(uid)}：{'、'.join(effective_by_unit[uid])}" for uid in unit_ids
        )
        raise HTTPException(
            status_code=422,
            detail=f"损伤机理 {requested_dm} 不属于目标核认单元的人工生效机理："
            + "、".join(_unit_label(uid) for uid in not_effective)
            + f"（各目标生效机理：{candidates}）",
        )
    asset_ids: list[str] = []
    for uid in unit_ids:
        asset, _part = find_unit(state, uid)
        if asset is not None and str(asset.get("id")) not in asset_ids:
            asset_ids.append(str(asset.get("id")))
    tid = _next_task_id(loop)
    due_date = payload.dueDate.strip() or "2026-12-31"
    task = {
        "id": tid,
        "loopId": loop_id,
        "taskType": "测厚任务",
        "conditionUnitIds": unit_ids,
        "assetIds": asset_ids or list(payload.assetIds),
        "componentTags": payload.componentTags or unit_ids,
        "dm": payload.dm.strip(),
        "desc": payload.desc.strip(),
        "method": payload.method.strip() or "超声测厚",
        "interval": payload.interval.strip() or "每1次大修",
        "dueDate": due_date,
        "doneDate": "",
        "ech": "",
        "status": payload.status,
        "triggerType": "人工创建",
        "returns": [],
        "dueDateHistory": [],
        "triggerEvidence": [{
            "type": "人工创建",
            "summary": "工程师在检验计划中手工创建检验任务",
            "detectedAt": now_iso(),
            "snapshot": {
                "status": payload.status,
                "dueDate": due_date,
                "conditionUnitIds": list(unit_ids),
            },
        }],
    }
    if not isinstance(loop.get("tasks"), list):
        loop["tasks"] = tasks
    tasks.append(task)
    recompute_loop_metadata(loop)
    workspace.commit()
    return {"ok": True, "task": task_view(task)}


@router.post("/loops/{loop_id}/tasks/{task_id}/confirm", summary="人工确认建议检验任务")
def confirm_task(
    loop_id: str,
    task_id: str,
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_write),
) -> dict[str, Any]:
    loop = _get_loop_or_404(workspace.state, loop_id)
    task = next((t for t in loop.get("tasks", []) if t.get("id") == task_id), None)
    if not task:
        raise HTTPException(status_code=404, detail=f"Task {task_id} not found")
    if task.get("status") != "待确认":
        raise HTTPException(status_code=409, detail="仅「待确认」任务可确认为在期")
    task["status"] = "在期"
    recompute_loop_metadata(loop)
    workspace.commit()
    return {"ok": True, "task": task_view(task)}


@router.post("/loops/{loop_id}/tasks/{task_id}/dismiss", summary="驳回误报的待确认任务并归档")
def dismiss_task(
    loop_id: str,
    task_id: str,
    payload: TaskDismissPayload | None = None,
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_write),
) -> dict[str, Any]:
    loop = _get_loop_or_404(workspace.state, loop_id)
    task = next((t for t in loop.get("tasks", []) if t.get("id") == task_id), None)
    if not task:
        raise HTTPException(status_code=404, detail=f"Task {task_id} not found")
    if task.get("status") != "待确认":
        raise HTTPException(status_code=409, detail="仅「待确认」任务可驳回误报并归档")
    task["status"] = "已驳回"
    task["archived"] = True
    task["dismissedAt"] = now_iso()
    task["dismissReason"] = (payload.reason.strip() if payload and payload.reason.strip() else "工程师复核判定为误报")
    recompute_loop_metadata(loop)
    workspace.commit()
    return {"ok": True, "task": task_view(task)}


@router.post("/loops/{loop_id}/tasks/{task_id}/close", summary="回传检验结果、生成 eCH 并回写 CML")
def close_task(
    loop_id: str,
    task_id: str,
    payload: TaskClosePayload,
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_write),
) -> dict[str, Any]:
    state = workspace.state
    loop = _get_loop_or_404(state, loop_id)
    task = next((t for t in loop.get("tasks", []) if t.get("id") == task_id), None)
    if not task:
        raise HTTPException(status_code=404, detail=f"Task {task_id} not found")
    try:
        if normalize_task_type(task) == "数据核实任务":
            result = submit_data_verification_return(state, loop, task, payload)
            workspace.commit()
            result["task"] = task_view(result["task"])
            return result
        result = submit_thickness_return(state, loop, task, payload)
    except TaskRuleError as exc:
        raise _rule_http(exc) from exc
    workspace.commit()
    result["task"] = task_view(result["task"])
    result["dataVerificationTasks"] = [
        task_view(t) if isinstance(t, dict) else t for t in result.get("dataVerificationTasks", [])
    ]
    return result


@router.patch("/loops/{loop_id}/tasks/{task_id}/due-date", summary="人工修改待确认任务到期日")
def patch_task_due_date(
    loop_id: str,
    task_id: str,
    payload: TaskDueDatePayload,
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_write),
) -> dict[str, Any]:
    state = workspace.state
    loop = _get_loop_or_404(state, loop_id)
    try:
        result = update_task_due_date(state, loop, task_id, payload.dueDate, method=payload.method)
    except TaskRuleError as exc:
        raise _rule_http(exc) from exc
    workspace.commit()
    task = result["task"]
    return {
        "ok": True,
        "task": task_view(task),
        "changed": result.get("changed", False),
        "methodChanged": result.get("methodChanged", False),
        "history": result.get("history"),
        "dueDateHistory": list(task.get("dueDateHistory") or []),
    }


def _verdict_for(status: str, missing: list[Any]) -> str:
    if status in ("strong_match", "match") and not missing:
        return "推荐采纳"
    if status in ("strong_match", "match") and missing:
        return "初步命中，缺项待确认"
    return "无法确定，待确认"


@router.post("/loops/{loop_id}/recognize-mechanisms", summary="基于设备工况智能识别第5章29种腐蚀减薄机理")
def recognize_mechanisms_for_loop(
    loop_id: str,
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_write),
) -> dict[str, Any]:
    """回路级识别 = 整回路核认门禁 + 逐单元同一识别服务批处理（写入同一 recognition）。"""
    state = workspace.state
    loop = _get_loop_or_404(state, loop_id)
    unit_ids = loop_condition_units(state, loop)
    gate_detail = _loop_multi_medium_gate_detail(state, unit_ids)
    if gate_detail:
        raise HTTPException(status_code=409, detail=gate_detail)
    pending = _pending_unit_labels(state, unit_ids)
    if pending:
        raise HTTPException(
            status_code=409,
            detail="以下核认单元工况待确定，请先核认工况后再运行回路级识别：" + "、".join(pending),
        )
    rank = {"strong_match": 4, "match": 3, "possible": 2, "weak_match": 1, "watch": 1}
    catalog_by_code = {m["code"]: m for m in MECHANISMS}
    agg: dict[str, dict[str, Any]] = {}
    per_units: list[dict[str, Any]] = []
    member_results: list[dict[str, Any]] = []
    for unit_id in unit_ids:
        asset, part = find_unit(state, unit_id)
        if asset is None:
            continue
        unit = part if part is not None else asset
        review = unit.get("conditionReview") or {}
        try:
            items = persist_component_recognition(
                state, asset, part,
                values=review.get("values"),
                existing_items=previous_recognition_items(unit),
            )
        except RecognitionGateError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        unit_name = unit_surface_label(unit) or str(asset.get("short") or unit_id)
        unit_values = review.get("values") if isinstance(review.get("values"), dict) else {}
        member_material, material_role = effective_recognition_material(unit_values)
        per_units.append({
            "unitId": unit_id,
            "assetId": asset.get("id"),
            "surfaceLabel": unit_surface_label(unit),
            "recognizedMechanisms": items,
            "effectiveMechanisms": unit.get("effectiveMechanisms", []),
            "recognition": unit.get("recognition"),
        })
        member_results.append({
            "tag": unit_id,
            "name": unit_name,
            "surfaceLabel": unit_surface_label(unit),
            "material": member_material,
            "baseMaterial": unit_values.get("material", ""),
            "wettedMaterialRole": material_role,
            "hits": [
                {
                    "code": it.get("code"), "name": it.get("name"),
                    "engineStatus": it.get("engineStatus"),
                    "verdict": _verdict_for(str(it.get("engineStatus") or ""), list(it.get("missingChecks") or [])),
                    "sides": it.get("sides", []),
                    "matchedTriggers": it.get("matchedTriggers", []),
                    "missingChecks": it.get("missingChecks", []),
                }
                for it in items
            ],
        })
        for item in items:
            if item.get("origin") != "engine":
                continue
            if item.get("source") == "人工" and item.get("status") == "排除":
                continue
            code = str(item.get("code") or "")
            if not code:
                continue
            cat = catalog_by_code.get(code) or {}
            status = str(item.get("engineStatus") or "")
            verdict = _verdict_for(status, list(item.get("missingChecks") or []))
            member_info = {
                "tag": unit_id,
                "name": unit_name,
                "sides": list(item.get("sides") or []),
                "status": status,
                "verdict": verdict,
            }
            entry = agg.get(code)
            if entry is None:
                entry = {
                    "code": code,
                    "name": item.get("name") or cat.get("name", ""),
                    "category": cat.get("category", ""),
                    "recommendedNdt": item.get("recommendedNdt") or cat.get("recommendedNdt", ""),
                    "status": status,
                    "verdict": verdict,
                    "alreadyInLoop": any(
                        same_mechanism(str(item.get("name") or ""), str(m)) for m in (loop.get("mechanisms") or [])
                    ),
                    "matchedTriggers": list(item.get("matchedTriggers") or []),
                    "missingChecks": list(item.get("missingChecks") or []),
                    "contradictions": list(item.get("contradictions") or []),
                    "evidenceLevel": item.get("evidenceLevel", ""),
                    "confirmationStatus": item.get("confirmationStatus", ""),
                    "matchedMembers": [member_info],
                }
                agg[code] = entry
            else:
                if rank.get(status, 0) > rank.get(str(entry.get("status") or ""), 0):
                    entry["status"] = status
                entry["matchedTriggers"] = list(dict.fromkeys(entry["matchedTriggers"] + list(item.get("matchedTriggers") or [])))
                entry["missingChecks"] = list(dict.fromkeys(entry["missingChecks"] + list(item.get("missingChecks") or [])))
                entry["contradictions"] = list(dict.fromkeys(entry["contradictions"] + list(item.get("contradictions") or [])))
                entry["verdict"] = _verdict_for(str(entry["status"]), entry["missingChecks"])
                entry["matchedMembers"].append(member_info)
    candidates = sorted(
        agg.values(),
        key=lambda x: (x["alreadyInLoop"], -rank.get(str(x.get("status") or ""), 0), str(x.get("code") or "")),
    )
    workspace.commit()
    return {
        "ok": True,
        "loopId": loop.get("id", ""),
        "scope": "GB/T 30579-2022 第5章 腐蚀减薄（29种）",
        "memberCount": len(loop.get("members", []) or []),
        "unitCount": len(per_units),
        "units": per_units,
        "candidates": candidates,
        "memberResults": member_results,
        "note": "回路级识别已逐单元写入有效 recognition（绑定已确认工况指纹）；档案只读取各单元有效 recognition。",
    }


@router.post("/loops/{loop_id}/apply-recognized-mechanisms", summary="工程师复核采纳识别机理并回写回路台账")
def apply_recognized_mechanisms_for_loop(
    loop_id: str,
    payload: RecognizeApplyPayload,
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_write),
) -> dict[str, Any]:
    loop = _get_loop_or_404(workspace.state, loop_id)
    code_map = {m["code"]: m["name"] for m in MECHANISMS}
    declared = loop.setdefault("declaredMechanisms", list(loop.get("mechanisms") or []))
    existing = list(loop.get("mechanisms") or [])
    added: list[str] = []
    for code in payload.codes:
        name = code_map.get(code.strip())
        if not name:
            continue
        if not any(same_mechanism(name, cur) for cur in existing):
            declared.append(name)
            existing.append(name)
            added.append(name)
    recompute_loop_metadata(loop)
    if added:
        loop["modified"] = f"{date.today().isoformat()} 机理识别采纳 +{len(added)}"
    workspace.commit()
    return {
        "ok": True,
        "added": added,
        "loop": loop,
        "summary": build_loop_summary(loop),
    }


def _find_asset_and_part(state: dict[str, Any], asset_id: str, component_id: str) -> tuple[dict[str, Any], dict[str, Any] | None]:
    """严格按有效核认单元 id 定位目标部件或资产自身。"""
    unit = find_condition_unit(state, asset_id, component_id)
    if unit is None:
        raise HTTPException(status_code=404, detail=f"核认单元 {component_id} 不在设备 {asset_id} 上")
    asset = next((e for e in state.get("equipment", []) or [] if str(e.get("id") or "") == asset_id), None)
    if asset is None:
        raise HTTPException(status_code=404, detail=f"Equipment {asset_id} not found")
    part = None if unit is asset else unit
    return asset, part


@router.put(
    "/equipment/{asset_id}/parts/{part_id}/multi-medium-review",
    summary="工程师核认物理部件是否存在多介质接触面",
)
def put_multi_medium_review(
    asset_id: str,
    part_id: str,
    payload: MultiMediumReviewPayload,
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_write),
) -> dict[str, Any]:
    state = workspace.state
    asset = next(
        (e for e in state.get("equipment", []) or [] if str(e.get("id") or "") == asset_id),
        None,
    )
    if asset is None:
        raise HTTPException(status_code=404, detail=f"设备 {asset_id} 不存在")
    parts = asset.get("parts") if isinstance(asset.get("parts"), list) else []
    part = next((p for p in parts if isinstance(p, dict) and str(p.get("id") or "") == part_id), None)
    if part is None:
        raise HTTPException(status_code=404, detail=f"物理部件 {part_id} 不在设备 {asset_id} 上")
    if str(part.get("partName") or "") not in ELIGIBLE_PART_NAMES:
        raise HTTPException(status_code=422, detail=f"部件 {part_id}（{part.get('partName') or ''}）不提供多介质接触拆分")
    requested = payload.exists
    old_review = part.get("multiMediumReview") if isinstance(part.get("multiMediumReview"), dict) else None
    old_decision = multi_medium_decision(part)
    old_secondary = part.get("secondarySurface") if isinstance(part.get("secondarySurface"), dict) else None
    if not requested and old_secondary is not None:
        hits = _open_tasks_targeting(state, str(old_secondary.get("id") or secondary_surface_id(part_id)))
        if hits:
            refs = "、".join(f"{item['loopId']}/{item['taskId']}" for item in hits[:5])
            raise HTTPException(
                status_code=409,
                detail=f"第二接触面 {old_secondary.get('id')} 仍被未关闭任务引用（{refs}），不能停用；请先处置这些任务",
            )
    changed = False
    if old_decision == requested and old_review is not None:
        review = copy.deepcopy(old_review)
    else:
        previous_revision = 0
        if old_decision is not None and old_review is not None:
            try:
                previous_revision = int(old_review.get("revision") or 0)
            except (TypeError, ValueError):
                previous_revision = 0
        review = {
            "exists": requested,
            "revision": previous_revision + 1,
            "confirmedBy": ENGINEER,
            "confirmedAt": now_iso(),
            "confirmedSource": "人工核认",
        }
        part["multiMediumReview"] = review
        changed = True
    if requested and old_secondary is None:
        part["secondarySurface"] = build_secondary_surface(asset, part)
        changed = True
    if changed:
        workspace.commit()
    secondary = part.get("secondarySurface") if isinstance(part.get("secondarySurface"), dict) else None
    return {
        "ok": True,
        "assetId": asset_id,
        "partId": part_id,
        "multiMediumReview": review,
        "activeUnitIds": [str(unit.get("id")) for unit in active_surfaces_for_part(part)],
        "secondaryInactiveWithData": bool(
            requested is False and secondary is not None and _secondary_surface_has_data(secondary)
        ),
    }


@router.put(
    "/equipment/{asset_id}/components/{component_id}/condition-review",
    summary="保存并确认核认单元的八项工况（固定服务端工程师身份）",
)
def put_condition_review(
    asset_id: str,
    component_id: str,
    payload: ConditionReviewPayload,
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_write),
) -> dict[str, Any]:
    asset, part = _find_asset_and_part(workspace.state, asset_id, component_id)
    unit = part if part is not None else asset
    gate_detail = _multi_medium_gate_detail(asset, part)
    if gate_detail:
        raise HTTPException(status_code=409, detail=gate_detail)
    try:
        result = validate_and_save_review(unit, payload.values, operator=ENGINEER)
    except ConditionReviewError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    workspace.commit()
    return {
        "ok": True,
        "unitId": str(unit.get("id") or ""),
        "conditionReview": unit["conditionReview"],
        "recognitionInvalidated": bool(result.get("recognitionInvalidated")),
    }


@router.post(
    "/equipment/{asset_id}/components/{component_id}/recognize-mechanisms",
    summary="对单个部件主动运行 GB/T 30579-2022 第5章腐蚀减薄机理识别",
)
def recognize_mechanisms_for_component(
    asset_id: str,
    component_id: str,
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_write),
) -> dict[str, Any]:
    state = workspace.state
    asset, part = _find_asset_and_part(state, asset_id, component_id)
    target = part if part is not None else asset
    gate_detail = _multi_medium_gate_detail(asset, part)
    if gate_detail:
        raise HTTPException(status_code=409, detail=gate_detail)
    unit_id = str(target.get("id") or "")
    pending = _pending_unit_labels(state, [unit_id])
    if pending:
        raise HTTPException(
            status_code=409,
            detail="请先在设备详情→风险评估核认工况；以下核认单元工况待确定：" + "、".join(pending),
        )
    try:
        items = persist_component_recognition(
            state,
            asset,
            part,
            values=(target.get("conditionReview") or {}).get("values"),
            existing_items=previous_recognition_items(target),
        )
    except RecognitionGateError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    effective = target.get("effectiveMechanisms", [])
    workspace.commit()
    return {
        "ok": True,
        "assetId": asset_id,
        "componentId": component_id,
        "unitId": unit_id,
        "surfaceLabel": unit_surface_label(target),
        "recognizedMechanisms": items,
        "effectiveMechanisms": effective,
        "recognition": target.get("recognition"),
    }


@router.post(
    "/equipment/{asset_id}/components/{component_id}/mechanisms/{code}/adjudicate",
    summary="工程师对部件损伤机理进行人工核认（确定/疑似/潜在/排除，必填理由）",
)
def adjudicate_mechanism_for_component(
    asset_id: str,
    component_id: str,
    code: str,
    payload: MechanismAdjudicatePayload,
    workspace: WorkspaceUnitOfWork = Depends(get_workspace_write),
) -> dict[str, Any]:
    state = workspace.state
    asset, part = _find_asset_and_part(state, asset_id, component_id)
    target = part if part is not None else asset
    if not is_recognition_valid(target):
        raise HTTPException(
            status_code=409,
            detail="工况已确认且存在有效识别结果时才可人工核认；请先运行损伤机理识别",
        )
    recognition = target.get("recognition") or {}
    try:
        updated_items, updated_item = adjudicate_component_mechanism(
            recognition.get("mechanisms"),
            code=code.strip(),
            status=payload.status,
            reason=payload.reason,
            decided_by=payload.decidedBy,
            decided_at=now_iso(),
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    then_effective = updated_item.get("source") == "人工" and updated_item.get("status") in ("确定", "疑似")
    mechanism_name = str(updated_item.get("name") or "")
    target_keys = ("recognition", "recognizedMechanisms", "effectiveMechanisms")
    target_presence = {key: key in target for key in target_keys}
    target_snapshot = copy.deepcopy({key: target.get(key) for key in target_keys})
    rollback_loop = None
    rollback_loop_snapshot = None
    owner_part = physical_owner_part(asset, target)
    effective_surfaces = active_surfaces_for_part(owner_part or target)
    prior_effective_names: list[str] = []
    for surface in effective_surfaces:
        if isinstance(surface, dict) and is_recognition_valid(surface):
            prior_effective_names.extend(effective_mechanism_names((surface.get("recognition") or {}).get("mechanisms")))
    previously_effective = any(same_mechanism(name, mechanism_name) for name in prior_effective_names)
    auto_task = {"created": False, "reason": "not_effective", "taskId": None, "loopId": None, "status": None}
    if then_effective and previously_effective:
        auto_task["reason"] = "not_first_effective"
    elif then_effective:
        aid = str(asset.get("id") or "")
        referring = []
        for lid, candidate in (state.get("loops") or {}).items():
            if not isinstance(candidate, dict):
                continue
            for member in candidate.get("members", []) or []:
                if not isinstance(member, dict):
                    continue
                mid = str(member.get("assetId") or "").strip()
                tag = str(member.get("tag") or "")
                if mid == aid or tag == aid or tag.startswith(f"{aid}-") or tag.startswith(f"{aid}@"):
                    referring.append((str(candidate.get("id") or lid), candidate))
                    break
        if not referring:
            auto_task["reason"] = "no_loop"
        elif len(referring) > 1:
            auto_task["reason"] = "ambiguous_loop"
        else:
            loop_id, loop = referring[0]
            loop_snapshot = copy.deepcopy(loop)
            rollback_loop = loop
            rollback_loop_snapshot = loop_snapshot
            try:
                auto_task = ensure_adjudication_thickness_task(
                    state, loop, asset, target, mechanism_name,
                    mechanism_code=code.strip(), mechanism_status=str(updated_item.get("status") or ""),
                )
            except Exception as exc:
                loop.clear()
                loop.update(loop_snapshot)
                raise HTTPException(status_code=500, detail="自动生成测厚任务失败，人工核认未保存，请重试") from exc

    effective = effective_mechanism_names(updated_items)
    try:
        recognition["mechanisms"] = updated_items
        recognition["surfaceLabel"] = unit_surface_label(target)
        target["recognition"] = recognition
        target["recognizedMechanisms"] = updated_items
        target["effectiveMechanisms"] = effective
        workspace.commit()
    except Exception as exc:
        workspace.rollback()
        for key, old_value in target_snapshot.items():
            if not target_presence[key]:
                target.pop(key, None)
            else:
                target[key] = copy.deepcopy(old_value)
        if rollback_loop is not None and rollback_loop_snapshot is not None:
            rollback_loop.clear()
            rollback_loop.update(rollback_loop_snapshot)
        raise HTTPException(status_code=500, detail="人工核认保存失败，未写入，请重试") from exc
    return {
        "ok": True,
        "assetId": asset_id,
        "componentId": component_id,
        "surfaceLabel": unit_surface_label(target),
        "item": updated_item,
        "recognizedMechanisms": updated_items,
        "effectiveMechanisms": effective,
        "recognition": recognition,
        "autoTask": auto_task,
    }
