import { rbiOverviewBody } from './rbi-view.js';
import { inspectorBody } from './inspector.js';
/* dashboard —— 从 app.js 拆出的视图域 */
import DB from '../data/db.js';
import Charts from '../lib/charts.js';
import { state } from '../core/store.js';
import { use } from '../core/registry.js';
import { esc } from '../core/ui.js';
import { dashMenuHTML, emptyDashboard } from './shared.js';
import { registerRoutes } from '../core/router.js';

function cmfDashboardBody() {
  const d = DB.dash;
  const k = d.kpi;
  const kpi = [
    ['红色屏障', k.red, '', 'red'], ['琥珀色屏障', k.amber, '', 'amber'], ['黄色屏障', k.yellow, '', ''],
    ['绿色屏障', k.green, '', 'green'], ['蓝色屏障', k.blue, '', 'blue'], ['全部屏障', k.all, '', 'all']
  ];
  return `
  <div class="modhead">
    <h2>CMF - 现代化</h2>
    <div class="scope">
      <span class="s"><b>组织单元：</b>培训</span><span class="s"><b>中心装置：</b>常减压</span>
      <span class="s"><b>位置：</b>200 单元</span><span class="s"><b>状态：</b>在役</span>
    </div>
    <div class="modtools">
      <span class="lnk" data-action="modal" data-modal="saveState">💾 保存看板状态</span>
      <span>⚙</span><span>⛶</span><span>⋯</span>
    </div>
  </div>
  <div style="padding:8px 12px;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:8px">
    <span style="font-size:12px;color:#3c4753">按年度显示屏障状态与风险趋势 <span style="color:#8b96a1;font-size:9px">▾</span></span>
    <span class="right small"><span style="color:#2b7cd3">▾ 展开</span> · ⋯</span>
  </div>
  <div class="dashgrid">
    <div class="colstack">
      <div class="chartcard kpicard" style="padding:0">
        <div class="kpis" style="border:0">
          ${kpi.map((x, i) => {
            const key = x[0].startsWith('红色') ? 'red' : x[0].startsWith('琥珀') ? 'amber' : x[0].startsWith('黄色') ? 'yellow' : x[0].startsWith('绿色') ? 'green' : x[0].startsWith('蓝色') ? 'blue' : '全部';
            return `<div class="kpi ${x[3]} ${i === 0 ? 'redtile' : ''} clickable" data-action="go" data-hash="#/barriers?status=${key}" title="查看${x[0]}清单"><div class="lab"><span class="dot ${x[0].startsWith('红色') ? 'red' : x[0].startsWith('琥珀') ? 'amber' : x[0].startsWith('绿色') ? 'green' : 'blue'}"></span>${x[0]}</div>
            <div class="val">${x[1]}</div><div class="foot">本月 · 点击下钻 →</div></div>`;
          }).join('')}
        </div>
      </div>
      <div class="chartcard">
        <h4>红色屏障类型与风险</h4><div class="sub">按屏障类型统计的风险等级</div>
        ${Charts.stackedBar(d.redTypes.map(x => x.label), [
          { name: '无', color: '#d9d9d9', values: d.redTypes.map(x => x.none) },
          { name: '黄色', color: '#e8d64a', values: d.redTypes.map(x => x.yellow) },
          { name: '蓝色', color: '#4472c4', values: d.redTypes.map(x => x.blue) },
          { name: '浅蓝', color: '#9dc3e6', values: d.redTypes.map(x => x.lightblue) },
          { name: '红色', color: '#c0504d', values: d.redTypes.map(x => x.red) }
        ], { width: 520, height: 250, rotate: true })}
        <div class="legend"><span><i style="background:#d9d9d9"></i>无</span><span><i style="background:#e8d64a"></i>黄色</span><span><i style="background:#4472c4"></i>蓝色</span><span><i style="background:#9dc3e6"></i>浅蓝</span><span><i style="background:#c0504d"></i>红色</span></div>
      </div>
    </div>

    <div class="colstack">
      <div class="chartcard">
        <h4>全部屏障状态 *</h4><div class="sub">按设备类别统计的屏障数量</div>
        ${Charts.stackedBar(d.barrierByGroup.labels, d.barrierByGroup.series, { width: 620, height: 240, rotate: true })}
        <div class="legend">${d.barrierByGroup.series.map(s => `<span><i style="background:${s.color}"></i>${s.name}</span>`).join('')}</div>
      </div>

      <div class="chartcard" style="padding:0">
        <div style="display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid var(--line)">
          <span style="font-size:12px;color:#3c4753">降级机制</span>
          <span class="right small"><button class="btn sm" data-action="toast" data-msg="维度编辑器未包含在本原型中">添加维度</button> <span style="margin-left:8px">⌕ 搜索</span></span>
        </div>
        <table class="grid">
          <thead><tr><th>降级机制</th><th class="num" style="width:90px">数量</th></tr></thead>
          <tbody>${d.dmTable.map(x => `<tr><td>${esc(x.name)}</td><td class="num">${x.count}</td></tr>`).join('')}</tbody>
        </table>
        <div class="gridfoot"><span>每页 10 条</span><span class="pager"><b>1</b> <span style="color:#9aa4ae">2</span> <span style="color:#9aa4ae">3</span></span></div>
      </div>
    </div>

    <div class="chartcard full">
      <h4>红色屏障趋势</h4><div class="sub">最近 18 个月 · 全部设备类别 <span style="color:#2b7cd3;margin-left:8px">趋势数据 ▾</span></div>
      ${Charts.area(d.trend, { width: 900, height: 200, min: 0, max: 70, color: '#c0504d', fill: 'rgba(192,80,77,.10)' })}
    </div>

    <div class="chartcard full" style="padding:0">
      <div style="padding:8px 10px;border-bottom:1px solid var(--line);font-size:12px">腐蚀管理框架 <span class="right small">显示 5 / 5</span></div>
      <table class="grid">
        <thead><tr><th style="width:40px">CMF</th><th>名称</th><th>编号</th><th class="num">降级机制</th><th style="width:260px">屏障</th></tr></thead>
        <tbody>${d.cmfTable.map(c => `<tr>
          <td><span class="dmi" style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#7fb3dd"></span></td>
          <td><span class="lnk" data-action="go" data-hash="#/loop/${c.number}">${c.name}</span></td>
          <td>${c.number}</td><td class="num">${c.dm}</td>
          <td><span class="bar" style="background:${c.barrier === 'red' ? '#c0504d' : c.barrier === 'amber' ? '#e8a33d' : '#7cb342'}"></span></td>
        </tr>`).join('')}</tbody>
      </table>
      <div class="gridfoot"><span>每页 10 条</span><span class="pager"><b>1</b></span></div>
    </div>
  </div>`;
}

