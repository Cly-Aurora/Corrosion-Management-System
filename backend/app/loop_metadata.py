"""纯回路元数据与 loopIds 派生；不导入 store/repository/importer，供迁移只读复用。"""
from __future__ import annotations

import re
from typing import Any

from .mechanism_catalog import mechanism_codes_for, same_mechanism
from .side_model import strip_side_suffix


def derive_mech_status(tasks: list[dict[str, Any]]) -> str:
    """由挂载在该机理下的检验任务状态派生覆盖状态。"""
    effective = [t for t in tasks if t.get("status") != "已驳回"]
    if not effective:
        return "未覆盖"
    statuses = {t.get("status") for t in effective}
    if "超期" in statuses:
        return "超期"
    if "待确认" in statuses:
        return "待确认"
    if "在期" in statuses:
        return "在期"
    return "已闭环"


def extract_loop_mechanisms(loop: dict[str, Any]) -> list[str]:
    """聚合声明/成员/未驳回任务的机理；同一标准条款身份只保留首个展示标签。"""
    seen: list[str] = []

    def add(label: str) -> None:
        value = (label or "").strip()
        if value and not any(same_mechanism(value, existing) for existing in seen):
            seen.append(value)

    declared = loop.get("declaredMechanisms")
    for mechanism in (declared if isinstance(declared, list) else loop.get("mechanisms", [])) or []:
        add(mechanism)
    for member in loop.get("members", []) or []:
        raw = member.get("mech", "") or ""
        for part in re.split(r"[\s，,、;；]+", raw):
            add(part)
    for task in loop.get("tasks", []) or []:
        if task.get("status") == "已驳回":
            continue
        add(task.get("dm") or "")
    return seen


def recompute_loop_metadata(loop: dict[str, Any]) -> None:
    """根据成员与任务实时刷新回路的材质、机理数、温度汇总和覆盖状态。"""
    if "declaredMechanisms" not in loop:
        loop["declaredMechanisms"] = list(loop.get("mechanisms") or [])
    mechs = extract_loop_mechanisms(loop)
    loop["mechanisms"] = mechs
    loop["mechanismCodes"] = {m: mechanism_codes_for(m) for m in mechs}
    mats: list[str] = []
    temps: list[str] = []
    for member in loop.get("members", []) or []:
        mat = (member.get("material") or "").strip()
        if mat and mat not in mats:
            mats.append(mat)
        tmp = (member.get("temp") or "").strip()
        if tmp and tmp not in temps:
            temps.append(tmp)
        member_codes: list[str] = []
        for part in re.split(r"[\s，,、;；]+", member.get("mech", "") or ""):
            for code in mechanism_codes_for(part):
                if code not in member_codes:
                    member_codes.append(code)
        member["mechCodes"] = member_codes
    if mats:
        loop["material"] = " / ".join(mats[:4]) + (" 等" if len(mats) > 4 else "")
    if temps:
        loop["temps"] = "; ".join(temps[:6])
    tasks = loop.get("tasks", []) or []
    for task in tasks:
        task.setdefault("triggerType", "人工创建")
        if not isinstance(task.get("triggerEvidence"), list):
            task["triggerEvidence"] = []
        task["dmCodes"] = mechanism_codes_for(task.get("dm", ""))
    loop["status"] = derive_mech_status(tasks)


def derive_loop_ids(state: dict[str, Any]) -> None:
    """依据最终范围成员重算全量资产的 sorted loopIds 与首回路 loopId。"""
    refs: dict[str, set[str]] = {
        str(asset.get("id")): set()
        for asset in state.get("equipment", []) or []
        if isinstance(asset, dict) and asset.get("id")
    }
    for lid, loop in (state.get("loops") or {}).items():
        if not isinstance(loop, dict):
            continue
        for member in loop.get("members", []) or []:
            if not isinstance(member, dict):
                continue
            aid = str(member.get("assetId") or "").strip()
            if not aid:
                base = str(member.get("tag") or "").split("@", 1)[0]
                stripped, _ = strip_side_suffix(base)
                aid = stripped if stripped in refs else ""
            if aid in refs:
                refs[aid].add(str(lid))
    for asset in state.get("equipment", []) or []:
        if not isinstance(asset, dict) or not asset.get("id"):
            continue
        ids = sorted(refs.get(str(asset["id"]), set()))
        asset["loopIds"] = ids
        asset["loopId"] = ids[0] if ids else ""
