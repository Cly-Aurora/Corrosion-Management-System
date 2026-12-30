/* cml —— 模块 6「监测点与壁厚趋势」双页签工作台（全部监测点台账 / 异常测点 Bad Actors + 右侧四来源趋势与基线抽屉） */
import DB from '../data/db.js';
import { ui } from '../core/store.js';
import { esc, toast } from '../core/ui.js';
import { registerRoutes, render } from '../core/router.js';
import { hydrateWorkspace } from '../core/sync.js';
import { allTasks } from '../core/tasks.js';
import { ALERT_SOURCES, ALERT_SOURCE_MAP } from '../core/corrosion-alerts.js';
import {
  buildCmlRegistry,
  computeCmlMetrics,
  filterCmlRegister,
  filterCmlBadActors
} from '../core/cml-registry.js';
import { buildBadActorTrendSvg } from './trend-drawer.js';

function cmlState() {
  if (!ui.cmlView || typeof ui.cmlView !== 'object') {
    ui.cmlView = {
      scope: 'ALL',
      activeTab: 'register',
      regKind: 'ALL',
      regStatus: 'ALL',
      regPosition: 'ALL',
      regQuery: '',
      badSource: '全部来源',
      badType: '全部类型',
      badSeverity: '全部',
      badQuery: '',
      drawerCmlName: null,
      drawerFocusSource: null,
      hiddenSources: {},
      lastListNames: []
    };
  }
  return ui.cmlView;
}

function renderKpiStrip(st, m) {
  const kpis = [
    {
      key: 'all',
      tone: 'tone-blue',
      active: st.activeTab === 'register' && st.regStatus === 'ALL',
      dot: 'blue',
      label: '全部监测点',
      value: String(m.total),
      unit: '个',
      sub: `静设备 ${m.vessel} · 管道 ${m.pipe}`,
      drill: '查看台账 →'
    },
    {
      key: 'coverage',
      tone: m.unmeasured > 0 ? 'tone-amber' : 'comp-kpi-green',
      active: st.activeTab === 'register' && (st.regStatus === 'measured' || st.regStatus === 'unmeasured'),
      dot: m.unmeasured > 0 ? 'amber' : 'green',
      label: '四来源实测覆盖',
      value: `${m.measured} / ${m.total}`,
      unit: '已实测',
      sub: `${m.unmeasured} 个待回传四来源实测`,
      drill: st.regStatus === 'unmeasured' ? '看已实测 →' : '筛待实测 →'
    },
    {
      key: 'bad',
      tone: m.hasHigh ? 'tone-red' : (m.badCount ? 'tone-amber' : 'comp-kpi-green'),
      active: st.activeTab === 'bad-actors' && st.badType === '全部类型',
      dot: m.hasHigh ? 'red' : (m.badCount ? 'amber' : 'green'),
      label: '异常测点 · Bad Actors',
      value: String(m.badCount),
      unit: '项',
      sub: m.badCount ? `涉及 ${m.badCmlCount} 个测点 · 按来源独立判定` : '当前无异常触发',
      drill: '排查 →'
    },
    {
      key: 'tmin',
      tone: m.nearTminCount > 0 ? 'tone-red' : 'comp-kpi-green',
      active: st.activeTab === 'bad-actors' && st.badType === '逼近 Tmin',
      dot: m.nearTminCount > 0 ? 'red' : 'green',
      label: '高危逼近 Tmin',
      value: String(m.nearTminCount),
      unit: '项',
      sub: '余量 ≤ 0.80 mm 或 ≤ 15% 裕量',
      drill: '查看 →'
    }
  ];

  return `<section class="cmf-kpi-strip" aria-label="监测点核心指标">
    ${kpis.map(k => `<div class="cmf-kpi ${k.tone}${k.active ? ' is-active' : ''}" data-action="cml-kpi" data-kpi="${k.key}">
      <div class="cmf-kpi-lab"><span class="dot ${k.dot}"></span>${esc(k.label)}</div>
      <div class="cmf-kpi-val-row"><span class="cmf-kpi-val">${esc(k.value)}</span><span class="cmf-kpi-unit">${esc(k.unit)}</span></div>
      <div class="cmf-kpi-foot"><span class="cmf-kpi-sub">${esc(k.sub)}</span><span class="cmf-kpi-drill">${esc(k.drill)}</span></div>
    </div>`).join('')}
  </section>`;
}

