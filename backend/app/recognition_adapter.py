"""损伤机理识别引擎适配层（对接 damage-kit GB/T 30579-2022 第 5 章 29 种腐蚀减薄机理）。"""
from __future__ import annotations

import copy
import re
from typing import Any

from damage_core import evaluate_all_damage_modes, evaluate_temperature_range, extract_condition_profile
from damage_core.rules import is_rule_candidate

from .condition_review import ENGINEER, compute_input_fingerprint, effective_recognition_material
from .contact_surfaces import (
    is_secondary_surface,
    multi_medium_decision,
    owner_part_id,
    unit_surface_label,
)
from .evidence_factors import build_factor_matrix
from .mechanism_catalog import MECHANISMS, same_mechanism
from .temperature_value import parse_temperature_storage, temperature_pair


class RecognitionGateError(ValueError):
    """目标核认单元工况未确认，禁止运行识别（API 映射为 409）。"""

    status_code = 409


def _now_iso() -> str:
    from datetime import datetime

    return datetime.now().astimezone().isoformat(timespec="seconds")

# 规范化括号，建立 damage_core 名称 -> mechanism_catalog 条目的 29/29 精确映射
def _norm_mech_name(name: str) -> str:
    return (name or "").strip().replace("（", "(").replace("）", ")")


_CATALOG_BY_NORM_NAME: dict[str, dict[str, Any]] = {
    _norm_mech_name(item["name"]): item for item in MECHANISMS
}

_STATUS_RANK: dict[str, int] = {
    "strong_match": 4,
    "match": 3,
    "possible": 2,
    "weak_match": 1,
    "watch": 1,
}

_INCLUDE_STATUSES = set(_STATUS_RANK.keys())


def _parse_floats(raw: Any) -> list[float]:
    if raw is None:
        return []
    text = str(raw).strip()
    if not text:
        return []
    nums = re.findall(r"-?\d+(?:\.\d+)?", text)
    out: list[float] = []
    for n in nums:
        try:
            out.append(float(n))
        except ValueError:
            continue
    return out


def _split_top_level_slash(text: str) -> list[str]:
    """按顶层 '/' 拆分壳程/管程，忽略括号内的 '/'（如 '合成气（含H2S/NH3/H2O）'）。"""
    if not text:
        return []
    parts: list[str] = []
    buf: list[str] = []
    depth = 0
    for ch in text:
        if ch in "(（":
            depth += 1
            buf.append(ch)
        elif ch in ")）":
            depth = max(0, depth - 1)
            buf.append(ch)
        elif ch == "/" and depth == 0:
            parts.append("".join(buf).strip())
            buf = []
        else:
            buf.append(ch)
    parts.append("".join(buf).strip())
    return [p for p in parts if p]


def _parse_insulation_flag(raw: Any) -> tuple[bool, str]:
    text = str(raw or "").strip()
    if not text or text in ("无", "无保温", "无隔热", "-", "/", "None", "none"):
        return False, ""
    return True, text


def _extract_loop_soft_context(
    loop: dict[str, Any] | None,
    *,
    asset: dict[str, Any] | None = None,
    part: dict[str, Any] | None = None,
    member: dict[str, Any] | None = None,
) -> dict[str, str]:
    """提取回路级软上下文（iow_controls / loop_history / operating_mode），不污染主文本与指纹。"""
    lp = loop if isinstance(loop, dict) else {}
    members = [m for m in (lp.get("members") or []) if isinstance(m, dict)]

    iow_items: list[str] = []
    for iow in lp.get("iows") or []:
        if isinstance(iow, dict):
            var = str(iow.get("variable") or "").strip()
            if var:
                iow_items.append(var)
    for m in members:
        raw_iow = str(m.get("iow") or "").strip()
        if raw_iow:
            iow_items.append(raw_iow)

    history_items: list[str] = []
    for m in members:
        issue = str(m.get("caseIssue") or "").strip()
        if not issue:
            continue
        parts = [
            str(m.get("caseTime") or "").strip(),
            str(m.get("tag") or "").strip(),
            issue,
            str(m.get("caseFix") or "").strip(),
        ]
        entry = " ".join(p for p in parts if p)
        if entry:
            history_items.append(entry)

    target_texts: list[str] = []
    if isinstance(asset, dict):
        target_texts.extend([
            str(asset.get("short") or "").strip(),
            str(asset.get("description") or "").strip(),
        ])
    if isinstance(part, dict):
        target_texts.append(str(part.get("partName") or "").strip())
    if isinstance(member, dict):
        target_texts.append(str(member.get("name") or "").strip())

    asset_id = str((asset or {}).get("id") or "").strip()
    part_id = str((part or {}).get("id") or "").strip()
    for m in members:
        m_asset_id = str(m.get("assetId") or "").strip()
        m_part_id = str(m.get("partId") or "").strip()
        if (part_id and m_part_id == part_id) or (asset_id and m_asset_id == asset_id):
            target_texts.append(str(m.get("name") or "").strip())

    combined_mode_text = " ".join(t for t in target_texts if t)
    mode_items: list[str] = []
    if "旁路" in combined_mode_text:
        mode_items.append("旁路/间歇")
    if "开工" in combined_mode_text or "备用" in combined_mode_text:
        mode_items.append("开工/间歇")
    if "间歇" in combined_mode_text or "冷热循环" in combined_mode_text:
        mode_items.append("间歇运行")

    ctx: dict[str, str] = {}
    if iow_items:
        ctx["iow_controls"] = "；".join(dict.fromkeys(iow_items))
    if history_items:
        ctx["loop_history"] = "；".join(dict.fromkeys(history_items))
    if mode_items:
        ctx["operating_mode"] = "；".join(dict.fromkeys(mode_items))
    return ctx


