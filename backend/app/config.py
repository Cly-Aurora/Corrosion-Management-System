"""应用配置：从环境变量读取，带默认值。

后续接数据库、鉴权等配置时，都在这里扩展，避免散落在各处。
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field


def _split(value: str) -> list[str]:
    return [item.strip() for item in value.split(",") if item.strip()]


def to_sqlalchemy_database_url(url: str) -> str:
    """将 postgresql:// 或 postgres:// 转换为 SQLAlchemy psycopg3 方言 URL。"""
    text = str(url or "").strip()
    if text.startswith("postgresql+psycopg://"):
        return text
    if text.startswith("postgresql://"):
        return "postgresql+psycopg://" + text[len("postgresql://"):]
    if text.startswith("postgres://"):
        return "postgresql+psycopg://" + text[len("postgres://"):]
    return text


def get_sqlalchemy_database_url(dsn: str | None = None) -> str:
    """动态读取当前有效的数据库连接串并转换为 SQLAlchemy URL。"""
    raw = dsn if dsn is not None else os.getenv("DATABASE_URL", settings.database_url)
    return to_sqlalchemy_database_url(raw)


@dataclass(frozen=True)
class Settings:
    app_name: str = "IMS-PEI Backend"
    version: str = "0.1.0"
    env: str = field(default_factory=lambda: os.getenv("APP_ENV", "dev"))
    host: str = field(default_factory=lambda: os.getenv("APP_HOST", "127.0.0.1"))
    port: int = field(default_factory=lambda: int(os.getenv("APP_PORT", "8080")))
    database_url: str = field(
        default_factory=lambda: os.getenv(
            "DATABASE_URL",
            "postgresql://pdm:40c101ef73a1a1ac401945e785b77fcd@127.0.0.1:15432/ims_corrosion",
        )
    )
    # 前端开发服务器地址，生产环境改成实际域名
    cors_origins: list[str] = field(
        default_factory=lambda: _split(
            os.getenv(
                "CORS_ORIGINS",
                "http://127.0.0.1:5174,http://localhost:5174",
            )
        )
    )

    @property
    def sqlalchemy_database_url(self) -> str:
        return to_sqlalchemy_database_url(self.database_url)


settings = Settings()
