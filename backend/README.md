# IMS-PEI 腐蚀管理系统后端

FastAPI + Uvicorn + SQLAlchemy 2.0 + Alembic + PostgreSQL（独立数据库 `ims_corrosion`）。
虚拟环境在 `backend/.venv`（独立于系统 Python，不提交仓库）。

## 启动

```powershell
cd backend

# 首次：创建虚拟环境并安装依赖
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt

# 显式迁移数据库 schema（应用启动不会自动建表或改表）
.venv\Scripts\python.exe -m alembic current
.venv\Scripts\python.exe -m alembic upgrade head
.venv\Scripts\python.exe -m alembic check

# 启动（开发，带热重载，端口 8080；前端 Vite 5174 代理到 8080）
.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8080
```

- 服务：<http://127.0.0.1:8080>
- 健康检查：<http://127.0.0.1:8080/api/health>
- 交互文档：<http://127.0.0.1:8080/docs>

## 数据层架构（SQLAlchemy 2.0 + Alembic）

- **20 张规范化表**：1 张标准参考字典（`damage_mechanisms`，29 条 GB/T 30579-2022 第 5 章条款）+ 19 张业务/子表（`corrosion_loops`、`loop_mechanism_entries`、`loop_members`、`loop_iows`、`iow_linked_mechanisms`、`equipment_assets`、`condition_units`、`condition_reviews`、`multi_medium_reviews`、`unit_recognitions`、`recognition_mechanisms`、`cml_points`、`ech_records`、`inspection_tasks`、`task_condition_units`、`task_returns`、`task_due_date_history`、`task_trigger_evidence`、`task_verification_results`）。
- **每请求事务**：移除进程级全局 `WORKSPACE_STATE`，由 FastAPI 依赖 `get_workspace_read` / `get_workspace_write` 提供 `WorkspaceUnitOfWork`。写请求获取 PostgreSQL `pg_advisory_xact_lock` 序列化并发写，显式 `commit()` 生效，异常或未提交自动回滚。
- **启动守卫**：应用 lifespan 只读执行 `verify_schema_at_head()`；数据库未迁移或版本落后时拒绝启动，绝不隐式执行 DDL。如需跳过（仅测试桩场景），设环境变量 `SKIP_SCHEMA_CHECK=1`。
- **连接串**：通过 `DATABASE_URL` 配置，`app.config.to_sqlalchemy_database_url()` 自动将 `postgresql://` 转为 `postgresql+psycopg://`；`alembic.ini` 中不硬编码任何凭据。

## 旧 JSONB 数据迁移与回滚手册

> 正式对 live `ims_corrosion` `public` 执行切换（Task 7）前，须先获得用户明确授权并停写。

1. **只读备份**：导出全量 JSON 快照并记录 SHA-256（可选同时执行 `pg_dump`），存至 `backups/`。
2. **执行 schema 升级**（保留旧表并重命名为 `legacy_*`，绝不删旧表）：
   ```powershell
   .venv\Scripts\python.exe -m alembic upgrade 0002_seed_damage_mechanisms
   ```
3. **试导入（零写入，默认 `--dry-run`）**：
   ```powershell
   .venv\Scripts\python.exe -m app.db.legacy_import --dry-run
   ```
4. **正式导入（单事务 + 往返 deep_equal 校验，差异非空自动回滚）**：
   ```powershell
   .venv\Scripts\python.exe -m app.db.legacy_import --apply --report-out import-report.json
   ```
5. **验收与清理**：验收通过并确认备份可用后，另起不可逆 cleanup revision（如 `0003_drop_legacy_jsonb.py`）删除 `legacy_*` 表。
6. **回滚**：停新后端 → 若尚未执行 drop revision，可执行 `alembic downgrade base` 将 `legacy_*` 恢复为原表名并切回旧代码；或按 `backups/` 快照恢复。

## E0901 测厚 Mock 重置（维护工具，无 API 路由）

仅清理无来源旧测厚回传/对应 eCH、按用户授权改写 `TASK-C005-02` 的 `ECH-0001286` 证据引用并写 `echCleanup` 审计，再为 `CML-E0901-筒体` 生成 14 条四来源 Mock（`TASK-C005-01`）。不改封头/其它设备，不新建任务/CML，不改 seed/schema。

```powershell
# 默认 dry-run：只读计算并打印报告，不写库、不写备份
.venv\Scripts\python.exe -m app.thickness_mock --dry-run --backup-dir backups
# 显式 apply：事务锁内先备份原 state，再应用并单次 commit
.venv\Scripts\python.exe -m app.thickness_mock --apply --backup-dir backups
```

- 备份文件：`backups/thickness-mock-reset-<YYYYMMDD-HHMMSS>.json`（同名已存在时自动追加序号，不覆盖）；报告输出 `backupPath` 与 `backupSha256`。
- 备份只保存 apply 前的原 state，**没有自动回滚**；如需恢复须停写后按备份原 state 人工恢复并记录。任何校验/引用异常或备份失败都会 rollback、不提交。
- `DATABASE_URL` 指向哪个库就操作哪个库；运行前先只读盘点并按报告核对。测试均使用隔离的 `corrosion_test_*` schema。

## 测试隔离

所有 pytest 会话在 `tests/conftest.py` 中动态创建一次性 PostgreSQL schema（`corrosion_test_<hex>`），执行 `alembic upgrade head`，测试结束后 `dispose_engines()` 并 `DROP SCHEMA ... CASCADE`，绝不接触 live `public` schema。

```powershell
.venv\Scripts\pytest.exe -q
```
