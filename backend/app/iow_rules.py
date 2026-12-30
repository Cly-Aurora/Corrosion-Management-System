"""IOW 周粒度 / 月度评估纯规则引擎（无 DB / FastAPI 依赖）。

规则口径：
- 最小评估单元：完整 ISO 自然周（周一~周日，时区固定 Asia/Shanghai），排除当前进行中周。
- 已移除「停开工/水洗排除」规则；缺失周（valid=False 或无数据）留空，不补 0。
- 去毛刺稳健周极值：单周样本数 >= 20 取 nearest-rank P95 / P5；< 20 取原始 max / min。
- A1（月评，A 类待审批任务）：近 4 个完整自然周中有效周 >= 3 且越限周 >= 3。
- A2（周评即时触发，A 类待审批任务）：末尾连续 2 个完整自然周均有效且稳健最坏值超限 >= 10%。
- B1（月评，仅 B 类预警不自动建任务）：末尾连续 3 个有效周严格单调、累计变幅 >= 限值 5%、最新逼近 90% / 110%。
- A 覆盖 B：同时命中时仅触发 A，B1 预警标记为 SUPERSEDED。
"""
from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Any
from zoneinfo import ZoneInfo

EPS = 1e-9
TZ_SHANGHAI = ZoneInfo("Asia/Shanghai")


