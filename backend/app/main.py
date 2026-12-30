"""IMS-PEI 后端服务入口。

启动：
    cd backend
    .venv\\Scripts\\python -m uvicorn app.main:app --reload --port 8080

文档：http://127.0.0.1:8080/docs
"""
from __future__ import annotations

import os
from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .api import dashboard as api_dashboard
from .api import loops as api_loops
from .api import routes as api_routes
from .api.deps import get_workspace_read
from .config import settings
from .db.session import get_engine, verify_schema_at_head


@asynccontextmanager
async def _lifespan(application: FastAPI) -> AsyncIterator[None]:
    skip = os.getenv("SKIP_SCHEMA_CHECK", "").strip().lower() in ("1", "true", "yes")
    if not skip and get_workspace_read not in application.dependency_overrides:
        verify_schema_at_head(get_engine())
    yield


app = FastAPI(
    title=settings.app_name,
    version=settings.version,
    description="IMS-PEI 原型后端（腐蚀减薄 + 检验任务 + IOW）",
    lifespan=_lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_routes.router, prefix="/api", tags=["system"])
app.include_router(api_loops.router, prefix="/api")
app.include_router(api_dashboard.router, prefix="/api")


@app.get("/", summary="服务信息", tags=["system"])
def root() -> dict:
    return {
        "service": settings.app_name,
        "version": settings.version,
        "docs": "/docs",
        "health": "/api/health",
    }
