"""IMS-PEI 后端服务入口。

启动：
    cd backend
    .venv\\Scripts\\python -m uvicorn app.main:app --reload --port 8000

文档：http://127.0.0.1:8000/docs
"""
from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .api import routes as api_routes
from .config import settings

app = FastAPI(
    title=settings.app_name,
    version=settings.version,
    description="IMS-PEI 原型后端（骨架，暂无业务接口）",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_routes.router, prefix="/api", tags=["system"])


@app.get("/", summary="服务信息", tags=["system"])
def root() -> dict:
    return {
        "service": settings.app_name,
        "version": settings.version,
        "docs": "/docs",
        "health": "/api/health",
    }
