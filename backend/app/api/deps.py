"""FastAPI 每请求工作区依赖注入。"""
from __future__ import annotations

from typing import Generator

from ..db.session import get_session_factory
from ..db.workspace_uow import WorkspaceUnitOfWork


def get_workspace_read() -> Generator[WorkspaceUnitOfWork, None, None]:
    """只读请求：独立 Session，不加写锁，不提交。"""
    session = get_session_factory()()
    uow = WorkspaceUnitOfWork(session, write=False)
    try:
        yield uow
    finally:
        session.close()


def get_workspace_write() -> Generator[WorkspaceUnitOfWork, None, None]:
    """写请求：独立 Session + PostgreSQL 事务咨询锁；显式 commit 生效，未提交/异常自动回滚。"""
    session = get_session_factory()()
    uow = WorkspaceUnitOfWork(session, write=True)
    try:
        yield uow
    except Exception:
        uow.rollback()
        raise
    finally:
        if not uow.committed and not uow.rolled_back:
            uow.rollback()
        session.close()
