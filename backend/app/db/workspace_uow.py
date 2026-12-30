"""每请求生命周期的 WorkspaceUnitOfWork（替代进程级 WORKSPACE_STATE 全局字典）。"""
from __future__ import annotations

import copy
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from .repository import OrmWorkspaceRepository

# 固定 64-bit 事务级咨询锁键：序列化原型单工作区并发写，避免丢失更新；读不取锁。
WORKSPACE_ADVISORY_LOCK_KEY = 736190521


class WorkspaceUnitOfWork:
    """每请求工作区事务单元。"""

    def __init__(
        self,
        session: Session,
        *,
        write: bool = False,
        repo: OrmWorkspaceRepository | None = None,
    ) -> None:
        self.session = session
        self.write = write
        self._repo = repo or OrmWorkspaceRepository()
        self._committed = False
        self._rolled_back = False

        if self.write:
            self.session.execute(
                text("SELECT pg_advisory_xact_lock(:lock_key)"),
                {"lock_key": WORKSPACE_ADVISORY_LOCK_KEY},
            )

        self.state: dict[str, Any] = self._repo.load_state(self.session)
        self._base_state: dict[str, Any] | None = (
            copy.deepcopy(self.state) if self.write else None
        )

    @property
    def committed(self) -> bool:
        return self._committed

    @property
    def rolled_back(self) -> bool:
        return self._rolled_back

    def load_mechanisms(self) -> list[dict[str, Any]]:
        return self._repo.load_mechanisms(self.session)

    def commit(self) -> None:
        if not self.write:
            raise RuntimeError("只读 WorkspaceUnitOfWork 不允许 commit")
        if self._committed:
            return
        self._repo.sync_state(self.session, self.state, self._base_state)
        self.session.commit()
        self._committed = True

    def rollback(self) -> None:
        if not self._rolled_back:
            self.session.rollback()
            self._rolled_back = True
