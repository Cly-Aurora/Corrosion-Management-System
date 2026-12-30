/* cmf —— 腐蚀异常与预警中心（100% 实盘数据驱动，与后续拆分的专业模块共用同一计算引擎与趋势抽屉） */
import DB from '../data/db.js';
import { ui } from '../core/store.js';
import { esc, toast } from '../core/ui.js';
import { hydrateWorkspace } from '../core/sync.js';
import { allTasks } from '../core/tasks.js';
import {
  ALERT_SOURCES,
  ALERT_SOURCE_MAP,
  getScopedLoops,
  buildBadActors,
  buildIowAlertsAndAudit,
  renderIowMonthlyCellHTML,
  buildEffectiveCoverageGaps,
  buildReviewBacklog
} from '../core/corrosion-alerts.js';
import { renderTrendDrawerHTML } from './trend-drawer.js';
import { registerRoutes, render } from '../core/router.js';

function cmfState() {
  if (!ui.cmf || typeof ui.cmf !== 'object') {
    ui.cmf = {
      scope: 'ALL',
      severity: '全部',
      tab: 'bad-actors',
      gapView: 'effective',
      srcFilter: '全部来源',
      typeFilter: '全部类型',
      badQuery: '',
      iowFilter: '全部',
      drawerId: null,
      hiddenSources: {}
    };
  }
  return ui.cmf;
}

function renderKpiStrip(st, { badActors, iowData, effGaps, backlog }) {
  const nearTmin = badActors.filter(x => x.types.includes('逼近 Tmin')).length;
  const rateOver = badActors.filter(x => x.types.includes('速率超阈值')).length;
  const hasHighBad = badActors.some(x => x.severity === '高危');

  const iowAlertTotal = iowData.counts.alertTotal;
  const effUncov = effGaps.filter(g => g.gapStatus === '未覆盖').length;
  const effOver = effGaps.filter(g => g.gapStatus === '超期').length;
  const effPend = effGaps.filter(g => g.gapStatus === '待确认').length;
  const effSub = effGaps.length
    ? [effUncov ? `未覆盖 ${effUncov}` : '', effOver ? `超期 ${effOver}` : '', effPend ? `待确认 ${effPend}` : ''].filter(Boolean).join(' · ')
    : '已裁定生效机理 0 缺口';

  const kpis = [
    {
      tab: 'bad-actors',
      gapView: '',
      dot: hasHighBad ? 'red' : (badActors.length ? 'amber' : 'green'),
      tone: hasHighBad ? 'tone-red' : (badActors.length ? 'tone-amber' : 'tone-green'),
      label: '测厚高危 / 速率异常',
      value: badActors.length,
      unit: '项',
      sub: `逼近 Tmin ${nearTmin} · 速率超阈 ${rateOver}`,
      drill: '排查 →'
    },
    {
      tab: 'iow',
      gapView: '',
      dot: iowData.counts.exceed > 0 ? 'red' : (iowData.counts.deviate > 0 ? 'amber' : 'grey'),
      tone: iowData.counts.exceed > 0 ? 'tone-red' : (iowData.counts.deviate > 0 ? 'tone-amber' : 'tone-blue'),
      label: 'IOW 越界与偏离',
      value: iowAlertTotal,
      unit: '项',
      sub: `越界 ${iowData.counts.exceed} · 偏离 ${iowData.counts.deviate} · 未接 PI ${iowData.counts.unknown}`,
      drill: '审计 →'
    },
    {
      tab: 'gaps',
      gapView: 'effective',
      dot: effUncov > 0 ? 'red' : (effGaps.length ? 'amber' : 'green'),
      tone: effUncov > 0 ? 'tone-red' : (effGaps.length ? 'tone-amber' : 'tone-green'),
      label: '生效机理覆盖缺口',
      value: effGaps.length,
      unit: '项',
      sub: effSub,
      drill: '查看 →'
    },
    {
      tab: 'gaps',
      gapView: 'review',
      dot: backlog.total > 0 ? 'amber' : 'green',
      tone: backlog.total > 0 ? 'tone-amber' : 'tone-green',
      label: '核认滞留盲区',
      value: backlog.total,
      unit: '项',
      sub: `工况待核认 ${backlog.condPendingTotal} · 机理待裁定 ${backlog.recPendingTotal}`,
      drill: '去核认 →'
    }
  ];

  return `<section class="cmf-kpi-strip" aria-label="核心异常指标">
    ${kpis.map(k => {
      const active = st.tab === k.tab && (!k.gapView || st.gapView === k.gapView);
      return `<div class="cmf-kpi ${k.tone}${active ? ' is-active' : ''}" data-action="cmf-kpi" data-tab="${k.tab}" data-gap-view="${k.gapView}">
        <div class="cmf-kpi-lab"><span class="dot ${k.dot}"></span>${esc(k.label)}</div>
        <div class="cmf-kpi-val-row"><span class="cmf-kpi-val">${k.value}</span><span class="cmf-kpi-unit">${esc(k.unit)}</span></div>
        <div class="cmf-kpi-foot"><span class="cmf-kpi-sub">${esc(k.sub)}</span><span class="cmf-kpi-drill">${esc(k.drill)}</span></div>
      </div>`;
    }).join('')}
  </section>`;
}

