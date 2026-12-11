"""应用配置：从环境变量读取，带默认值。

后续接数据库、鉴权等配置时，都在这里扩展，避免散落在各处。
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field


def _split(value: str) -> list[str]:
    return [item.strip() for item in value.split(",") if item.strip()]


@dataclass(frozen=True)
class Settings:
    app_name: str = "IMS-PEI Backend"
    version: str = "0.1.0"
    env: str = field(default_factory=lambda: os.getenv("APP_ENV", "dev"))
    host: str = field(default_factory=lambda: os.getenv("APP_HOST", "127.0.0.1"))
    port: int = field(default_factory=lambda: int(os.getenv("APP_PORT", "8000")))
    # 前端开发服务器地址，生产环境改成实际域名
    cors_origins: list[str] = field(
        default_factory=lambda: _split(
            os.getenv(
                "CORS_ORIGINS",
                "http://127.0.0.1:5173,http://localhost:5173",
            )
        )
    )


settings = Settings()
