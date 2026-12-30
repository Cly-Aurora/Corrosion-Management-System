"""工况操作温度值：单值保持数值，进/出两端值保存规范字符串 "A/B"。"""
from __future__ import annotations

import math
import re
from decimal import Decimal, InvalidOperation
from typing import Any

_NUMBER_TOKEN = r"[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?"
_SINGLE_RE = re.compile(rf"^{_NUMBER_TOKEN}$")
_PAIR_RE = re.compile(rf"^({_NUMBER_TOKEN})\s*/\s*({_NUMBER_TOKEN})$")
_LABELED_PAIR_RE = re.compile(rf"^进\s*({_NUMBER_TOKEN})\s*/\s*出\s*({_NUMBER_TOKEN})$")
_TRAILING_UNIT_RE = re.compile(r"\s*(?:℃|°C)\s*$")


def _finite(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float, Decimal)):
        try:
            num = float(value)
        except (TypeError, ValueError, OverflowError):
            return None
        return num if math.isfinite(num) else None
    return None


def _canonical_number(value: float) -> str:
    if value == 0:
        return "0"
    try:
        dec = Decimal(str(value))
    except (InvalidOperation, ValueError):
        return str(value)
    return format(dec.normalize(), "f") if dec.is_finite() else str(value)


def _parse_pair_tokens(first: str, second: str) -> tuple[str, float, float] | None:
    a, b = float(first), float(second)
    if not (math.isfinite(a) and math.isfinite(b)):
        return None
    return f"{_canonical_number(a)}/{_canonical_number(b)}", a, b


def parse_temperature_storage(raw: Any) -> float | str | None:
    """输入/存储值规范：单值→float；两端→规范字符串；非法→None。"""
    numeric = _finite(raw)
    if numeric is not None:
        return numeric
    if not isinstance(raw, str):
        return None
    text = raw.strip()
    if not text:
        return None
    if _SINGLE_RE.fullmatch(text):
        num = _finite(float(text))
        return num
    match = _PAIR_RE.fullmatch(text) or _LABELED_PAIR_RE.fullmatch(text)
    if match:
        pair = _parse_pair_tokens(match.group(1), match.group(2))
        return pair[0] if pair else None
    return None


def parse_temperature_prefill(raw: Any) -> float | str | None:
    """台账预填兼容尾随 ℃/°C；其余与用户输入同口径。"""
    if isinstance(raw, str):
        return parse_temperature_storage(_TRAILING_UNIT_RE.sub("", raw.strip()))
    return parse_temperature_storage(raw)


def temperature_pair(raw: Any) -> tuple[float, float] | None:
    """仅两端值返回原始顺序的 (进,出)；单值/非法返回 None。"""
    if _finite(raw) is not None:
        return None
    if not isinstance(raw, str):
        return None
    text = raw.strip()
    match = _PAIR_RE.fullmatch(text) or _LABELED_PAIR_RE.fullmatch(text)
    if not match:
        return None
    try:
        a, b = float(match.group(1)), float(match.group(2))
    except ValueError:
        return None
    return (a, b) if math.isfinite(a) and math.isfinite(b) else None


def temperature_bounds(raw: Any) -> tuple[float, float] | None:
    """返回 (min,max)；单值两端相同；非法返回 None。"""
    pair = temperature_pair(raw)
    if pair is not None:
        return (min(pair), max(pair))
    parsed = parse_temperature_storage(raw)
    if isinstance(parsed, (int, float)) and not isinstance(parsed, bool):
        return (float(parsed), float(parsed))
    if isinstance(parsed, str):
        pair = temperature_pair(parsed)
        if pair is not None:
            return (min(pair), max(pair))
    return None


def canonical_temperature(raw: Any) -> str | None:
    """指纹/等价比较用文本：旧单值规范与历史完全一致，两端值规范 "A/B"。"""
    parsed = parse_temperature_storage(raw)
    if isinstance(parsed, str):
        return parsed
    if isinstance(parsed, (int, float)) and not isinstance(parsed, bool):
        return _canonical_number(float(parsed))
    return None