function renderBadActorsTab(st, allBadActors) {
  let rows = allBadActors;
  if (st.severity !== '全部') rows = rows.filter(r => r.severity === st.severity);
  if (st.srcFilter !== '全部来源') rows = rows.filter(r => r.source === st.srcFilter);
  if (st.typeFilter !== '全部类型') rows = rows.filter(r => r.types.includes(st.typeFilter));
  const q = String(st.badQuery || '').trim().toLowerCase();
  if (q) {
    rows = rows.filter(r =>
      `${r.unitLabel} ${r.assetId} ${r.assetName} ${r.cml} ${r.loopId} ${r.verdict}`.toLowerCase().includes(q)
    );
  }

  const srcBtns = ['全部来源', ...ALERT_SOURCES.map(s => s.name)].map(name => {
    const meta = ALERT_SOURCE_MAP.get(name);
    const dot = meta ? `<span class="cmf-src-dot" style="background:${meta.color}"></span>` : '';
    return `<button type="button" class="cmf-pill${st.srcFilter === name ? ' active' : ''}" data-action="cmf-src" data-value="${esc(name)}">${dot}${esc(name)}</button>`;
  }).join('');

  const typeBtns = ['全部类型', '逼近 Tmin', '速率超阈值', '跨源离散'].map(t =>
    `<button type="button" class="cmf-pill${st.typeFilter === t ? ' active' : ''}" data-action="cmf-type" data-value="${esc(t)}">${esc(t)}</button>`
  ).join('');

  const body = rows.length ? rows.map(r => {
    const marginHtml = r.margin != null && r.tmin != null
      ? (() => {
          const base = r.allowance && r.allowance > 0 ? r.allowance : Math.max(2, r.margin + 1);
          const pct = Math.max(4, Math.min(100, Math.round((r.margin / base) * 100)));
          const fillCls = r.margin <= 0.8 ? 'red' : r.margin <= 1.2 ? 'amber' : 'green';
          const sign = r.margin >= 0 ? '+' : '';
          return `<div class="cmf-margin-box">
            <div class="cmf-margin-nums"><b>${r.latest.toFixed(2)}</b><span class="muted">/ ${r.tmin.toFixed(2)} mm</span></div>
            <div class="cmf-margin-track"><div class="cmf-margin-fill ${fillCls}" style="width:${pct}%"></div></div>
            <div class="cmf-margin-sub">余量 ${sign}${r.margin.toFixed(2)} mm · ${esc(r.latestDate)}</div>
          </div>`;
        })()
      : `<div class="cmf-mono"><b>${r.latest.toFixed(2)} mm</b><div class="cmf-cell-sub">${esc(r.latestDate)} · 待补 Tmin</div></div>`;

    const rateHtml = r.rate != null
      ? `<span class="${r.rate > r.threshold ? 'cmf-val-danger' : ''}">${r.rate.toFixed(3)}</span><span class="muted"> / ${r.threshold.toFixed(3)} mm/y</span><div class="cmf-cell-sub">${(r.rate / r.threshold).toFixed(1)}× 阈值</div>`
      : `<span class="muted">— / ${r.threshold.toFixed(3)} mm/y</span>`;

    const taskChip = r.hasOpenTask
      ? `<span class="chip blue">${esc(r.taskLabel)}</span>`
      : `<span class="chip amber">${esc(r.taskLabel)}</span>`;

    return `<tr class="${r.severity === '高危' ? 'cmf-row-high' : 'cmf-row-warn'}">
      <td><span class="chip ${r.severity === '高危' ? 'red' : 'amber'}">${esc(r.severity)}</span></td>
      <td>
        <div class="cmf-cell-main">${esc(r.unitLabel)}</div>
        <div class="cmf-cell-sub">${esc(r.loopId || '—')} · ${esc(r.cml)}</div>
      </td>
      <td><span class="cmf-src-pill ${r.sourceCls}"><span class="cmf-src-dot"></span>${esc(r.source)}</span></td>
      <td>${marginHtml}</td>
      <td class="cmf-mono">${rateHtml}</td>
      <td><span class="chip ${r.severity === '高危' ? 'red' : 'amber'}">${esc(r.verdict)}</span></td>
      <td>${taskChip}</td>
      <td><button type="button" class="btn sm ghost-blue" data-action="cmf-drawer-open" data-id="${esc(r.id)}">趋势与处置</button></td>
    </tr>`;
  }).join('') : `<tr><td colspan="8" class="cmf-empty">当前筛选条件下无测厚异常项</td></tr>`;

  const hasBadFilter = st.severity !== '全部' || st.srcFilter !== '全部来源' || st.typeFilter !== '全部类型' || Boolean(q);
  return `
    <div class="cmf-toolbar">
      <span class="cmf-toolbar-lab">来源</span>${srcBtns}
      <span class="cmf-tsep"></span>
      <span class="cmf-toolbar-lab">异常</span>${typeBtns}
      ${hasBadFilter ? '<button type="button" class="btn sm" data-action="cmf-bad-clear">清空筛选</button>' : ''}
      <div class="cmf-spacer"></div>
      <span class="comp-result-hint">显示 ${rows.length} / ${allBadActors.length} 项</span>
      <input id="cmf-bad-search" class="cmf-search" type="search" placeholder="筛选位号 / 测点 / 回路" value="${esc(st.badQuery || '')}">
    </div>
    <div class="cmf-table-wrap">
      <table class="grid">
        <thead>
          <tr>
            <th style="width:74px">严重度</th>
            <th style="width:220px">设备 / 部件 · 测点</th>
            <th style="width:105px">触发来源</th>
            <th style="width:170px">最新实测 / Tmin 余量</th>
            <th style="width:150px">同源速率 / 阈值</th>
            <th>异常判定</th>
            <th style="width:215px">联动任务</th>
            <th style="width:100px">操作</th>
          </tr>
        </thead>
        <tbody>${body}</tbody>
      </table>
    </div>`;
}

