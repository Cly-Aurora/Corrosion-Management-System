# Corrosion Management System · IMS-PEI 原型前端

Cenosco IMS PEI（资产完整性管理）教学视频的**高保真界面原型**，纯前端、可离线运行。
界面全中文，设备位号 / 回路编号 / 监测点编号等标识符保留原样。

> 非官方产品，仅用于演示与内部评审。

## 技术栈

- Vite 7 + 原生 ES 模块，无 UI 框架
- 纯模板字符串渲染，无运行时依赖
- hash 路由，构建产物可直接放任意静态目录

## 快速开始

```bash
cd frontend
npm install
npm run dev      # http://127.0.0.1:5173
npm run build    # 产物 frontend/dist
npm run preview  # 预览构建结果
```

## 目录

```
frontend/
├─ index.html            唯一入口，加载 src/main.js
├─ vite.config.js        base './'，dev 端口 5173
└─ src/
   ├─ main.js            装配：样式 → 数据 → 图表 → 视图 → 功能模块 → 启动
   ├─ styles/theme.css   全部样式
   ├─ data/db.js         mock 数据 + C005 真实腐蚀回路台账
   ├─ lib/charts.js      SVG 图表 helper
   ├─ core/              store / ui / shell / router / registry
   ├─ views/             dashboard、equipment、circuit、loop、loop-ledger、
   │                     eva、cmf、rbi-view、inspector、knowledge、generic、shared
   └─ app/               flows（eCH/CAIR/测量集）、barriers、events
```

详细的模块划分与架构约定见 [`frontend/README.md`](frontend/README.md)。

## 已实现的主要页面

| 模块 | 路由 |
|---|---|
| 仪表板（CMF - 现代化 / 设备总览 / RBI / 巡检） | `#/home` |
| 腐蚀管理清单 / 屏障清单与处理 | `#/cmf`、`#/barriers` |
| 腐蚀回路（mock 回路 + C005 台账回路整页滚动） | `#/loops`、`#/loop/C005` |
| 设备 / 回路 / 监测点 / 部件 / 检验计划 | `#/equipment`、`#/circuit`、`#/cml` … |
| 条件历史 eCH（三段式检验数据、CAIR、审批） | `#/ech/ECH-0001285` |
| 测量集配置器与录入 | `#/mset/new` |
| EVA 极值分析 | `#/eva/C-000199-A` |
| 知识库（占位） | `#/kb` |

## 许可

内部演示用途。
