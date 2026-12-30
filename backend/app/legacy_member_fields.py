"""Retired loop-member fields cleanup.

“开停车注意事项”和回路成员“备注”已从业务与导入中移除；旧工作区数据在加载时
只清理 loops[*].members[*] 上的这两个字段，设备/管道规格备注等其它 note 不动。
"""
from __future__ import annotations

from typing import Any

RETIRED_LOOP_MEMBER_FIELDS = ("startup", "note")


def strip_retired_loop_member_fields(state: dict[str, Any]) -> bool:
    """Remove the retired fields in place; return whether anything was removed."""
    if not isinstance(state, dict):
        return False
    loops = state.get("loops")
    if not isinstance(loops, dict):
        return False

    changed = False
    for loop in loops.values():
        if not isinstance(loop, dict):
            continue
        members = loop.get("members")
        if not isinstance(members, list):
            continue
        for member in members:
            if not isinstance(member, dict):
                continue
            for field in RETIRED_LOOP_MEMBER_FIELDS:
                if field in member:
                    member.pop(field)
                    changed = True
    return changed