/* ---------------- 仪表板（第一个页签，左上角切换视图） ---------------- */

const DASH_VIEWS = [
  { id: 'cmf', label: 'CMF - 现代化', kind: 'cmf' },
  { id: 'equip', label: '设备总览', kind: 'equip' },
  { id: 'rbi', label: 'RBI', kind: 'rbi' },
  { id: 'inspector', label: '巡检', kind: 'inspector' }
];

function viewHome() {
  if (!DASH_VIEWS.some(v => v.id === state.dash)) state.dash = DASH_VIEWS[0].id;
  const cur = DASH_VIEWS.find(v => v.id === state.dash) || DASH_VIEWS[0];
  const menu = state.dashMenu ? dashMenuHTML(cur) : '';
  const body = cur.kind === 'cmf' ? cmfDashboardBody()
    : cur.kind === 'equip' ? use('equipOverviewBody')()
      : cur.kind === 'inspector' ? inspectorBody()
      : cur.kind === 'empty' ? emptyDashboard(cur)
        : rbiOverviewBody();
  return `<div class="crumbbar dash-crumbbar">
    <div class="dashsel-wrap">
      <button class="dashsel ${state.dashMenu ? 'open' : ''}" data-action="dash-menu">
        <span class="dsq"></span>${esc(cur.label)}<span class="dc">▾</span>
      </button>
      ${menu}
    </div>
    <div class="crumb-path">${DB.orgPath.map((p, i) => `${i ? '<span class="gt">&gt;</span>' : ''}<span class="seg">${esc(p)}</span>`).join('')}</div>
    <div class="search"><input placeholder="搜索"><span class="mag">⌕</span></div>
  </div>${body}`;
}

registerRoutes({ home: () => viewHome() });
