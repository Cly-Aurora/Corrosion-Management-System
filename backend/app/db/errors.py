"""数据层显式异常定义。"""
from __future__ import annotations


class SchemaVersionError(RuntimeError):
    """数据库 Alembic 版本缺失或与代码 head 不一致。"""