_CL_IOW_RE = re.compile(r"氯|(?<![a-z0-9])cl-?(?![a-z0-9])", re.IGNORECASE)


def _matched_cl_iow_clues(loop: dict[str, Any] | None) -> list[str]:
    """提取所属回路中涉及 Cl⁻/氯 的 IOW 条目或原始控制说明，仅用于证据展示。"""
    if not isinstance(loop, dict):
        return []
    clues: list[str] = []
    for iow in loop.get("iows") or []:
        if not isinstance(iow, dict):
            continue
        var = str(iow.get("variable") or "").strip()
        if not var or not _CL_IOW_RE.search(var):
            continue
        status = str(iow.get("status") or "").strip()
        clues.append(f"{var}（{status}）" if status else var)
    for m in loop.get("members") or []:
        if not isinstance(m, dict):
            continue
        raw_iow = str(m.get("iow") or "").strip()
        if raw_iow and _CL_IOW_RE.search(raw_iow):
            clues.append(raw_iow)
    return list(dict.fromkeys(clues))


def _append_iow_cl_clue_if_matched(
    code: str,
    triggers: list[str],
    loop: dict[str, Any] | None,
) -> list[str]:
    if code != "5.29" or not any("回路IOW" in str(t) for t in triggers):
        return triggers
    cl_clues = _matched_cl_iow_clues(loop)
    if not cl_clues:
        return triggers
    line = f"所属回路 IOW 线索：{'；'.join(cl_clues)}"
    return list(dict.fromkeys([*triggers, line]))


def _build_side_inputs(
    member: dict[str, Any],
    loop: dict[str, Any],
    eq_record: dict[str, Any] | None = None,
) -> list[tuple[str, dict[str, Any]]]:
    """将单台设备/管线解析为 1 组（单侧/复合板）或 2 组（换热器壳程/管程）标准工况输入。"""
    eq = eq_record or {}
    mat_raw = str(member.get("material") or eq.get("material") or "").strip()
    med_raw = str(member.get("medium") or eq.get("medium") or "").strip()
    temp_raw = str(member.get("temp") or member.get("workT") or eq.get("workT") or eq.get("designT") or "").strip()
    press_raw = str(member.get("workP") or eq.get("workP") or eq.get("designP") or "").strip()
    insulated, ins_text = _parse_insulation_flag(member.get("insulation") or eq.get("insulation"))

    # 判断是否为换热器壳/管双侧：材料含顶层 '/' 且不含 '+'，或介质含顶层 '/'，或温度含 '/'
    mat_parts = _split_top_level_slash(mat_raw) if ("+" not in mat_raw and "/" in mat_raw) else [mat_raw]
    med_parts = _split_top_level_slash(med_raw) if "/" in med_raw else [med_raw]
    temp_is_pair = temperature_pair(temp_raw) is not None
    temp_parts = [temp_raw] if temp_is_pair else (_split_top_level_slash(temp_raw) if "/" in temp_raw else [temp_raw])
    press_parts = _split_top_level_slash(press_raw) if "/" in press_raw else [press_raw]

    is_dual_side = len(mat_parts) >= 2 or len(temp_parts) >= 2 or (len(med_parts) >= 2 and not temp_is_pair)

    def _make_payload(mat: str, med: str, t_str: str, p_str: str) -> dict[str, Any]:
        p_vals = _parse_floats(p_str)
        payload: dict[str, Any] = {
            "equipment_name": str(member.get("name") or member.get("tag") or "").strip(),
            "material": mat,
            "medium": med or str(loop.get("processDesc") or "").strip(),
            "insulated": insulated,
        }
        if ins_text:
            payload["insulation"] = ins_text
        temperature = parse_temperature_storage(t_str)
        if temperature is not None:
            payload["temperature_c"] = temperature
        if p_vals:
            payload["pressure_mpa"] = p_vals[0]
        payload.update(_extract_loop_soft_context(loop, asset=eq_record, member=member))
        return payload

    if not is_dual_side:
        return [("本体", _make_payload(mat_raw, med_raw, temp_raw, press_raw))]

    sides: list[tuple[str, dict[str, Any]]] = []
    side_labels = ["壳程", "管程"]
    for idx, label in enumerate(side_labels):
        m_i = mat_parts[idx] if idx < len(mat_parts) else mat_parts[0]
        med_i = med_parts[idx] if idx < len(med_parts) else med_parts[0]
        t_i = temp_parts[idx] if idx < len(temp_parts) else temp_parts[0]
        p_i = press_parts[idx] if idx < len(press_parts) else press_parts[0]
        sides.append((label, _make_payload(m_i, med_i, t_i, p_i)))
    return sides


