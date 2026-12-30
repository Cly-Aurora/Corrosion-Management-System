"""规范化 ORM 工作区仓储。"""
from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from .workspace_mapper import load_mechanisms_from_session, orm_to_state, sync_state_to_orm


class OrmWorkspaceRepository:
    """只操作传入 SQLAlchemy Session 的无状态工作区仓储。"""

    def load_state(self, session: Session) -> dict[str, Any]:
        return orm_to_state(session)

    def sync_state(
        self,
        session: Session,
        state: dict[str, Any],
        base_state: dict[str, Any] | None = None,
    ) -> None:
        sync_state_to_orm(session, state, base_state)

    def load_mechanisms(self, session: Session) -> list[dict[str, Any]]:
        return load_mechanisms_from_session(session)
