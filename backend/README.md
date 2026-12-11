# 后端服务（骨架）

FastAPI + Uvicorn 的最小可运行服务，**暂无业务接口**，只提供健康检查与版本信息。
虚拟环境在 `backend/.venv`（独立于系统 Python，不提交仓库）。

## 启动

```powershell
cd backend

# 首次：创建虚拟环境并安装依赖
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt

# 启动（开发，带热重载）
.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

- 服务：<http://127.0.0.1:8000>
- 健康检查：<http://127.0.0.1:8000/api/health>
- 交互文档：<http://127.0.0.1:8000/docs>

## 目录

```
backend/
├─ .venv/                 虚拟环境（已 gitignore）
├─ app/
│  ├─ main.py             FastAPI 应用、CORS、路由挂载
│  ├─ config.py           Settings：从环境变量读配置
│  └─ api/
│     ├─ __init__.py
│     └─ routes.py        /api/health、/api/version
├─ requirements.txt       固定版本
├─ .env.example           环境变量样例
└─ README.md
```

## 约定

- 所有业务接口挂在 `/api` 前缀下；后续按域拆 `app/api/equipment.py`、`circuit.py`、`ech.py`，在 `app/api/__init__.py` 汇总。
- 配置一律走 `app/config.py` 的 `settings`，不散落 `os.getenv`。
- 前端 Vite 已配置 `/api` 代理到 `http://127.0.0.1:8000`，联调时前端写 `fetch('/api/...')` 即可。

## 后续可加

1. 数据层：SQLite/PostgreSQL + SQLAlchemy（先建 `equipment / circuit / ech / barrier` 四张表）
2. 接口：设备、回路、屏障的只读列表，与前端 mock 数据对齐
3. 鉴权：JWT 或 OAuth2 密码模式
4. 迁移：Alembic