function renderRegisterTab(st, allRows, m, rows) {
  const positions = ['ALL', ...Array.from(new Set(allRows.map(c => c.position).filter(Boolean)))];
  const hasFilter = st.regKind !== 'ALL' || st.regStatus !== 'ALL' || st.regPosition !== 'ALL' || String(st.regQuery || '').trim() !== '';

  const toolbar = `<div class="comp-toolbar">
    <button type="button" class="comp-pill-btn${st.regKind === 'ALL' ? ' active' : ''}" data-action="cml-reg-kind" data-value="ALL">全部<span class="comp-pill-cnt">${m.total}</span></button>
    <button type="button" class="comp-pill-btn${st.regKind === 'vessel' ? ' active' : ''}" data-action="cml-reg-kind" data-value="vessel">静设备部件<span class="comp-pill-cnt">${m.vessel}</span></button>
    <button type="button" class="comp-pill-btn${st.regKind === 'pipe' ? ' active' : ''}" data-action="cml-reg-kind" data-value="pipe">工艺管道<span class="comp-pill-cnt">${m.pipe}</span></button>
    <span class="comp-sep"></span>
    <span class="comp-toolbar-label">状态</span>
    <button type="button" class="comp-pill-btn${st.regStatus === 'ALL' ? ' active' : ''}" data-action="cml-reg-status" data-value="ALL">全部状态</button>
    <button type="button" class="comp-pill-btn${st.regStatus === 'abnormal' ? ' active' : ''}" data-action="cml-reg-status" data-value="abnormal">异常<span class="comp-pill-cnt">${m.badCmlCount}</span></button>
    <button type="button" class="comp-pill-btn${st.regStatus === 'measured' ? ' active' : ''}" data-action="cml-reg-status" data-value="measured">已实测<span class="comp-pill-cnt">${m.measured}</span></button>
    <button type="button" class="comp-pill-btn${st.regStatus === 'unmeasured' ? ' active' : ''}" data-action="cml-reg-status" data-value="unmeasured">待实测<span class="comp-pill-cnt">${m.unmeasured}</span></button>
    <select id="cml-reg-position" class="comp-select" aria-label="测点部位">
      ${positions.map(p => `<option value="${esc(p)}"${st.regPosition === p ? ' selected' : ''}>${p === 'ALL' ? '全部部位' : esc(p)}</option>`).join('')}
    </select>
    ${hasFilter ? '<button type="button" class="btn sm" data-action="cml-reg-clear">清空筛选</button>' : ''}
    <div class="comp-spacer"></div>
    <span class="comp-result-hint">显示 ${rows.length} / ${m.total} 个</span>
    <input id="cml-reg-search" class="comp-search" type="search" placeholder="搜索测点编号、位号、部件、图号..." value="${esc(st.regQuery || '')}">
  </div>`;

  if (!rows.length) {
    return `${toolbar}<div class="cmf-empty"><b>未找到符合筛选条件的监测点</b></div>`;
  }

  const body = rows.map(c => {
    const rowCls = `cml-row ${c.health === '高危' ? 'cmf-row-high' : c.health === '预警' ? 'cmf-row-warn' : c.health === '正常' ? 'cml-row-ok' : ''}${st.drawerCmlName === c.name ? ' is-active' : ''}`;
    const loopLink = c.loopId ? `<span class="lnk comp-mono" data-action="go" data-hash="#/loop/${esc(c.loopId)}">${esc(c.loopId)}</span>` : '—';
    const ownerSub = c.isPipe
      ? `${esc(c.assetName)} · ${loopLink}`
      : `${esc(c.assetName)} · ${esc(c.partName)} · ${loopLink}`;

    const thkHtml = c.measured && c.worst
      ? `<div class="comp-cell-main">
           <span class="cmf-src-pill ${c.worst.cls}" style="font-size:11.5px;padding:0 6px"><span class="cmf-src-dot"></span>${esc(c.worst.source)}</span>
           <span class="comp-mono">${c.worst.thk.toFixed(2)} mm</span>
         </div>
         <div class="comp-cell-sub comp-mono">${c.worst.margin != null ? `余量 ${c.worst.margin >= 0 ? '+' : ''}${c.worst.margin.toFixed(2)} mm · ` : ''}${c.coveredSources.length} 来源 · ${c.totalReturns} 条</div>`
      : '<span style="color:#7a8794">待实测（暂无来源回传）</span>';

    const rateHtml = c.maxRate != null
      ? `<span class="comp-mono ${c.maxRate > c.threshold ? 'cmf-val-danger' : ''}">${c.maxRate.toFixed(3)}</span><span class="comp-mono" style="color:#7a8794"> / ${c.threshold.toFixed(3)} mm/y</span><div class="comp-cell-sub">${esc(c.maxRateSource)} · ${(c.maxRate / c.threshold).toFixed(1)}×</div>`
      : `<span class="comp-mono" style="color:#7a8794">— / ${c.threshold.toFixed(3)} mm/y</span>`;

    const healthChip = c.health === '高危'
      ? '<span class="chip red">高危</span>'
      : c.health === '预警'
        ? '<span class="chip amber">预警</span>'
        : c.health === '正常'
          ? '<span class="chip green">正常</span>'
          : '<span class="chip grey">待实测</span>';

    const opBtn = c.measured
      ? `<button type="button" class="btn sm ghost-blue" data-action="cml-drawer-open" data-cml="${esc(c.name)}">四来源趋势</button>`
      : `<button type="button" class="btn sm" data-action="cml-drawer-open" data-cml="${esc(c.name)}">查看基线</button>`;

    return `<tr class="${rowCls}" data-action="cml-drawer-open" data-cml="${esc(c.name)}">
      <td>
        <div class="comp-cell-main comp-mono">${esc(c.name)}</div>
        <div class="comp-cell-sub">${esc(c.position || '—')}${c.drawing ? ` · <span class="comp-mono">${esc(c.drawing)}</span>` : ''}</div>
      </td>
      <td>
        <div style="font-weight:500;color:#22313f">${esc(c.assetId)}</div>
        <div class="comp-cell-sub">${ownerSub}</div>
      </td>
      <td class="comp-mono">
        <b>${c.nom != null ? c.nom.toFixed(2) : '—'}</b> <span style="color:#7a8794">/ ${c.tmin != null ? c.tmin.toFixed(2) : '—'} mm</span>
        ${c.renewalEstimated ? '<div class="comp-cell-sub"><span class="chip grey sm">Tmin 估算</span></div>' : ''}
      </td>
      <td>${thkHtml}</td>
      <td>${rateHtml}</td>
      <td>${healthChip}</td>
      <td>${esc(c.method)}</td>
      <td>${opBtn}</td>
    </tr>`;
  }).join('');

  return `${toolbar}<div class="cmf-table-wrap"><table class="grid cml-table">
    <thead><tr>
      <th style="width:245px">测点编号 · 部位 / 图号</th>
      <th style="width:230px">所属设备 · 部件 / 回路</th>
      <th style="width:155px">名义 / 最小所需 Tmin</th>
      <th style="width:205px">四来源最薄实测与余量</th>
      <th style="width:165px">最大同源速率 / 阈值</th>
      <th style="width:82px">状态</th>
      <th style="width:88px">检测方法</th>
      <th style="width:106px">操作</th>
    </tr></thead>
    <tbody>${body}</tbody>
  </table></div>`;
}