def _to_float(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        s = str(value).strip()
        if not s:
            return None
        num = float(s)
        return num if math.isfinite(num) else None
    except (ValueError, TypeError):
        return None


def _text(value: Any) -> str:
    return "" if value is None else str(value).strip()


def _shanghai_now(now: datetime | None = None) -> datetime:
    if now is None:
        return datetime.now(TZ_SHANGHAI)
    if now.tzinfo is None:
        return now.replace(tzinfo=timezone.utc).astimezone(TZ_SHANGHAI)
    return now.astimezone(TZ_SHANGHAI)


def iso_week_key(dt: datetime) -> str:
    dt_sh = _shanghai_now(dt)
    iso_year, iso_week, _ = dt_sh.isocalendar()
    return f"{iso_year}-W{iso_week:02d}"


def current_iso_week_key(now: datetime | None = None) -> str:
    return iso_week_key(_shanghai_now(now))


def nearest_rank_percentile(values: list[Any], p: float) -> float | None:
    """nearest-rank 分位数（p 取 0~100）。"""
    nums = sorted(v for v in (_to_float(x) for x in (values or [])) if v is not None)
    if not nums:
        return None
    pct = max(0.0, min(100.0, float(p)))
    rank = max(1, math.ceil((pct / 100.0) * len(nums)))
    return nums[min(len(nums) - 1, rank - 1)]


def normalize_week_bucket(raw: Any, index: int = 0) -> dict[str, Any]:
    """归一化单周数据桶；显式忽略任何历史 excluded 字段（已移除停开工/水洗排除规则）。"""
    if not isinstance(raw, dict):
        return {
            "label": f"W{49 + index}",
            "span": "",
            "valid": False,
            "hasExcursion": False,
            "rawMin": None,
            "rawMax": None,
            "robustLow": None,
            "robustHigh": None,
            "sampleCount": 0,
        }

    label = _text(raw.get("label") or raw.get("week") or f"W{49 + index}")
    span = _text(raw.get("span") or raw.get("dateRange"))
    raw_min = _to_float(raw.get("rawMin") if raw.get("rawMin") is not None else raw.get("rawLow"))
    raw_max = _to_float(raw.get("rawMax") if raw.get("rawMax") is not None else raw.get("rawHigh"))
    robust_low = _to_float(raw.get("robustLow"))
    robust_high = _to_float(raw.get("robustHigh"))
    sample_count_raw = _to_float(raw.get("sampleCount"))
    sample_count = int(sample_count_raw) if sample_count_raw is not None and sample_count_raw >= 0 else 0

    samples = raw.get("samples")
    if isinstance(samples, list):
        nums = sorted(v for v in (_to_float(x) for x in samples) if v is not None)
        sample_count = len(nums)
        if len(nums) >= 20:
            robust_high = nearest_rank_percentile(nums, 95)
            robust_low = nearest_rank_percentile(nums, 5)
        elif len(nums) > 0:
            robust_high = nums[-1]
            robust_low = nums[0]
        else:
            robust_high = None
            robust_low = None
        if raw_min is None and nums:
            raw_min = nums[0]
        if raw_max is None and nums:
            raw_max = nums[-1]
    else:
        if raw_min is None and robust_low is not None:
            raw_min = robust_low
        if raw_max is None and robust_high is not None:
            raw_max = robust_high
        if robust_low is None and raw_min is not None:
            robust_low = raw_min
        if robust_high is None and raw_max is not None:
            robust_high = raw_max

    if raw_min is not None and raw_max is not None and raw_max < raw_min:
        raw_min, raw_max = raw_max, raw_min
    if robust_low is not None and robust_high is not None and robust_high < robust_low:
        robust_low, robust_high = robust_high, robust_low

    explicit_invalid = raw.get("valid") is False
    has_data = (robust_high is not None) or (robust_low is not None) or bool(raw.get("hasExcursion"))
    valid = (not explicit_invalid) and has_data
    has_excursion = valid and bool(raw.get("hasExcursion"))

    return {
        "label": label,
        "span": span,
        "valid": valid,
        "hasExcursion": has_excursion,
        "rawMin": raw_min if valid else None,
        "rawMax": raw_max if valid else None,
        "robustLow": robust_low if valid else None,
        "robustHigh": robust_high if valid else None,
        "sampleCount": sample_count,
    }


def _normalize_status_label(iow: dict[str, Any]) -> str:
    raw = _text(iow.get("status"))
    has_value = _text(iow.get("value")) != ""
    if raw in ("越界", "偏离", "正常"):
        return raw
    if not has_value or raw == "未知" or not raw:
        return "未接 PI"
    return raw


def _build_window_key(weeks: list[dict[str, Any]], cur_week: str) -> str:
    labels = [w["label"] for w in weeks if _text(w.get("label"))]
    if len(labels) >= 2:
        return f"{labels[0]}..{labels[-1]}"
    if len(labels) == 1:
        return labels[0]
    return f"{cur_week}:empty"


def evaluate_iow_monthly_4_weeks(
    iow: dict[str, Any] | None,
    *,
    now: datetime | None = None,
) -> dict[str, Any]:
    """评估近 4 个完整自然周（Asia/Shanghai，排除进行中周，无停开工/水洗排除）。"""
    obj = iow if isinstance(iow, dict) else {}
    now_sh = _shanghai_now(now)
    cur_week = iso_week_key(now_sh)

    raw_list = obj.get("weeklySeries")
    if not isinstance(raw_list, list):
        raw_list = obj.get("weeks") if isinstance(obj.get("weeks"), list) else []

    complete_raw: list[dict[str, Any]] = []
    for item in raw_list:
        if not isinstance(item, dict):
            continue
        if item.get("inProgress") is True:
            continue
        item_label = _text(item.get("label") or item.get("week"))
        if item_label and item_label == cur_week:
            continue
        complete_raw.append(item)

    complete_raw = complete_raw[-4:]
    buckets = [normalize_week_bucket(item, idx) for idx, item in enumerate(complete_raw)]
    valid_buckets = [b for b in buckets if b["valid"]]
    valid_weeks = len(valid_buckets)
    excursion_weeks = sum(1 for b in valid_buckets if b["hasExcursion"])

    i_max = _to_float(obj.get("iMax"))
    i_min = _to_float(obj.get("iMin"))
    status = _normalize_status_label(obj)

    # A1：近 4 个完整自然周中有效周 >= 3 且越限周 >= 3
    a1 = valid_weeks >= 3 and excursion_weeks >= 3

    # A2：末尾连续 2 个完整自然周均有效且稳健最坏值超限 >= 10%
    a2 = False
    if len(buckets) >= 2:
        w1, w2 = buckets[-2], buckets[-1]
        if w1["valid"] and w2["valid"]:
            upper_hit = (
                i_max is not None
                and w1["robustLow"] is not None
                and w2["robustLow"] is not None
                and w1["robustLow"] + EPS >= i_max * 1.10
                and w2["robustLow"] + EPS >= i_max * 1.10
            )
            lower_hit = (
                i_min is not None
                and w1["robustHigh"] is not None
                and w2["robustHigh"] is not None
                and w1["robustHigh"] - EPS <= i_min * 0.90
                and w2["robustHigh"] - EPS <= i_min * 0.90
            )
            a2 = upper_hit or lower_hit

    # B1：末尾连续 3 个自然周均有效、严格单调、累计变幅 >= 限值 5%、最新逼近 90% / 110%
    b1 = False
    if len(buckets) >= 3:
        b0, b1w, b2 = buckets[-3], buckets[-2], buckets[-1]
        if b0["valid"] and b1w["valid"] and b2["valid"]:
            upper_trend = (
                i_max is not None
                and i_max > 0
                and b0["robustHigh"] is not None
                and b1w["robustHigh"] is not None
                and b2["robustHigh"] is not None
                and b0["robustHigh"] < b1w["robustHigh"] < b2["robustHigh"]
                and (b2["robustHigh"] - b0["robustHigh"]) + EPS >= i_max * 0.05
                and b2["robustHigh"] + EPS >= i_max * 0.90
            )
            lower_trend = (
                i_min is not None
                and i_min > 0
                and b0["robustLow"] is not None
                and b1w["robustLow"] is not None
                and b2["robustLow"] is not None
                and b0["robustLow"] > b1w["robustLow"] > b2["robustLow"]
                and (b0["robustLow"] - b2["robustLow"]) + EPS >= i_min * 0.05
                and b2["robustLow"] - EPS <= i_min * 1.10
            )
            b1 = upper_trend or lower_trend

    has_a = a1 or a2
    rule_class = "A" if has_a else ("B" if b1 else "NONE")
    active_rule = "A2" if a2 else ("A1" if a1 else ("B1" if b1 else ""))
    b1_status = ("SUPERSEDED" if has_a else "ACTIVE") if b1 else "NONE"
    superseded = has_a and b1

    summary = f"{excursion_weeks}/4 周"
    badge = "正常"
    badge_tone = "green"
    sub = f"有效 {valid_weeks}/4 周 · 月评正常"

    if valid_weeks == 0:
        summary = "0/4 周"
        if status == "未接 PI":
            badge = "待接入"
            badge_tone = "grey"
            sub = "待接 PI 时序"
        else:
            badge = "手工评估"
            badge_tone = "red" if status == "越界" else ("amber" if status == "偏离" else "blue")
            sub = "未接 4 周时序"
    elif a2:
        summary = "连2周严超"
        badge = "A2 严重超限"
        badge_tone = "red"
        sub = f"{excursion_weeks}/4 周 · A类待审" + (" · B1已覆盖" if superseded else "")
    elif a1:
        summary = f"{excursion_weeks}/4 周"
        badge = "A1 越限"
        badge_tone = "red"
        sub = "月评命中 · A类待审" + (" · B1已覆盖" if superseded else "")
    elif b1:
        summary = f"{excursion_weeks}/4 周"
        badge = "B1 末3周趋势"
        badge_tone = "amber"
        sub = "B类预警 · 可转任务"
    elif valid_weeks < 3:
        summary = f"{excursion_weeks}/4 周"
        badge = "有效周不足"
        badge_tone = "grey"
        sub = f"有效 {valid_weeks}/4 周"

    return {
        "windowKey": _build_window_key(buckets, cur_week),
        "timezone": "Asia/Shanghai",
        "evaluatedAt": now_sh.isoformat(timespec="seconds"),
        "validWeeks": valid_weeks,
        "excursionWeeks": excursion_weeks,
        "a1": a1,
        "a2": a2,
        "b1": b1,
        "ruleClass": rule_class,
        "activeRule": active_rule,
        "b1Status": b1_status,
        "superseded": superseded,
        "summary": summary,
        "badge": badge,
        "badgeTone": badge_tone,
        "sub": sub,
        "weeks": buckets,
    }
