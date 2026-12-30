"""测厚四来源常量与同 CML + 同来源链的纯函数计算。

本模块不导入 ``app.store``，避免循环依赖；``store`` 负责 re-export 旧公共名。
CML 的 ``lastValue/lastDate/status/maxCr`` 是台账基线，不参与本模块的任何计算。
"""
from __future__ import annotations

import math
import re
from datetime import date
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any

THICKNESS_SOURCES = ("日常巡检", "大修", "定检", "年度测厚")


def _parse_strict_iso_date(value: Any) -> str | None:
    """严格 YYYY-MM-DD 且实际日历存在；否则 None。"""
    if not isinstance(value, str):
        return None
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        return None
    try:
        return date.fromisoformat(value).isoformat()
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


def compute_return_rate(
    prev_value: Any,
    prev_date: Any,
    new_value: Any,
    done_date: str,
) -> dict[str, Any]:
    """本次回传新算腐蚀速率：Decimal 三位半入，任一前提不满足 currentRate=null。"""
    delta_days: int | None = None
    done = _parse_strict_iso_date(done_date)
    if done is not None and isinstance(prev_date, str):
        prev_strict = _parse_strict_iso_date(prev_date)
        if prev_strict is not None:
            delta_days = (date.fromisoformat(done) - date.fromisoformat(prev_strict)).days
    prev_dec = _decimal_of(prev_value)
    new_dec = _decimal_of(new_value)
    if delta_days is None:
        return {"currentRate": None, "deltaDays": delta_days}
    if prev_dec is None or new_dec is None or prev_dec <= new_dec:
        return {"currentRate": None, "deltaDays": delta_days}
    if delta_days <= 0:
        return {"currentRate": None, "deltaDays": delta_days}
    years = Decimal(delta_days) / Decimal("365.25")
    if years < Decimal("0.05"):
        return {"currentRate": None, "deltaDays": delta_days}
    raw_rate = (prev_dec - new_dec) / years
    rate_dec = raw_rate.quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)
    return {"currentRate": float(rate_dec), "deltaDays": delta_days}


def return_numeric_suffix(return_id: Any) -> int | None:
    """取回传编号数字后缀（优先 ``-R<n>``，否则末尾连续数字）；无则 None。"""
    if not isinstance(return_id, str) or not return_id:
        return None
    matched = re.search(r"-R(\d+)$", return_id)
    if matched is None:
        matched = re.search(r"(\d+)$", return_id)
    return int(matched.group(1)) if matched else None


def return_sort_key(record: Any) -> tuple[str, str, int, int, str]:
    """回传统一时间序：``(doneDate, recordedAt, returnId 数字后缀)``。

    缺字段用空串/0；日期与 recordedAt 缺省/非法时按字典序回退（确定性，不抛异常）；
    returnId 非数字后缀回退整串字符串比较。元组最后一项以完整 returnId 打破并列。
    """
    item = record if isinstance(record, dict) else {}
    done = item.get("doneDate")
    recorded = item.get("recordedAt")
    done_key = done if isinstance(done, str) else ""
    recorded_key = recorded if isinstance(recorded, str) else ""
    return_id = item.get("returnId")
    return_id_text = return_id if isinstance(return_id, str) else ""
    numeric = return_numeric_suffix(return_id_text)
    if numeric is None:
        return (done_key, recorded_key, 0, 0, return_id_text)
    return (done_key, recorded_key, 1, numeric, return_id_text)


def _iter_loops(state: Any) -> list[dict[str, Any]]:
    loops = state.get("loops") if isinstance(state, dict) else None
    if isinstance(loops, dict):
        candidates = list(loops.values())
    elif isinstance(loops, list):
        candidates = list(loops)
    else:
        candidates = []
    return [loop for loop in candidates if isinstance(loop, dict)]


def recompute_source_history(state: dict[str, Any], cml_name: str, source: str) -> list[dict[str, Any]]:
    """重算某 ``(cmlName, thicknessSource)`` 全任务链并返回升序列表。

    扫描 ``state["loops"]`` 下所有任务的 ``returns``；只就地写匹配来源+CML 的记录：
    首条 previous/date/deltaDays/currentRate 全部 None，其余按同来源前一条重算。
    其它 CML/来源记录不改动。
    """
    matched: list[dict[str, Any]] = []
    for loop in _iter_loops(state):
        tasks = loop.get("tasks")
        if not isinstance(tasks, list):
            continue
        for task in tasks:
            if not isinstance(task, dict):
                continue
            returns = task.get("returns")
            if not isinstance(returns, list):
                continue
            for record in returns:
                if not isinstance(record, dict):
                    continue
                if record.get("cmlName") != cml_name or record.get("thicknessSource") != source:
                    continue
                matched.append(record)

    ordered = sorted(matched, key=return_sort_key)
    for index, record in enumerate(ordered):
        if index == 0:
            record["previousThickness"] = None
            record["previousDate"] = None
            record["deltaDays"] = None
            record["currentRate"] = None
            continue
        previous = ordered[index - 1]
        prev_value = previous.get("measuredThickness")
        prev_date = previous.get("doneDate")
        rate_info = compute_return_rate(
            prev_value, prev_date, record.get("measuredThickness"), record.get("doneDate")
        )
        prev_num = _finite_number(prev_value)
        record["previousThickness"] = float(prev_num) if prev_num is not None else None
        record["previousDate"] = prev_date if isinstance(prev_date, str) and prev_date else None
        record["deltaDays"] = rate_info["deltaDays"]
        record["currentRate"] = rate_info["currentRate"]
    return ordered