function renderBadActorsTab(st, rows) {
  const srcBtns = ['全部来源', ...ALERT_SOURCES.map(s => s.name)].map(name => {
    const meta = ALERT_SOURCE_MAP.get(name);
    const dot = meta ? `<span class="cmf-src-dot" style="background:${meta.color}"></span>` : '';
    return `<button type="button" class="comp-pill-btn${st.badSource === name ? ' active' : ''}" data-action="cml-bad-src" data-value="${esc(name)}">${dot}${esc(name)}</button>`;
  }).join('');

  const typeBtns = ['全部类型', '逼近 Tmin', '速率超阈值', '跨源离散'].map(t =>
    `<button type="button" class="comp-pill-btn${st.badType === t ? ' active' : ''}" data-action="cml-bad-type" data-value="${esc(t)}">${esc(t)}</button>`
  ).join('');

  const sevBtns = [
    { v: '全部', cls: '', dot: '' },
    { v: '高危', cls: 'sev-high', dot: 'red' },
    { v: '预警', cls: 'sev-warn', dot: 'amber' }
  ].map(s => `<button type="button" class="cmf-pill ${s.cls}${st.badSeverity === s.v ? ' active' : ''}" data-action="cml-bad-sev" data-value="${s.v}">${s.dot ? `<span class="dot ${s.dot}"></span>` : ''}${s.v}</button>`).join('');

  const toolbar = `<div class="comp-toolbar">
    <span class="comp-toolbar-label">来源</span>${srcBtns}
    <span class="comp-sep"></span>
    <span class="comp-toolbar-label">异常</span>${typeBtns}
    <span class="comp-sep"></span>
    ${sevBtns}
    <div class="comp-spacer"></div>
    <input id="cml-bad-search" class="comp-search" style="width:195px" type="search" placeholder="筛选位号 / 测点 / 回路" value="${esc(st.badQuery || '')}">
  </div>`;

  if (!rows.length) {
    return `${toolbar}<div class="cmf-empty"><b>当前筛选条件下无测厚异常项</b></div>`;
  }

  const body = rows.map(r => {
    const base = r.allowance && r.allowance > 0 ? r.allowance : Math.max(2, (r.margin || 0) + 1);
    const pct = r.margin != null ? Math.max(4, Math.min(100, Math.round((r.margin / base) * 100))) : 50;
    const fillCls = r.margin != null && r.margin <= 0.8 ? 'red' : (r.margin != null && r.margin <= 1.2 ? 'amber' : 'green');
    const marginHtml = r.margin != null && r.tmin != null
      ? `<div class="cmf-margin-box">
          <div class="cmf-margin-nums"><b>${r.latest.toFixed(2)}</b><span style="color:#7a8794">/ ${r.tmin.toFixed(2)} mm</span></div>
          <div class="cmf-margin-track"><div class="cmf-margin-fill ${fillCls}" style="width:${pct}%"></div></div>
          <div class="cmf-margin-sub">余量 ${r.margin >= 0 ? '+' : ''}${r.margin.toFixed(2)} mm · ${esc(r.latestDate)}</div>
        </div>`
      : `<div class="comp-mono"><b>${r.latest.toFixed(2)} mm</b><div class="comp-cell-sub">${esc(r.latestDate)} · 待补 Tmin</div></div>`;

    const rateHtml = r.rate != null
      ? `<span class="${r.rate > r.threshold ? 'cmf-val-danger' : ''}">${r.rate.toFixed(3)}</span><span style="color:#7a8794"> / ${r.threshold.toFixed(3)} mm/y</span><div class="comp-cell-sub">${(r.rate / r.threshold).toFixed(1)}× 阈值</div>`
      : `<span style="color:#7a8794">— / ${r.threshold.toFixed(3)} mm/y</span>`;

    return `<tr class="cml-row ${r.severity === '高危' ? 'cmf-row-high' : 'cmf-row-warn'}" data-action="cml-drawer-open" data-cml="${esc(r.cml)}" data-focus-src="${esc(r.source)}">
      <td><span class="chip ${r.severity === '高危' ? 'red' : 'amber'}">${esc(r.severity)}</span></td>
      <td>
        <div class="comp-cell-main">${esc(r.unitLabel)}</div>
        <div class="comp-cell-sub comp-mono">${esc(r.loopId || '—')} · ${esc(r.cml)}</div>
      </td>
      <td><span class="cmf-src-pill ${r.sourceCls}"><span class="cmf-src-dot"></span>${esc(r.source)}</span></td>
      <td>${marginHtml}</td>
      <td class="comp-mono">${rateHtml}</td>
      <td><span class="chip ${r.severity === '高危' ? 'red' : 'amber'}">${esc(r.verdict)}</span></td>
      <td><span class="chip ${r.hasOpenTask ? 'blue' : 'amber'}">${esc(r.taskLabel)}</span></td>
      <td><button type="button" class="btn sm ghost-blue" data-action="cml-drawer-open" data-cml="${esc(r.cml)}" data-focus-src="${esc(r.source)}">趋势与处置</button></td>
    </tr>`;
  }).join('');

  return `${toolbar}<div class="cmf-table-wrap"><table class="grid cml-table">
    <thead><tr>
      <th style="width:74px">严重度</th>
      <th style="width:225px">设备 / 部件 · 测点</th>
      <th style="width:105px">触发来源</th>
      <th style="width:175px">最新实测 / Tmin 余量</th>
      <th style="width:155px">同源速率 / 阈值</th>
      <th>异常判定</th>
      <th style="width:215px">联动任务</th>
      <th style="width:102px">操作</th>
    </tr></thead>
    <tbody>${body}</tbody>
  </table></div>`;
}