function renderIowTab(st, iowData) {
  let rows = iowData.iows;
  if (st.severity === '高危') rows = rows.filter(x => x.status === '越界');
  if (st.severity === '预警') rows = rows.filter(x => x.status === '偏离');
  if (st.iowFilter !== '全部') rows = rows.filter(x => x.status === st.iowFilter);

  const pills = ['全部', '越界', '偏离', '未接 PI', '正常'].map(k =>
    `<button type="button" class="cmf-pill${st.iowFilter === k ? ' active' : ''}" data-action="cmf-iow-filter" data-value="${esc(k)}">${esc(k)}</button>`
  ).join('');

  const statusChipHtml = s => {
    if (s === '越界') return '<span class="chip red">越界</span>';
    if (s === '偏离') return '<span class="chip amber">偏离</span>';
    if (s === '正常') return '<span class="chip green">正常</span>';
    return '<span class="chip grey">未接 PI</span>';
  };

  const iowRows = rows.length ? rows.map(x => {
    const valHtml = x.value === ''
      ? '<span class="muted">待接入</span>'
      : `<b class="cmf-mono ${x.status === '越界' ? 'cmf-val-danger' : x.status === '偏离' ? 'cmf-val-warn' : 'cmf-val-ok'}">${esc(x.value)} ${esc(x.unit)}</b>`;
    return `<tr class="${x.status === '越界' ? 'cmf-row-high' : x.status === '偏离' ? 'cmf-row-warn' : ''}">
      <td>${statusChipHtml(x.status)}</td>
      <td>
        <div class="cmf-cell-main">${esc(x.variable)}</div>
        <div class="cmf-cell-sub">${esc(x.id)}${x.tag ? ` · ${esc(x.tag)}` : ''}</div>
      </td>
      <td class="cmf-mono"><span class="lnk" data-action="go" data-hash="#/loop/${esc(x.loopId)}">${esc(x.loopId)}</span></td>
      <td>${esc(x.linkedDmsText)}</td>
      <td>${valHtml}<div class="cmf-cell-sub">限值：${esc(x.limitText)}</div></td>
      <td>${renderIowMonthlyCellHTML(x.weeklyEval, esc)}</td>
      <td><button type="button" class="btn sm ghost-blue" data-action="modal" data-modal="evalIow" data-loop="${esc(x.loopId)}" data-iow-id="${esc(x.id)}" data-variable="${esc(x.variable)}" data-tag="${esc(x.tag)}" data-unit="${esc(x.unit)}" data-value="${esc(x.value)}">录入读数</button></td>
    </tr>`;
  }).join('') : `<tr><td colspan="7" class="cmf-empty">当前筛选条件下无 IOW 条目</td></tr>`;

  const histRows = iowData.auditRows.length ? iowData.auditRows.map(h => {
    const shiftChip = h.shiftDays != null
      ? (h.shiftDays < 0
        ? `<span class="chip red">提前 ${Math.abs(h.shiftDays)} 天</span>`
        : h.shiftDays > 0
          ? `<span class="chip blue">延后 ${h.shiftDays} 天</span>`
          : '<span class="chip grey">当日调整</span>')
      : '<span class="chip grey">—</span>';
    return `<tr>
      <td class="cmf-mono" style="font-weight:600;color:#1f3851">${esc(h.taskId)}</td>
      <td>${esc(h.target)}</td>
      <td>${esc(h.source)}</td>
      <td class="cmf-mono">${esc(h.from)} → <b>${esc(h.to)}</b></td>
      <td>${shiftChip}</td>
      <td class="cmf-mono muted">${esc(h.at)}${h.changedBy ? ` · ${esc(h.changedBy)}` : ''}</td>
    </tr>`;
  }).join('') : `<tr><td colspan="6" class="cmf-empty">暂无任务改期与提前期审计记录</td></tr>`;

  const hasIowFilter = st.severity !== '全部' || st.iowFilter !== '全部';
  return `
    <div class="cmf-toolbar">
      <span class="cmf-toolbar-lab">状态</span>${pills}
      ${hasIowFilter ? '<button type="button" class="btn sm" data-action="cmf-iow-clear">清空筛选</button>' : ''}
      <div class="cmf-spacer"></div>
      <span class="comp-result-hint">显示 ${rows.length} / ${iowData.iows.length} 项</span>
    </div>
    <div class="cmf-table-wrap">
      <table class="grid">
        <thead>
          <tr>
            <th style="width:86px">状态</th>
            <th style="width:230px">IOW 编号与参数</th>
            <th style="width:86px">所属回路</th>
            <th style="width:190px">关联机理</th>
            <th style="width:230px">当前值 / 限值</th>
            <th style="width:190px">近 4 周判定（月报）</th>
            <th style="width:100px">操作</th>
          </tr>
        </thead>
        <tbody>${iowRows}</tbody>
      </table>
    </div>
    <div class="cmf-sec-head">
      <h3><span class="head-bar"></span>IOW 越界与任务提前期审计</h3>
      <span class="right">共 ${iowData.auditRows.length} 条记录</span>
    </div>
    <div class="cmf-table-wrap">
      <table class="grid">
        <thead>
          <tr>
            <th style="width:160px">任务编号</th>
            <th style="width:210px">回路 / 对象</th>
            <th style="width:170px">改期来源</th>
            <th style="width:230px">原到期日 → 变更后到期日</th>
            <th style="width:110px">日期变化</th>
            <th>操作时间</th>
          </tr>
        </thead>
        <tbody>${histRows}</tbody>
      </table>
    </div>`;
}