def _determine_verdict(status: str, missing_checks: list[str]) -> str:
    """结合命中状态与缺失参数给出明确结论：无法确定时直白标注「无法确定，待确认」。"""
    if status in ("strong_match", "match") and not missing_checks:
        return "推荐采纳"
    if status in ("strong_match", "match") and missing_checks:
        return "初步命中，缺项待确认"
    return "无法确定，待确认"


def _gate_text(value: Any) -> Any:
    if value is None:
        return ""
    if isinstance(value, (str, dict, list)):
        return value
    return str(value)


def _range_band_view(band: dict[str, Any]) -> dict[str, Any]:
    return {
        "lowerC": band.get("lower_c"),
        "upperC": band.get("upper_c"),
        "lowerInclusive": band.get("lower_inclusive"),
        "upperInclusive": band.get("upper_inclusive"),
        "sampleTemperatureC": band.get("sample_temperature_c"),
        "isHit": bool(band.get("is_hit")),
        "status": str(band.get("status") or ""),
        "bonus": band.get("bonus"),
        "matchedTriggers": [str(x) for x in (band.get("matched_triggers") or []) if str(x).strip()],
        "contradictions": [str(x) for x in (band.get("contradictions") or []) if str(x).strip()],
        "missingChecks": [str(x) for x in (band.get("missing_checks") or []) if str(x).strip()],
        "evidenceLevel": str(band.get("evidence_level") or ""),
        "confirmationStatus": str(band.get("confirmation_status") or ""),
        "confirmationGate": _gate_text(band.get("confirmation_gate")),
        "susceptibility": band.get("susceptibility"),
        "confidence": band.get("confidence"),
        "highRiskWatch": band.get("high_risk_watch"),
        "degradation": band.get("degradation"),
        "mechanismEvidence": band.get("mechanism_evidence") or [],
    }


def _range_hits(payload: dict[str, Any], pair: tuple[float, float], side_label: str) -> dict[str, dict[str, Any]]:
    """两端温度走 damage-kit 范围 API；返回按原识别 item 结构的命中及每带证据。"""
    tmin, tmax = min(pair), max(pair)
    facts = {key: value for key, value in payload.items() if key != "temperature_c"}
    result = evaluate_temperature_range(facts, tmin, tmax)
    range_raw = result.get("range") if isinstance(result.get("range"), dict) else {}
    range_view = {
        "minC": range_raw.get("min_c", tmin),
        "maxC": range_raw.get("max_c", tmax),
        "minInclusive": range_raw.get("min_inclusive", True),
        "maxInclusive": range_raw.get("max_inclusive", True),
    }
    hits: dict[str, dict[str, Any]] = {}
    for raw_name, mech in (result.get("mechanisms") or {}).items():
        if not isinstance(mech, dict) or mech.get("damage_category") != "腐蚀减薄":
            continue
        coverage = str(mech.get("hit_coverage") or "none")
        if coverage == "none":
            continue
        cat_item = _CATALOG_BY_NORM_NAME.get(_norm_mech_name(raw_name))
        if not cat_item:
            continue
        bands = [b for b in (mech.get("bands") or []) if isinstance(b, dict)]
        band_views = [_range_band_view(band) for band in bands]
        hit_bands = [band for band in band_views if band["isHit"] and band["status"] in _INCLUDE_STATUSES]
        if not hit_bands:
            continue
        strongest = max(hit_bands, key=lambda band: _STATUS_RANK.get(band["status"], 0))

        def union(field: str) -> list[str]:
            out: list[str] = []
            for band in band_views:
                for value in band.get(field) or []:
                    if value not in out:
                        out.append(value)
            return out

        gates = [band["confirmationGate"] for band in hit_bands if band.get("confirmationGate")]
        hits[cat_item["code"]] = {
            "code": cat_item["code"],
            "name": cat_item["name"],
            "morphology": cat_item.get("morphology", "腐蚀减薄（壁厚损失）"),
            "recommendedNdt": cat_item.get("recommendedNdt", "超声测厚"),
            "engineStatus": strongest["status"],
            "sides": [side_label],
            "matchedTriggers": union("matchedTriggers"),
            "missingChecks": union("missingChecks"),
            "contradictions": union("contradictions"),
            "evidenceLevel": strongest.get("evidenceLevel") or "",
            "confirmationStatus": strongest.get("confirmationStatus") or "",
            "confirmationGate": gates[0] if gates else "",
            "_rawName": raw_name,
            "temperatureAssessment": {
                "schemaVersion": str(result.get("schema_version") or ""),
                "hitCoverage": coverage,
                "range": range_view,
                "bands": band_views,
            },
        }
    return hits


