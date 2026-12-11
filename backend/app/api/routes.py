"""API 路由骨架。

现在只有健康检查与版本信息；业务接口按域挂到这里，例如：
    from .api import routes as api_routes
    app.include_router(api_routes.router, prefix="/api")
后续建议按域拆分：api/equipment.py、api/circuit.py、api/ech.py …
"""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter

from ..config import settings

router = APIRouter()


@router.get("/health", summary="健康检查")
def health() -> dict:
    return {
        "status": "ok",
        "service": settings.app_name,
        "version": settings.version,
        "env": settings.env,
        "time": datetime.now(timezone.utc).isoformat(),
    }


@router.get("/version", summary="版本信息")
def version() -> dict:
    return {"name": settings.app_name, "version": settings.version, "env": settings.env}