function renderGapsTab(st, effGaps, backlog) {
  const toggleBar = `
    <div class="cmf-toolbar">
      <div class="cmf-seg-group" role="group" aria-label="缺口视角">
        <button type="button" class="cmf-seg-btn${st.gapView === 'effective' ? ' active' : ''}" data-action="cmf-gap-view" data-value="effective">生效机理缺口（高优先 · ${effGaps.length}）</button>
        <button type="button" class="cmf-seg-btn${st.gapView === 'review' ? ' active' : ''}" data-action="cmf-gap-view" data-value="review">核认滞留清单（${backlog.total}）</button>
      </div>
    </div>`;

  if (st.gapView === 'effective') {
    const filtered = effGaps.filter(g => {
      if (st.severity === '高危') return g.gapStatus === '未覆盖';
      if (st.severity === '预警') return g.gapStatus !== '未覆盖';
      return true;
    });
    if (!filtered.length) {
      return `${toggleBar}
        <div class="cmf-empty">
          <b>当前范围内已人工裁定的生效机理均已挂接在期任务（0 项裸奔）</b>
          ${backlog.total ? `<div class="cmf-empty-actions"><button type="button" class="btn sm ghost-blue" data-action="cmf-gap-view" data-value="review">查看核认滞留清单（${backlog.total} 项）→</button></div>` : ''}
        </div>`;
    }
    const body = filtered.map(g => {
      const chipCls = g.gapStatus === '未覆盖' ? 'red' : 'amber';
      return `<tr class="${g.gapStatus === '未覆盖' ? 'cmf-row-high' : 'cmf-row-warn'}">
        <td><span class="chip ${chipCls}">${esc(g.gapStatus)}</span></td>
        <td><div class="cmf-cell-main">${esc(g.unitLabel)}</div></td>
        <td class="cmf-mono">${g.loopId ? `<span class="lnk" data-action="go" data-hash="#/loop/${esc(g.loopId)}">${esc(g.loopId)}</span>` : '—'}</td>
        <td>${esc(g.mechLabel)}</td>
        <td><span class="chip blue">${esc(g.adjudication)}</span></td>
        <td>${esc(g.ndt)}</td>
        <td><button type="button" class="btn sm primary" data-action="modal" data-modal="addTask" data-loop="${esc(g.loopId || 'C005')}">发起检验任务</button></td>
      </tr>`;
    }).join('');
    return `${toggleBar}
      <div class="cmf-table-wrap">
        <table class="grid">
          <thead>
            <tr>
              <th style="width:92px">缺口状态</th>
              <th style="width:170px">设备 / 部件</th>
              <th style="width:90px">所属回路</th>
              <th style="width:240px">GB/T 30579 机理</th>
              <th style="width:105px">人工裁定</th>
              <th>推荐检测手段</th>
              <th style="width:130px">操作</th>
            </tr>
          </thead>
          <tbody>${body}</tbody>
        </table>
      </div>`;
  }

  if (!backlog.rows.length) {
    return `${toggleBar}<div class="cmf-empty">当前所选范围暂无核认滞留项</div>`;
  }
  const rBody = backlog.rows.map(r => {
    const codePills = r.codes.length
      ? r.codes.map(c => `<span class="cmf-code-pill">${esc(c)}</span>`).join('')
      : '<span class="muted">—</span>';
    return `<tr class="${r.recPending > 0 ? 'cmf-row-warn' : ''}">
      <td>
        <div class="cmf-cell-main">${esc(r.assetId)}</div>
        <div class="cmf-cell-sub">${esc(r.assetName)}</div>
      </td>
      <td class="cmf-mono">${r.loopId ? `<span class="lnk" data-action="go" data-hash="#/loop/${esc(r.loopId)}">${esc(r.loopId)}</span>` : '—'}</td>
      <td>${r.condPending ? `<span class="chip amber">工况待核认 ${r.condPending}</span>` : '<span class="chip green">工况已确认</span>'}</td>
      <td>${r.recPending ? `<span class="chip blue">待裁定 ${r.recPending} 项</span>` : '<span class="muted">0</span>'}</td>
      <td>${codePills}</td>
      <td style="font-size:12.5px;color:#4a5866;white-space:normal">${esc(r.detailText)}</td>
      <td><button type="button" class="btn sm ghost-blue" data-action="go" data-hash="#/equipment/${esc(r.assetId)}">去设备档案核认 →</button></td>
    </tr>`;
  }).join('');
  return `${toggleBar}
    <div class="cmf-table-wrap">
      <table class="grid">
        <thead>
          <tr>
            <th style="width:200px">设备 / 管道</th>
            <th style="width:82px">所属回路</th>
            <th style="width:128px">工况核认状态</th>
            <th style="width:118px">机理待裁定</th>
            <th style="width:145px">待裁定条款</th>
            <th>受影响部件 / 管道明细</th>
            <th style="width:148px">操作</th>
          </tr>
        </thead>
        <tbody>${rBody}</tbody>
      </table>
    </div>`;
}