function renderCmlDrawer(st, c) {
  if (!c) return '';
  const list = Array.isArray(st.lastListNames) ? st.lastListNames : [];
  const idx = list.indexOf(c.name);
  const total = list.length;

  const hChip = c.health === '高危' ? '<span class="chip red sm">高危</span>'
    : c.health === '预警' ? '<span class="chip amber sm">预警</span>'
    : c.health === '正常' ? '<span class="chip green sm">正常</span>'
    : '<span class="chip grey sm">待实测</span>';

  const tasksHtml = `<div class="comp-form-card" style="padding:0;overflow:hidden">
    <div class="comp-sec-title" style="padding:10px 14px 8px;margin:0;border-bottom:1px solid var(--line-2)">
      <span>关联检验任务</span>
      <span style="font-weight:400;font-size:12px;color:#667685">共 ${c.linkedTasks.length} 条</span>
    </div>
    ${c.linkedTasks.length
      ? `<div class="cmf-table-wrap"><table class="grid">
          <thead><tr><th style="width:155px">任务编号 / 类型</th><th>所属机理</th><th style="width:105px">到期日</th><th style="width:80px">状态</th></tr></thead>
          <tbody>${c.linkedTasks.map(t => `<tr>
            <td><b class="comp-mono">${esc(t.id)}</b><div class="comp-cell-sub"><span class="chip ${t.type === '数据核实任务' ? 'blue' : 'green'} sm">${esc(t.type)}</span></div></td>
            <td>${esc(t.dm)}</td>
            <td class="comp-mono">${esc(t.dueDate || '—')}</td>
            <td><span class="chip ${t.status === '超期' ? 'red' : t.status === '待确认' ? 'amber' : t.status === '已闭环' ? 'blue' : 'green'} sm">${esc(t.status)}</span></td>
          </tr>`).join('')}</tbody>
        </table></div>`
      : '<div class="cmf-empty" style="padding:18px">暂无挂载到本测点归属部件的检验任务</div>'}
  </div>`;

  let bodyHtml = '';
  if (c.measured) {
    const focusName = (st.drawerFocusSource && c.latestBySource[st.drawerFocusSource])
      ? st.drawerFocusSource
      : c.worst.source;
    const focusPt = c.latestBySource[focusName];
    const focusMargin = focusPt.margin;
    const mCls = focusMargin != null && focusMargin <= 0.8 ? 'red' : (focusMargin != null && focusMargin <= 1.2 ? 'amber' : '');
    const rCls = focusPt.rate != null && focusPt.rate > c.threshold ? 'red' : '';
    const legends = ALERT_SOURCES.map(src => {
      const hasPts = Boolean((c.seriesBySource[src.name] || []).length);
      const off = Boolean(st.hiddenSources && st.hiddenSources[src.name]) || !hasPts;
      return `<button type="button" class="cmf-legend-btn ${off ? 'off' : ''}" data-action="cml-drawer-toggle-src" data-src="${esc(src.name)}"${hasPts ? '' : ' disabled'}>
        <span class="cmf-legend-line" style="background:${src.color}"></span>${esc(src.name)}
      </button>`;
    }).join('');
    const srcRows = ALERT_SOURCES.map(src => {
      const pt = c.latestBySource[src.name];
      if (!pt) return '';
      const mgCls = pt.margin != null && pt.margin <= 0.8 ? 'cmf-val-danger' : (pt.margin != null && pt.margin <= 1.2 ? 'cmf-val-warn' : '');
      const rOver = pt.rate != null && pt.rate > c.threshold;
      return `<tr${src.name === focusName ? ' style="background:#f4f9ff"' : ''}>
        <td><span class="cmf-src-pill ${src.cls}"><span class="cmf-src-dot"></span>${esc(src.name)}</span></td>
        <td class="comp-mono">${esc(pt.date)}</td>
        <td class="comp-mono"><b>${pt.thk.toFixed(2)} mm</b></td>
        <td class="comp-mono ${mgCls}">${pt.margin != null ? `${pt.margin >= 0 ? '+' : ''}${pt.margin.toFixed(2)} mm` : '—'}</td>
        <td class="comp-mono ${rOver ? 'cmf-val-danger' : ''}">${pt.rate != null ? `${pt.rate.toFixed(3)} mm/y` : '—'}</td>
        <td class="comp-mono" style="color:#7a8794">${c.countBySource[src.name] || 0}</td>
      </tr>`;
    }).join('');

    bodyHtml = `
      <div class="cmf-metric-row">
        <div class="cmf-metric-card"><div class="k">${esc(focusName)} 最新实测</div><div class="v">${focusPt.thk.toFixed(2)} <span class="cmf-metric-sub">mm</span></div></div>
        <div class="cmf-metric-card"><div class="k">距最小所需 Tmin</div><div class="v ${mCls}">${focusMargin != null ? `${focusMargin >= 0 ? '+' : ''}${focusMargin.toFixed(2)}` : '—'} <span class="cmf-metric-sub">mm</span></div></div>
        <div class="cmf-metric-card"><div class="k">同源速率 / 阈值</div><div class="v ${rCls}">${focusPt.rate != null ? focusPt.rate.toFixed(3) : '—'} <span class="cmf-metric-sub">/ ${c.threshold.toFixed(3)}</span></div></div>
      </div>
      <div class="cmf-chart-box">
        <div class="cmf-chart-head">
          <h4>四来源独立测厚趋势</h4>
          <div class="cmf-legend-bar">${legends}</div>
        </div>
        <div class="cmf-svg-wrap">${buildBadActorTrendSvg(c.seriesBySource, c.tmin, st.hiddenSources)}</div>
      </div>
      <div class="cmf-panel">
        <table class="grid">
          <thead><tr><th>来源</th><th>最新日期</th><th>实测壁厚</th><th>距 Tmin 余量</th><th>同源速率</th><th>条数</th></tr></thead>
          <tbody>${srcRows}</tbody>
        </table>
      </div>
      ${tasksHtml}`;
  } else {
    bodyHtml = `
      <div class="cml-metric-row-4">
        <div class="cmf-metric-card"><div class="k">名义壁厚 Tnom</div><div class="v">${c.nom != null ? c.nom.toFixed(2) : '—'} <span class="cmf-metric-sub">mm</span></div></div>
        <div class="cmf-metric-card"><div class="k">最小所需 Tmin</div><div class="v">${c.tmin != null ? c.tmin.toFixed(2) : '—'} <span class="cmf-metric-sub">mm</span></div></div>
        <div class="cmf-metric-card"><div class="k">腐蚀裕量 CA</div><div class="v">${c.allowance != null ? c.allowance.toFixed(2) : '—'} <span class="cmf-metric-sub">mm</span></div></div>
        <div class="cmf-metric-card"><div class="k">速率阈值</div><div class="v">${c.threshold.toFixed(3)} <span class="cmf-metric-sub">mm/y</span></div></div>
      </div>
      <div class="comp-form-card">
        <div class="comp-sec-title"><span>测点基线档案</span>${c.renewalEstimated ? '<span class="chip grey sm">Tmin 为估算值</span>' : ''}</div>
        <div class="cml-kv-grid">
          <div class="cml-kv-item"><span class="k">归属设备 / 管道</span><span class="v comp-mono">${esc(c.assetId || '—')}</span></div>
          <div class="cml-kv-item"><span class="k">所属部件</span><span class="v">${esc(c.partName || '—')}</span></div>
          <div class="cml-kv-item"><span class="k">测点部位</span><span class="v">${esc(c.position || '—')}</span></div>
          <div class="cml-kv-item"><span class="k">轴测图 / 图号</span><span class="v comp-mono">${esc(c.drawing || '—')}</span></div>
          <div class="cml-kv-item"><span class="k">检测方法</span><span class="v">${esc(c.method)}</span></div>
          <div class="cml-kv-item"><span class="k">最近台账日期</span><span class="v comp-mono">${esc(c.lastDate || '—')}</span></div>
        </div>
      </div>
      <div class="comp-form-card">
        <div class="cmf-empty" style="padding:20px 16px">
          <b>当前测点暂无已标明来源的测厚回传</b>
          <div style="margin-top:5px;font-size:12.5px">回传后将自动生成四来源独立趋势曲线与同源腐蚀速率；台账初始值不替代实测。</div>
        </div>
      </div>
      ${tasksHtml}`;
  }

  const equipBtn = c.assetId
    ? `<button type="button" class="btn" data-action="go" data-hash="#/equipment/${esc(encodeURIComponent(c.assetId))}?tab=thickness">查看设备测厚与检验 →</button>`
    : '';
  const taskLoop = c.loopId || 'C005';

  return `<div class="comp-backdrop" data-action="cml-drawer-close"></div>
    <aside class="comp-drawer" style="width:min(680px,95vw)" role="dialog" aria-modal="true" aria-label="监测点四来源趋势与基线抽屉" data-cml-drawer="${esc(c.name)}">
      <div class="comp-drawer-head">
        <div class="comp-drawer-head-top">
          <div class="comp-drawer-head-main">
            <h2 class="comp-drawer-title">
              <span class="comp-mono">${esc(c.name)}</span>
              ${hChip}
              <span class="chip blue sm">${c.isPipe ? '工艺管道' : esc(c.partName || '静设备部件')}</span>
            </h2>
            <div class="comp-drawer-meta">${esc(c.loopId || '—')} · ${esc(c.assetId)} ${esc(c.assetName)}${c.position ? ` · ${esc(c.position)}` : ''}${c.drawing ? ` · <span class="comp-mono">${esc(c.drawing)}</span>` : ''}</div>
          </div>
          <div class="comp-drawer-nav">
            <button type="button" class="btn sm" data-action="cml-drawer-step" data-delta="-1"${idx <= 0 ? ' disabled' : ''}>← 上一条</button>
            <span class="comp-drawer-pos">${idx >= 0 ? `${idx + 1} / ${total}` : '—'}</span>
            <button type="button" class="btn sm" data-action="cml-drawer-step" data-delta="1"${idx < 0 || idx >= total - 1 ? ' disabled' : ''}>下一条 →</button>
            <button type="button" class="comp-drawer-close" data-action="cml-drawer-close" title="关闭 (Esc)">×</button>
          </div>
        </div>
      </div>
      <div class="comp-drawer-body">${bodyHtml}</div>
      <div class="comp-drawer-foot">
        ${equipBtn}
        <button type="button" class="btn primary" data-action="modal" data-modal="addTask" data-loop="${esc(taskLoop)}">发起检验 / 复测任务</button>
      </div>
    </aside>`;
}

