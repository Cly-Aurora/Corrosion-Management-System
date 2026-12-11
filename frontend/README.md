# IMS-PEI 原型 · 前端工程

Vite + 原生 ES 模块（无框架）。界面与数据来自视频抽帧还原，展示内容未改动。

## 快速开始

```bash
npm install
npm run dev      # http://127.0.0.1:5173
npm run build    # 产物 dist/
npm run preview  # 预览 dist
```

`dist/` 是纯静态产物（`base: './'`），可直接部署到 Nginx / IIS / OSS 子目录。

## 目录结构

```
frontend/
├─ index.html              唯一入口，只加载 src/main.js
├─ vite.config.js          base './'、dev 5173、Windows 下的轮询 watch
├─ package.json            dev / build / preview
└─ src/                    （约 4300 行）
   ├─ main.js              装配顺序：样式 → 数据 → 图表 → 视图 → 功能模块 → 启动
   ├─ styles/theme.css     全部样式（设计令牌 + 组件）
   ├─ data/db.js           1001 行，mock 数据 + C005 真实台账（export default DB）
   ├─ lib/charts.js        SVG 图表 helper（export default Charts）
   ├─ core/
   │  ├─ store.js          state（路由/折叠/弹窗）+ ui（eCH/测量集/屏障局部状态）
   │  ├─ ui.js             $ $$ esc statusChip toast crumbs pageHead tabsHTML
   │  │                    section grid gridTools modalHTML
   │  ├─ shell.js          NAV、顶栏与整体外壳
   │  ├─ router.js         hash 路由 + 视图注册表 + render()
   │  └─ registry.js       跨域扩展点 define/use
   ├─ views/               按域拆分的页面（每个文件自己 registerRoutes）
   │  ├─ shared.js         defRows hxDiagram scheduleTable cmlGrid measurementSetGrid
   │  │                    circuitSpecsInner corrosionMiniTable dmMiniTable iowMiniTable
   │  │                    dashMenuHTML emptyDashboard
   │  ├─ dashboard.js      看板外壳 + CMF - 现代化
   │  ├─ rbi-view.js       看板 RBI 视图
   │  ├─ inspector.js      看板巡检视图
   │  ├─ equipment.js      设备列表/详情 + 6 个页签
   │  ├─ circuit.js        回路列表/详情 + CML 网格 + 测量集网格
   │  ├─ loop.js           腐蚀回路列表/详情（mock 回路）
   │  ├─ loop-ledger.js    C005 台账回路（整页滚动）
   │  ├─ eva.js            EVA 四段 + 图表
   │  ├─ cmf.js            CMF 清单
   │  ├─ knowledge.js      知识库占位
   │  └─ generic.js        通用列表（floc/cml/components/schedules/condition/rbi/reports）
   └─ app/
      ├─ flows.js          eCH、CAIR、测量集、设备总览、RBI 关联卡片
      ├─ barriers.js       屏障清单与屏障处理面板
      └─ events.js         全局事件（弹窗、标签页、下拉、表格过滤）
```

## 架构约定

- **视图注册表**：每个视图文件底部调用 `registerRoutes({...})`，`router.render()` 只查表分发，新增页面不改路由代码。
- **无全局变量**：跨模块一律 `import/export`，`window` 上不挂业务对象。
- **跨域调用**：视图间若互相调用会成环（看板取设备总览、回路详情取 RBI 卡片、弹窗保存交给 eCH），统一走 `core/registry.js` 的 `define/use`。
- **状态**：`state` 管路由/外壳；`ui` 管功能模块的交互状态，都在 `core/store.js`。

## 后续可选

1. 视图内再抽组件（`defRows`、CML 网格、测量集网格、时间轴、状态 chip 组）
2. 路由级懒加载（`import()`），首屏只加载看板
3. 若表单/表格交互继续变复杂，再评估 React/Vue；纯展示页用模板字符串更轻

## 路由（hash 模式，无需服务端配置）

```
#/home                 仪表板（CMF - 现代化 / 设备总览 / RBI / 巡检）
#/cmf                  腐蚀管理清单
#/barriers?status=red  屏障清单
#/loops                腐蚀回路清单
#/loop/C005            台账导入的真实回路（整页滚动）
#/loop/INPEXS4-CEMD    原型 mock 回路（页签切换）
#/ech/ECH-0001285      条件历史 eCH
#/cair/CARE-000441     CAIR 详情
#/mset/new             测量集配置器
#/mset/SE1198M15739    测量集录入
#/circuit/C-000199-A   回路详情
#/equipment/E000199    设备详情
#/eva/C-000199-A       EVA 极值分析
#/kb                   知识库（占位）
```