function viewCmfPage() {
  const st = cmfState();
  const { allLoops, loops, scope } = getScopedLoops(DB.loopDataMap, DB.loopLedger, st.scope);
  st.scope = scope;

  const equipment = Array.isArray(DB.equipment) ? DB.equipment : [];
  const cmls = Array.isArray(DB.cmls) ? DB.cmls : [];
  const tasks = allTasks();
  const catalog = Array.isArray(DB.mechanisms) ? DB.mechanisms : [];
  const aliases = (DB.mechanismMeta && DB.mechanismMeta.aliases) || {};

  const badActors = buildBadActors({ loops, equipment, cmls, tasks, scope });
  const iowData = buildIowAlertsAndAudit({ loops, tasks, scope });
  const effGaps = buildEffectiveCoverageGaps({ loops, equipment, tasks, catalog, aliases, scope });
  const backlog = buildReviewBacklog({ loops, equipment, scope });

  const scopeOpts = `<option value="ALL"${scope === 'ALL' ? ' selected' : ''}>全部回路 (${allLoops.length})</option>`
    + allLoops.map(lp => `<option value="${esc(lp.id)}"${scope === lp.id ? ' selected' : ''}>${esc(lp.id)}${lp.name ? ` · ${esc(lp.name)}` : ''}</option>`).join('');

  const sevBtns = [
    { v: '全部', label: '全部', dot: '', cls: '' },
    { v: '高危', label: '高危', dot: 'red', cls: 'sev-high' },
    { v: '预警', label: '预警', dot: 'amber', cls: 'sev-warn' }
  ].map(s => `<button type="button" class="cmf-pill ${s.cls}${st.severity === s.v ? ' active' : ''}" data-action="cmf-sev" data-value="${s.v}">${s.dot ? `<span class="dot ${s.dot}"></span>` : ''}${s.label}</button>`).join('');

  const tabItems = [
    { id: 'bad-actors', label: '测厚异常 · Bad Actors', count: badActors.length, cls: badActors.some(x => x.severity === '高危') ? 'red' : (badActors.length ? 'amber' : '') },
    { id: 'iow', label: 'IOW 越界与提前期审计', count: iowData.counts.alertTotal, cls: iowData.counts.exceed ? 'red' : (iowData.counts.deviate ? 'amber' : '') },
    { id: 'gaps', label: '覆盖缺口与核认盲区', count: effGaps.length + backlog.total, cls: effGaps.some(x => x.gapStatus === '未覆盖') ? 'red' : ((effGaps.length + backlog.total) ? 'amber' : '') }
  ];

  const tabContent = st.tab === 'iow'
    ? renderIowTab(st, iowData)
    : st.tab === 'gaps'
      ? renderGapsTab(st, effGaps, backlog)
      : renderBadActorsTab(st, badActors);

  const activeRow = st.drawerId ? badActors.find(r => r.id === st.drawerId) : null;

  return `
    <div class="dash-headbar">
      <h1 class="dash-title"><span class="dash-title-dot"></span>腐蚀异常与预警中心</h1>
      <select id="cmf-scope-select" class="dash-scope-select" aria-label="回路范围">${scopeOpts}</select>
      <div class="cmf-spacer"></div>
      <div class="cmf-sev-pills" role="group" aria-label="严重度筛选">${sevBtns}</div>
      <button type="button" class="btn sm" data-action="cmf-refresh">⟳ 刷新</button>
    </div>
    <div class="cmf-wrap">
      ${renderKpiStrip(st, { badActors, iowData, effGaps, backlog })}
      <section class="cmf-panel">
        <div class="cmf-tabs" role="tablist">
          ${tabItems.map(t => `<button type="button" class="cmf-tab-btn${st.tab === t.id ? ' active' : ''}" data-action="cmf-tab" data-tab="${t.id}" role="tab" aria-selected="${st.tab === t.id}">${esc(t.label)}<span class="cmf-tab-count ${t.cls}">${t.count}</span></button>`).join('')}
        </div>
        ${tabContent}
      </section>
    </div>
    ${activeRow ? renderTrendDrawerHTML(activeRow, st.hiddenSources) : ''}`;
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const action = el.dataset.action;
    const st = cmfState();
    if (action === 'cmf-kpi') {
      st.tab = el.dataset.tab || 'bad-actors';
      if (el.dataset.gapView) st.gapView = el.dataset.gapView;
      render();
      return;
    }
    if (action === 'cmf-tab') {
      st.tab = el.dataset.tab || 'bad-actors';
      render();
      return;
    }
    if (action === 'cmf-sev') {
      st.severity = el.dataset.value || '全部';
      render();
      return;
    }
    if (action === 'cmf-src') {
      st.srcFilter = el.dataset.value || '全部来源';
      render();
      return;
    }
    if (action === 'cmf-type') {
      st.typeFilter = el.dataset.value || '全部类型';
      render();
      return;
    }
    if (action === 'cmf-iow-filter') {
      st.iowFilter = el.dataset.value || '全部';
      render();
      return;
    }
    if (action === 'cmf-bad-clear') {
      st.severity = '全部';
      st.srcFilter = '全部来源';
      st.typeFilter = '全部类型';
      st.badQuery = '';
      render();
      return;
    }
    if (action === 'cmf-iow-clear') {
      st.severity = '全部';
      st.iowFilter = '全部';
      render();
      return;
    }
    if (action === 'cmf-gap-view') {
      st.gapView = el.dataset.value || 'effective';
      render();
      return;
    }
    if (action === 'cmf-drawer-open') {
      st.drawerId = el.dataset.id || null;
      render();
      return;
    }
    if (action === 'cmf-drawer-close') {
      st.drawerId = null;
      render();
      return;
    }
    if (action === 'cmf-drawer-toggle-src') {
      const src = el.dataset.src;
      if (src) {
        st.hiddenSources = { ...(st.hiddenSources || {}), [src]: !st.hiddenSources?.[src] };
        render();
      }
      return;
    }
    if (action === 'cmf-refresh') {
      hydrateWorkspace(true).then(() => toast('已刷新最新数据')).catch(() => toast('刷新失败，请检查服务连接', 'warn'));
    }
  });

  document.addEventListener('change', e => {
    if (e.target && e.target.id === 'cmf-scope-select') {
      cmfState().scope = e.target.value || 'ALL';
      cmfState().drawerId = null;
      render();
    }
  });

  document.addEventListener('input', e => {
    if (e.target && e.target.id === 'cmf-bad-search') {
      const pos = e.target.selectionStart;
      cmfState().badQuery = e.target.value;
      render();
      const next = document.getElementById('cmf-bad-search');
      if (next) {
        next.focus();
        try { next.setSelectionRange(pos, pos); } catch (_) { /* ignore */ }
      }
    }
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && cmfState().drawerId) {
      cmfState().drawerId = null;
      render();
    }
  });
}

registerRoutes({ cmf: () => viewCmfPage() });

export { viewCmfPage };