function viewCmlPage() {
  const st = cmlState();
  const built = buildCmlRegistry({
    cmls: Array.isArray(DB.cmls) ? DB.cmls : [],
    equipment: Array.isArray(DB.equipment) ? DB.equipment : [],
    loopDataMap: DB.loopDataMap,
    loopLedger: DB.loopLedger,
    tasks: allTasks(),
    scope: st.scope
  });
  st.scope = built.scope;

  const m = computeCmlMetrics(built.rows, built.badActors);
  const tabContent = st.activeTab === 'bad-actors'
    ? (() => {
        const rows = filterCmlBadActors(built.badActors, {
          source: st.badSource,
          type: st.badType,
          severity: st.badSeverity,
          query: st.badQuery
        });
        st.lastListNames = Array.from(new Set(rows.map(r => r.cml)));
        return renderBadActorsTab(st, rows);
      })()
    : (() => {
        const rows = filterCmlRegister(built.rows, {
          kind: st.regKind,
          status: st.regStatus,
          position: st.regPosition,
          query: st.regQuery
        });
        st.lastListNames = rows.map(c => c.name);
        return renderRegisterTab(st, built.rows, m, rows);
      })();

  const scopeOpts = `<option value="ALL"${st.scope === 'ALL' ? ' selected' : ''}>全部回路 (${built.allLoops.length})</option>`
    + built.allLoops.map(lp => `<option value="${esc(lp.id)}"${st.scope === lp.id ? ' selected' : ''}>${esc(lp.id)}${lp.name ? ` · ${esc(lp.name)}` : ''}</option>`).join('');

  const activeCml = st.drawerCmlName ? (built.rows.find(c => c.name === st.drawerCmlName) || null) : null;

  return `<div class="dash-headbar">
      <h1 class="dash-title"><span class="dash-title-dot"></span>监测点与壁厚趋势</h1>
      <select id="cml-scope-select" class="dash-scope-select" aria-label="回路范围">${scopeOpts}</select>
      <div class="comp-spacer"></div>
      <button type="button" class="btn sm" data-action="cml-refresh">⟳ 刷新</button>
    </div>
    <div class="comp-wrap">
      ${renderKpiStrip(st, m)}
      <section class="cmf-panel">
        <div class="cmf-tabs" role="tablist">
          <button type="button" class="cmf-tab-btn${st.activeTab === 'register' ? ' active' : ''}" data-action="cml-tab" data-tab="register" role="tab" aria-selected="${st.activeTab === 'register'}">
            全部监测点台账<span class="tab-count tab-count-blue">${m.total}</span>
          </button>
          <button type="button" class="cmf-tab-btn${st.activeTab === 'bad-actors' ? ' active' : ''}" data-action="cml-tab" data-tab="bad-actors" role="tab" aria-selected="${st.activeTab === 'bad-actors'}">
            异常测点 · Bad Actors<span class="tab-count ${m.hasHigh ? 'red' : (m.badCount ? 'amber' : 'tab-count-green')}">${m.badCount}</span>
          </button>
        </div>
        ${tabContent}
      </section>
    </div>
    ${renderCmlDrawer(st, activeCml)}`;
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const a = el.dataset.action;
    const st = cmlState();
    if (a === 'cml-kpi') {
      const k = el.dataset.kpi;
      if (k === 'all') { st.activeTab = 'register'; st.regStatus = 'ALL'; }
      else if (k === 'coverage') {
        st.activeTab = 'register';
        st.regStatus = st.regStatus === 'unmeasured' ? 'measured' : 'unmeasured';
      } else if (k === 'bad') { st.activeTab = 'bad-actors'; st.badType = '全部类型'; }
      else if (k === 'tmin') { st.activeTab = 'bad-actors'; st.badType = '逼近 Tmin'; }
      render();
    } else if (a === 'cml-tab') {
      st.activeTab = el.dataset.tab || 'register';
      render();
    } else if (a === 'cml-reg-kind') {
      st.regKind = el.dataset.value || 'ALL';
      render();
    } else if (a === 'cml-reg-status') {
      st.regStatus = el.dataset.value || 'ALL';
      render();
    } else if (a === 'cml-reg-clear') {
      st.regKind = 'ALL';
      st.regStatus = 'ALL';
      st.regPosition = 'ALL';
      st.regQuery = '';
      render();
    } else if (a === 'cml-bad-src') {
      st.badSource = el.dataset.value || '全部来源';
      render();
    } else if (a === 'cml-bad-type') {
      st.badType = el.dataset.value || '全部类型';
      render();
    } else if (a === 'cml-bad-sev') {
      st.badSeverity = el.dataset.value || '全部';
      render();
    } else if (a === 'cml-drawer-open') {
      st.drawerCmlName = el.dataset.cml || null;
      st.drawerFocusSource = el.dataset.focusSrc || null;
      render();
    } else if (a === 'cml-drawer-close') {
      st.drawerCmlName = null;
      st.drawerFocusSource = null;
      render();
    } else if (a === 'cml-drawer-step') {
      const delta = Number(el.dataset.delta || 0);
      const list = Array.isArray(st.lastListNames) ? st.lastListNames : [];
      const idx = list.indexOf(st.drawerCmlName);
      const next = idx >= 0 ? list[idx + delta] : '';
      if (!next) return;
      st.drawerCmlName = next;
      st.drawerFocusSource = null;
      render();
    } else if (a === 'cml-drawer-toggle-src') {
      const src = el.dataset.src;
      if (src) {
        st.hiddenSources = { ...(st.hiddenSources || {}), [src]: !st.hiddenSources?.[src] };
        render();
      }
    } else if (a === 'cml-refresh') {
      hydrateWorkspace(true).then(() => toast('已刷新最新监测点数据')).catch(() => toast('刷新失败，请检查服务连接', 'warn'));
    }
  });

  document.addEventListener('change', e => {
    const id = e.target && e.target.id;
    const st = cmlState();
    if (id === 'cml-scope-select') {
      st.scope = e.target.value || 'ALL';
      st.drawerCmlName = null;
      st.drawerFocusSource = null;
      render();
    } else if (id === 'cml-reg-position') {
      st.regPosition = e.target.value || 'ALL';
      render();
    }
  });

  document.addEventListener('input', e => {
    const id = e.target && e.target.id;
    const st = cmlState();
    if (id === 'cml-reg-search' || id === 'cml-bad-search') {
      const pos = e.target.selectionStart;
      if (id === 'cml-reg-search') st.regQuery = e.target.value;
      else st.badQuery = e.target.value;
      render();
      const next = document.getElementById(id);
      if (next) {
        next.focus();
        try { next.setSelectionRange(pos, pos); } catch (_) { /* ignore */ }
      }
    }
  });

  document.addEventListener('keydown', e => {
    const st = cmlState();
    if (e.key === 'Escape' && st.drawerCmlName) {
      st.drawerCmlName = null;
      st.drawerFocusSource = null;
      render();
    }
  });
}

registerRoutes({ cml: () => viewCmlPage() });

export { viewCmlPage };