def recognize_loop_mechanisms(
    loop: dict[str, Any],
    equipment_list: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """对腐蚀回路内全部设备/管线执行第 5 章 29 种腐蚀减薄机理识别。"""
    members = loop.get("members", []) or []
    existing_mechs = loop.get("mechanisms", []) or []
    eq_by_id: dict[str, dict[str, Any]] = {}
    for eq in equipment_list or []:
        eid = str(eq.get("id") or "").strip()
        if eid:
            eq_by_id[eid] = eq

    # code -> aggregated record
    agg: dict[str, dict[str, Any]] = {}
    member_results: list[dict[str, Any]] = []

    for mem in members:
        tag = str(mem.get("tag") or "").strip()
        asset_id = str(mem.get("assetId") or "").strip()
        eq_rec = eq_by_id.get(asset_id) or eq_by_id.get(tag)
        name = str(mem.get("name") or tag).strip()
        sides = _build_side_inputs(mem, loop, eq_rec)
        per_member_hits: dict[str, dict[str, Any]] = {}

        for side_label, payload in sides:
            pair = temperature_pair(payload.get("temperature_c"))
            if pair is not None:
                for code, range_hit in _range_hits(payload, pair, side_label).items():
                    status = str(range_hit.get("engineStatus") or "")
                    triggers = list(range_hit.get("matchedTriggers") or [])
                    missing = list(range_hit.get("missingChecks") or [])
                    verdict = _determine_verdict(status, missing)
                    hit = per_member_hits.get(code)
                    if hit is None:
                        per_member_hits[code] = {
                            "code": code,
                            "name": range_hit["name"],
                            "status": status,
                            "verdict": verdict,
                            "sides": [side_label],
                            "matchedTriggers": list(dict.fromkeys(triggers)),
                            "missingChecks": list(dict.fromkeys(missing)),
                            "temperatureAssessment": range_hit["temperatureAssessment"],
                        }
                    else:
                        if side_label not in hit["sides"]:
                            hit["sides"].append(side_label)
                        if _STATUS_RANK.get(status, 0) > _STATUS_RANK.get(hit["status"], 0):
                            hit["status"] = status
                            hit["temperatureAssessment"] = range_hit["temperatureAssessment"]
                        hit["matchedTriggers"] = list(dict.fromkeys(hit["matchedTriggers"] + triggers))
                        hit["missingChecks"] = list(dict.fromkeys(hit["missingChecks"] + missing))
                        hit["verdict"] = _determine_verdict(hit["status"], hit["missingChecks"])
                continue
            profile = extract_condition_profile(payload)
            all_ev = evaluate_all_damage_modes(profile)

            for raw_name, ev in all_ev.items():
                if ev.get("damage_category") != "腐蚀减薄":
                    continue
                if not is_rule_candidate(ev):
                    continue
                status = str(ev.get("status") or "")
                if status not in _INCLUDE_STATUSES:
                    continue

                cat_item = _CATALOG_BY_NORM_NAME.get(_norm_mech_name(raw_name))
                if not cat_item:
                    continue

                code = cat_item["code"]
                triggers = [str(x) for x in (ev.get("matched_triggers") or []) if str(x).strip()]
                missing = [str(x) for x in (ev.get("missing_checks") or []) if str(x).strip()]
                verdict = _determine_verdict(status, missing)

                hit = per_member_hits.get(code)
                if hit is None:
                    per_member_hits[code] = {
                        "code": code,
                        "name": cat_item["name"],
                        "status": status,
                        "verdict": verdict,
                        "sides": [side_label],
                        "matchedTriggers": list(dict.fromkeys(triggers)),
                        "missingChecks": list(dict.fromkeys(missing)),
                    }
                else:
                    if side_label not in hit["sides"]:
                        hit["sides"].append(side_label)
                    if _STATUS_RANK.get(status, 0) > _STATUS_RANK.get(hit["status"], 0):
                        hit["status"] = status
                    hit["matchedTriggers"] = list(dict.fromkeys(hit["matchedTriggers"] + triggers))
                    hit["missingChecks"] = list(dict.fromkeys(hit["missingChecks"] + missing))
                    hit["verdict"] = _determine_verdict(hit["status"], hit["missingChecks"])

        for code, hit in per_member_hits.items():
            hit["matchedTriggers"] = _append_iow_cl_clue_if_matched(
                code, list(hit.get("matchedTriggers") or []), loop
            )

        member_results.append({
            "tag": tag,
            "name": name,
            "material": str(mem.get("material") or (eq_rec or {}).get("material") or ""),
            "medium": str(mem.get("medium") or (eq_rec or {}).get("medium") or ""),
            "temp": str(mem.get("temp") or mem.get("workT") or (eq_rec or {}).get("workT") or ""),
            "workP": str(mem.get("workP") or (eq_rec or {}).get("workP") or ""),
            "splitMode": "双侧(壳程/管程)" if len(sides) == 2 else "单侧",
            "hits": sorted(
                per_member_hits.values(),
                key=lambda x: (-_STATUS_RANK.get(x["status"], 0), x["code"]),
            ),
        })

        for code, hit in per_member_hits.items():
            cat_item = next(m for m in MECHANISMS if m["code"] == code)
            entry = agg.get(code)
            if entry is None:
                already = any(same_mechanism(cat_item["name"], m) for m in existing_mechs)
                agg[code] = {
                    "code": code,
                    "name": cat_item["name"],
                    "category": cat_item["category"],
                    "recommendedNdt": cat_item["recommendedNdt"],
                    "status": hit["status"],
                    "verdict": hit["verdict"],
                    "alreadyInLoop": already,
                    "matchedTriggers": list(hit["matchedTriggers"]),
                    "missingChecks": list(hit["missingChecks"]),
                    "matchedMembers": [
                        {
                            "tag": tag,
                            "name": name,
                            "sides": hit["sides"],
                            "status": hit["status"],
                            "verdict": hit["verdict"],
                        }
                    ],
                }
            else:
                if _STATUS_RANK.get(hit["status"], 0) > _STATUS_RANK.get(entry["status"], 0):
                    entry["status"] = hit["status"]
                entry["matchedTriggers"] = list(
                    dict.fromkeys(entry["matchedTriggers"] + hit["matchedTriggers"])
                )
                entry["missingChecks"] = list(
                    dict.fromkeys(entry["missingChecks"] + hit["missingChecks"])
                )
                entry["verdict"] = _determine_verdict(entry["status"], entry["missingChecks"])
                entry["matchedMembers"].append({
                    "tag": tag,
                    "name": name,
                    "sides": hit["sides"],
                    "status": hit["status"],
                    "verdict": hit["verdict"],
                })

    candidates = sorted(
        agg.values(),
        key=lambda x: (
            x["alreadyInLoop"],  # 新增候选排前面
            -_STATUS_RANK.get(x["status"], 0),
            x["code"],
        ),
    )

    return {
        "loopId": loop.get("id", ""),
        "scope": "GB/T 30579-2022 第5章 腐蚀减薄（29种）",
        "memberCount": len(members),
        "candidates": candidates,
        "memberResults": member_results,
        "note": "受限于当前未接入实时 PI/IOW 介质组分数据，缺少 pH、分压或浓度等微观参数时，引擎将明确标注为「无法确定，待确认」，请结合现场工艺复核后采纳。",
    }


_CATALOG_BY_CODE: dict[str, dict[str, Any]] = {item["code"]: item for item in MECHANISMS}

_STATE_SORT_ORDER: dict[tuple[str, str], int] = {
    ("确定", "人工"): 0,
    ("疑似", "人工"): 1,
    ("疑似", "推荐"): 2,
    ("潜在", "人工"): 3,
    ("潜在", "推荐"): 4,
    ("排除", "人工"): 5,
}


def map_engine_status_to_state(engine_status: str) -> tuple[str, str]:
    """将 damage-kit 命中级别映射为「疑似/潜在（推荐）」，确定与排除仅可由人工裁定。"""
    if engine_status in ("strong_match", "match"):
        return "疑似", "推荐"
    return "潜在", "推荐"


def is_effective_mechanism(item: dict[str, Any]) -> bool:
    """仅当人工裁定且状态为「确定」或「疑似」时，才算生效机理。"""
    return item.get("source") == "人工" and item.get("status") in ("确定", "疑似")


def effective_mechanism_names(items: list[dict[str, Any]] | None) -> list[str]:
    return [str(it.get("name") or "") for it in (items or []) if is_effective_mechanism(it) and it.get("name")]


def _sort_recognized_items(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return sorted(
        items,
        key=lambda x: (
            _STATE_SORT_ORDER.get((str(x.get("status") or ""), str(x.get("source") or "")), 9),
            -_STATUS_RANK.get(str(x.get("engineStatus") or ""), 0),
            str(x.get("code") or ""),
        ),
    )


def _build_component_side_inputs(
    asset: dict[str, Any],
    loop: dict[str, Any] | None = None,
    part: dict[str, Any] | None = None,
) -> list[tuple[str, dict[str, Any]]]:
    """针对单个受压部件或管道构建工况输入：优先使用该部件自身材质与对应侧参数。"""
    lp = loop or {}
    part_mat = str((part or {}).get("material") or "").strip()
    mat_raw = part_mat or str(asset.get("material") or "").strip()
    med_raw = str(asset.get("medium") or "").strip()
    temp_raw = str(asset.get("workT") or asset.get("designT") or "").strip()
    press_raw = str(asset.get("workP") or asset.get("designP") or "").strip()
    insulated, ins_text = _parse_insulation_flag(asset.get("insulation"))
    part_side = str((part or {}).get("side") or "").strip()
    equip_name = str(
        f"{asset.get('short') or asset.get('id') or ''} {part.get('partName') if part else ''}"
    ).strip()

    def _make_payload(mat: str, med: str, t_str: str, p_str: str) -> dict[str, Any]:
        p_vals = _parse_floats(p_str)
        payload: dict[str, Any] = {
            "equipment_name": equip_name,
            "material": mat,
            "medium": med or str(lp.get("processDesc") or "").strip(),
            "insulated": insulated,
        }
        if ins_text:
            payload["insulation"] = ins_text
        temperature = parse_temperature_storage(t_str)
        if temperature is not None:
            payload["temperature_c"] = temperature
        if p_vals:
            payload["pressure_mpa"] = p_vals[0]
        payload.update(_extract_loop_soft_context(lp, asset=asset, part=part))
        return payload

    if part_side in ("tube", "管程"):
        return [("管程", _make_payload(mat_raw, med_raw, temp_raw, press_raw))]
    if part_side in ("shell", "壳程"):
        return [("壳程", _make_payload(mat_raw, med_raw, temp_raw, press_raw))]

    med_parts = _split_top_level_slash(med_raw) if "/" in med_raw else [med_raw]
    temp_is_pair = temperature_pair(temp_raw) is not None
    temp_parts = [temp_raw] if temp_is_pair else (_split_top_level_slash(temp_raw) if "/" in temp_raw else [temp_raw])
    press_parts = _split_top_level_slash(press_raw) if "/" in press_raw else [press_raw]
    if len(med_parts) >= 2 or len(temp_parts) >= 2:
        sides: list[tuple[str, dict[str, Any]]] = []
        for idx, label in enumerate(("壳程", "管程")):
            med_i = med_parts[idx] if idx < len(med_parts) else med_parts[0]
            t_i = temp_parts[idx] if idx < len(temp_parts) else temp_parts[0]
            p_i = press_parts[idx] if idx < len(press_parts) else press_parts[0]
            sides.append((label, _make_payload(mat_raw, med_i, t_i, p_i)))
        return sides

    return [("本体", _make_payload(mat_raw, med_raw, temp_raw, press_raw))]


def recognize_component_mechanisms(
    asset: dict[str, Any],
    loop: dict[str, Any] | None = None,
    part: dict[str, Any] | None = None,
    existing_items: list[dict[str, Any]] | None = None,
    *,
    values: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """对已确认工况的单个核认单元运行识别；输入只用已确认六项，PWHT 绝不传引擎。"""
    unit = part if part is not None else asset
    review = unit.get("conditionReview") if isinstance(unit, dict) else None
    unit_id = str((unit or {}).get("id") or asset.get("id") or "")
    if not isinstance(review, dict) or review.get("status") != "已确认":
        raise RecognitionGateError(f"核认单元 {unit_id} 工况待确定，请先核认工况后再运行损伤机理识别")
    if values is not None and isinstance(values, dict):
        if compute_input_fingerprint(values) != review.get("inputFingerprint"):
            raise RecognitionGateError(f"核认单元 {unit_id} 识别输入与已确认工况不一致，请重新核认")
    confirmed = review.get("values") if isinstance(review.get("values"), dict) else {}

    existing_by_code: dict[str, dict[str, Any]] = {
        str(it.get("code")): it for it in (existing_items or []) if isinstance(it, dict) and it.get("code")
    }
    lp = loop or {}
    part_side = str((part or {}).get("side") or "").strip()
    if part_side in ("tube", "管程"):
        side_label = "管程"
    elif part_side in ("shell", "壳程"):
        side_label = "壳程"
    else:
        side_label = "本体"
    if part is not None:
        owner = part
        if is_secondary_surface(part):
            owner_id = owner_part_id(part)
            owner = next(
                (
                    item for item in asset.get("parts", []) or []
                    if isinstance(item, dict) and str(item.get("id") or "") == owner_id
                ),
                None,
            )
        if is_secondary_surface(part) or (
            isinstance(owner, dict) and multi_medium_decision(owner) is True
        ):
            side_label = unit_surface_label(part) or side_label
    equip_name = str(
        f"{asset.get('short') or asset.get('id') or ''} {(part or {}).get('partName') or ''}"
    ).strip()
    material, wetted_role = effective_recognition_material(confirmed)
    medium = str(confirmed.get("medium") or "").strip() or str(lp.get("processDesc") or "").strip()
    insulated = confirmed.get("insulated")
    payload: dict[str, Any] = {
        "equipment_name": equip_name,
        "material": material,
        "medium": medium,
        "insulated": insulated if isinstance(insulated, bool) else False,
    }
    source_text = review.get("sourceText") if isinstance(review.get("sourceText"), dict) else {}
    insulation = source_text.get("insulation")
    if isinstance(insulation, str) and insulation.strip():
        payload["insulation"] = insulation.strip()
    raw_temperature = confirmed.get("operatingTemperatureC")
    range_pair = temperature_pair(raw_temperature)
    if range_pair is None and raw_temperature is not None:
        storage_temperature = parse_temperature_storage(raw_temperature)
        if storage_temperature is not None:
            payload["temperature_c"] = storage_temperature
    if confirmed.get("operatingPressureMpa") is not None:
        payload["pressure_mpa"] = confirmed.get("operatingPressureMpa")
    payload.update(_extract_loop_soft_context(lp, asset=asset, part=part))
    # 确认值中的 pwht / corrosionAllowanceMm / designLifeYears 仅用于展示、阈值或门禁，
    # 不传入 damage_core（当前引擎不接收 PWHT 布尔，传入会改变既有候选）。
    sides = [(side_label, payload)]
    hits: dict[str, dict[str, Any]] = {}

    for side_label, payload in sides:
        if range_pair is not None:
            range_hits = _range_hits(payload, range_pair, side_label)
            for code, hit in range_hits.items():
                hits[code] = hit
            continue
        profile = extract_condition_profile(payload)
        all_ev = evaluate_all_damage_modes(profile)
        for raw_name, ev in all_ev.items():
            if ev.get("damage_category") != "腐蚀减薄":
                continue
            if not is_rule_candidate(ev):
                continue
            eng_status = str(ev.get("status") or "")
            if eng_status not in _INCLUDE_STATUSES:
                continue
            cat_item = _CATALOG_BY_NORM_NAME.get(_norm_mech_name(raw_name))
            if not cat_item:
                continue
            code = cat_item["code"]
            triggers = [str(x) for x in (ev.get("matched_triggers") or []) if str(x).strip()]
            missing = [str(x) for x in (ev.get("missing_checks") or []) if str(x).strip()]
            contradictions = [str(x) for x in (ev.get("contradictions") or []) if str(x).strip()]
            evidence_level = str(ev.get("evidence_level") or "")
            confirmation_status = str(ev.get("confirmation_status") or "")
            confirmation_gate = ev.get("confirmation_gate")
            if confirmation_gate is None:
                confirmation_gate = ""
            elif not isinstance(confirmation_gate, (str, dict, list)):
                confirmation_gate = str(confirmation_gate)
            cur = hits.get(code)
            if cur is None:
                hits[code] = {
                    "code": code,
                    "name": cat_item["name"],
                    "morphology": cat_item.get("morphology", "腐蚀减薄（壁厚损失）"),
                    "recommendedNdt": cat_item.get("recommendedNdt", "超声测厚"),
                    "engineStatus": eng_status,
                    "sides": [side_label],
                    "matchedTriggers": list(dict.fromkeys(triggers)),
                    "missingChecks": list(dict.fromkeys(missing)),
                    "contradictions": list(dict.fromkeys(contradictions)),
                    "evidenceLevel": evidence_level,
                    "confirmationStatus": confirmation_status,
                    "confirmationGate": confirmation_gate,
                    "_rawName": raw_name,
                }
            else:
                if side_label not in cur["sides"]:
                    cur["sides"].append(side_label)
                stronger = _STATUS_RANK.get(eng_status, 0) > _STATUS_RANK.get(cur["engineStatus"], 0)
                if stronger:
                    cur["engineStatus"] = eng_status
                cur["matchedTriggers"] = list(dict.fromkeys(cur["matchedTriggers"] + triggers))
                cur["missingChecks"] = list(dict.fromkeys(cur["missingChecks"] + missing))
                cur["contradictions"] = list(dict.fromkeys(cur["contradictions"] + contradictions))
                if stronger:
                    cur["evidenceLevel"] = evidence_level
                    cur["confirmationStatus"] = confirmation_status
                    if confirmation_gate:
                        cur["confirmationGate"] = confirmation_gate
                    cur["_rawName"] = raw_name
                elif not cur.get("confirmationGate") and confirmation_gate:
                    cur["confirmationGate"] = confirmation_gate

    merged: list[dict[str, Any]] = []
    seen_codes: set[str] = set()
    for code, hit in hits.items():
        seen_codes.add(code)
        prev = existing_by_code.get(code)
        raw_name = str(hit.pop("_rawName", "") or hit.get("name") or "")
        trigger_rows = _append_iow_cl_clue_if_matched(
            code, list(hit.get("matchedTriggers") or []), lp
        )
        hit["matchedTriggers"] = trigger_rows
        contradiction_rows = hit.get("contradictions") or []
        factor_values = {
            **confirmed,
            "material": material,
            "wettedMaterialRole": wetted_role,
        }
        factor_matrix = build_factor_matrix(
            raw_name,
            factor_values,
            {"matched_triggers": trigger_rows, "contradictions": contradiction_rows},
        )
        if prev and prev.get("source") == "人工":
            status, source = prev["status"], "人工"
            reason = str(prev.get("reason") or "")
            decided_at = str(prev.get("decidedAt") or "")
            decided_by = str(prev.get("decidedBy") or "")
        else:
            status, source = map_engine_status_to_state(hit["engineStatus"])
            reason, decided_at, decided_by = "", "", ""
        merged.append({
            **hit,
            "status": status,
            "source": source,
            "reason": reason,
            "decidedAt": decided_at,
            "decidedBy": decided_by,
            "factorMatrix": factor_matrix,
            "origin": "engine",
        })

    for code, prev in existing_by_code.items():
        if code not in seen_codes and prev.get("source") == "人工":
            carried = dict(prev)
            carried["origin"] = "manual"
            carried.setdefault("matchedTriggers", [])
            carried.setdefault("missingChecks", [])
            carried.setdefault("contradictions", [])
            carried.setdefault("evidenceLevel", "")
            carried.setdefault("confirmationStatus", "")
            carried.setdefault("confirmationGate", "")
            carried.setdefault("factorMatrix", [])
            merged.append(carried)

    return _sort_recognized_items(merged)


def previous_recognition_items(unit: dict[str, Any] | None) -> list[dict[str, Any]]:
    """规范历史快照：优先 recognition.mechanisms；缺失/非 list/空时回退兼容镜像。"""
    if not isinstance(unit, dict):
        return []
    recognition = unit.get("recognition")
    if isinstance(recognition, dict):
        mechanisms = recognition.get("mechanisms")
        if isinstance(mechanisms, list) and mechanisms:
            return copy.deepcopy(mechanisms)
        mirror = unit.get("recognizedMechanisms")
        if isinstance(mirror, list) and mirror:
            return copy.deepcopy(mirror)
        return []
    mirror = unit.get("recognizedMechanisms")
    return copy.deepcopy(mirror) if isinstance(mirror, list) else []


def persist_component_recognition(
    state: dict[str, Any],
    asset: dict[str, Any],
    part: dict[str, Any] | None = None,
    values: dict[str, Any] | None = None,
    existing_items: list[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    """运行并写入单元有效 recognition（绑定确认 revision/fingerprint）及兼容列表。"""
    unit = part if part is not None else asset
    review = unit.get("conditionReview") if isinstance(unit, dict) else None
    if not isinstance(review, dict) or review.get("status") != "已确认":
        unit_id = str((unit or {}).get("id") or asset.get("id") or "")
        raise RecognitionGateError(f"核认单元 {unit_id} 工况待确定，请先核认工况后再运行损伤机理识别")
    loop = None
    if isinstance(state, dict):
        loops = state.get("loops")
        if isinstance(loops, dict):
            loop = loops.get(str(asset.get("loopId") or ""))
    if existing_items is None:
        existing_items = previous_recognition_items(unit)
    items = recognize_component_mechanisms(
        asset, loop=loop, part=part, existing_items=existing_items, values=values
    )
    fingerprint = str(review.get("inputFingerprint") or "")
    if not fingerprint:
        raise RecognitionGateError(f"核认单元 {unit.get('id', '')} 缺少工况指纹，请重新核认工况")
    try:
        basis_revision = int(review.get("revision") or 0)
    except (TypeError, ValueError):
        basis_revision = 0
    wetted_material, wetted_role = effective_recognition_material(review.get("values"))
    recognition = {
        "basisRevision": basis_revision,
        "inputFingerprint": fingerprint,
        "generatedAt": _now_iso(),
        "mechanisms": items,
        "wettedMaterial": wetted_material,
        "wettedMaterialRole": wetted_role,
        "surfaceLabel": unit_surface_label(unit),
    }
    unit["recognition"] = recognition
    unit["recognizedMechanisms"] = items
    unit["effectiveMechanisms"] = effective_mechanism_names(items)
    return items


def adjudicate_component_mechanism(
    items: list[dict[str, Any]] | None,
    code: str,
    status: str,
    reason: str,
    decided_by: str = "卢克·古罗塔",
    decided_at: str = "",
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """人工裁定部件的某条腐蚀减薄机理（确定/疑似/潜在/排除），强制附带理由。"""
    clean_reason = (reason or "").strip()
    if not clean_reason:
        raise ValueError("人工核认必须填写对应的理由")
    out = [dict(x) for x in (items or []) if isinstance(x, dict)]
    target = next((x for x in out if str(x.get("code")) == code), None)
    if target is None:
        cat_item = _CATALOG_BY_CODE.get(code)
        if not cat_item:
            raise ValueError(f"未找到 GB/T 30579-2022 第 5 章条款 {code}")
        target = {
            "code": cat_item["code"],
            "name": cat_item["name"],
            "morphology": cat_item.get("morphology", "腐蚀减薄（壁厚损失）"),
            "recommendedNdt": cat_item.get("recommendedNdt", "超声测厚"),
            "engineStatus": "",
            "sides": ["本体"],
            "matchedTriggers": [],
            "missingChecks": [],
            "contradictions": [],
            "evidenceLevel": "",
            "confirmationStatus": "",
            "confirmationGate": "",
            "factorMatrix": [],
            "origin": "manual",
        }
        out.append(target)

    target["status"] = status
    target["source"] = "人工"
    if not target.get("origin"):
        target["origin"] = "engine" if target.get("engineStatus") else "manual"
    target.setdefault("contradictions", [])
    target.setdefault("evidenceLevel", "")
    target.setdefault("confirmationStatus", "")
    target.setdefault("confirmationGate", "")
    target.setdefault("factorMatrix", [])
    target["reason"] = clean_reason
    target["decidedBy"] = (decided_by or "卢克·古罗塔").strip()
    target["decidedAt"] = decided_at
    return _sort_recognized_items(out), target
