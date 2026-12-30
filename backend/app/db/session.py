"""SQLAlchemy 2.0 惰性 Engine / Session 管理与只读版本检查。

本模块在 import 时不会建立任何数据库连接，也不会执行任何 DDL。
"""
from __future__ import annotations

from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.orm import Session, sessionmaker

from ..config import get_sqlalchemy_database_url
from .errors import SchemaVersionError

_ENGINES: dict[str, Engine] = {}
_BACKEND_DIR = Path(__file__).resolve().parents[2]


def create_db_engine(url: str | None = None, *, pool_pre_ping: bool = True) -> Engine:
    resolved = get_sqlalchemy_database_url(url)
    return create_engine(resolved, pool_pre_ping=pool_pre_ping, future=True)


def get_engine(url: str | None = None) -> Engine:
    resolved = get_sqlalchemy_database_url(url)
    engine = _ENGINES.get(resolved)
    if engine is None:
        engine = create_db_engine(resolved)
        _ENGINES[resolved] = engine
    return engine


def dispose_engines() -> None:
    """释放缓存 Engine（主要用于测试收尾）。"""
    for engine in list(_ENGINES.values()):
        engine.dispose()
    _ENGINES.clear()


def get_session_factory(engine: Engine | None = None) -> sessionmaker[Session]:
    target = engine if engine is not None else get_engine()
    return sessionmaker(
        bind=target,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
        future=True,
    )


@contextmanager
def get_session(engine: Engine | None = None) -> Iterator[Session]:
    factory = get_session_factory(engine)
    session = factory()
    try:
        yield session
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def expected_alembic_heads(alembic_ini: Path | None = None) -> set[str]:
    from alembic.config import Config
    from alembic.script import ScriptDirectory

    cfg_path = alembic_ini or (_BACKEND_DIR / "alembic.ini")
    cfg = Config(str(cfg_path))
    script = ScriptDirectory.from_config(cfg)
    return set(script.get_heads())


def current_alembic_revisions(engine: Engine) -> set[str]:
    with engine.connect() as conn:
        insp = inspect(conn)
        if not insp.has_table("alembic_version"):
            return set()
        rows = conn.execute(text("SELECT version_num FROM alembic_version")).fetchall()
    return {str(row[0]) for row in rows if row[0]}


def verify_schema_at_head(engine: Engine | None = None) -> None:
    """只读检查数据库 alembic_version 是否等于当前代码 head；绝不执行 DDL。"""
    target = engine if engine is not None else get_engine()
    expected = expected_alembic_heads()
    current = current_alembic_revisions(target)
    if not current:
        raise SchemaVersionError(
            f"数据库缺少 alembic_version（未迁移）。请先显式执行: alembic upgrade head（期望版本: {sorted(expected)}）"
        )
    if current != expected:
        raise SchemaVersionError(
            f"数据库 schema 版本不匹配：当前={sorted(current)}，期望={sorted(expected)}。请先执行 alembic upgrade head"
        )
