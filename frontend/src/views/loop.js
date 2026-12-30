/* loop —— 腐蚀回路主页（「回路清单 | 全厂 IOW 监控」双页签）与详情路由 */
import DB from '../data/db.js';
import { state, ui } from '../core/store.js';
import { esc, statusChip, section, grid } from '../core/ui.js';
import { registerRoutes, render } from '../core/router.js';
import { viewLedgerLoop } from './loop-ledger.js';
import { formatTemperatureDisplay } from '../core/temperature-display.js';
import {
  getScopedLoops,
  assetsForLoopScope,
  buildIowAlertsAndAudit,
  renderIowMonthlyCellHTML
} from '../core/corrosion-alerts.js';
import { allTasks, computeTaskCounts, deriveCoverageStatus } from '../core/tasks.js';
import { activeConditionUnitsForAsset } from '../core/contact-surfaces.js';
import {
  isConditionConfirmed,
  validRecognitionOf,
  candidateItemsFromRecognition
} from '../core/condition-review.js';

function loopsState() {
  if (!ui.loopsView || typeof ui.loopsView !== 'object') {
    ui.loopsView = {
      tab: 'loops',
      status: '全部',
      query: '',
      iowFilter: '全部',
      iowQuery: '',
      memberFilter: '全部',
      memberQuery: '',
      taskStatus: '全部',
      taskMechFilter: ''
    };
  }
  return ui.loopsView;
}

function resolveLoopList() {
  const { allLoops } = getScopedLoops(DB.loopDataMap, DB.loopLedger, 'ALL');
  if (allLoops.length) return allLoops;
  return Array.isArray(DB.loops) ? DB.loops.filter(Boolean) : [];
}

function loopStatsForRow(lp, equipment, tasks) {
  const assets = assetsForLoopScope(equipment, [lp], false);
  let confirmed = 0;
  let totalUnits = 0;
  let effCount = 0;
  let pendCount = 0;

  assets.forEach(asset => {
    activeConditionUnitsForAsset(asset).forEach(unit => {
      totalUnits += 1;
      if (!isConditionConfirmed(unit)) return;
      confirmed += 1;
      const valid = validRecognitionOf(unit);
      if (!valid || !Array.isArray(valid.mechanisms)) return;
      effCount += valid.mechanisms.filter(m =>
        m && m.source === '人工' && (m.status === '确定' || m.status === '疑似')
      ).length;
      pendCount += candidateItemsFromRecognition(valid).filter(m =>
        m && m.source === '推荐' && (m.status === '疑似' || m.status === '潜在')
      ).length;
    });
  });

  const loopTasks = Array.isArray(lp.tasks) && lp.tasks.length
    ? lp.tasks
    : tasks.filter(t => t && t.loopId === lp.id);
  const taskCounts = computeTaskCounts(loopTasks);
  const covStatus = deriveCoverageStatus(loopTasks);

  const iowStats = buildIowAlertsAndAudit({ loops: [lp], tasks: loopTasks, scope: lp.id }).counts;
  return { confirmed, totalUnits, effCount, pendCount, taskCounts, covStatus, iowStats };
}

function iowBadgeGroup(c) {
  const parts = [];
  if (c.exceed) parts.push(`<span class="chip red">越界 ${c.exceed}</span>`);
  if (c.deviate) parts.push(`<span class="chip amber">偏离 ${c.deviate}</span>`);
  if (c.normal) parts.push(`<span class="chip green">正常 ${c.normal}</span>`);
  if (c.unknown) parts.push(`<span class="chip grey">未接 PI ${c.unknown}</span>`);
  return parts.join(' ') || '<span class="muted">暂无</span>';
}

function taskBadgeGroup(tc) {
  const parts = [];
  if (tc.overdue) parts.push(`<span class="chip red">超期 ${tc.overdue}</span>`);
  if (tc.pendingConfirm) parts.push(`<span class="chip amber">待确认 ${tc.pendingConfirm}</span>`);
  if (tc.inTime) parts.push(`<span class="chip green">在期 ${tc.inTime}</span>`);
  if (tc.closed) parts.push(`<span class="chip grey">闭环 ${tc.closed}</span>`);
  return parts.join(' ') || '<span class="muted">无任务</span>';
}

function viewLoopList() {
  const st = loopsState();
  const allLoops = resolveLoopList();
  const equipment = Array.isArray(DB.equipment) ? DB.equipment : [];
  const tasks = allTasks();
  const iowData = buildIowAlertsAndAudit({ loops: allLoops, tasks, scope: 'ALL' });
  const defaultLoopId = (allLoops[0] && allLoops[0].id) || 'C005';

  const headActions = st.tab === 'iows'
    ? `<button type="button" class="btn primary sm" data-action="modal" data-modal="addIow" data-loop="${esc(defaultLoopId)}">＋ 新增 IOW</button>`
    : `<button type="button" class="btn sm" data-action="modal" data-modal="importExcel">⇪ 导入 Excel 台账</button>
       <button type="button" class="btn primary sm" data-action="modal" data-modal="newLoop">＋ 新建腐蚀回路</button>`;

  const head = `
    <div class="dash-headbar">
      <h1 class="dash-title"><span class="dash-title-dot"></span>腐蚀回路</h1>
      <div class="cmf-seg-group" role="tablist" aria-label="腐蚀回路视图">
        <button type="button" class="cmf-seg-btn${st.tab !== 'iows' ? ' active' : ''}" data-action="loops-tab" data-tab="loops" role="tab" aria-selected="${st.tab !== 'iows'}">回路清单 (${allLoops.length})</button>
        <button type="button" class="cmf-seg-btn${st.tab === 'iows' ? ' active' : ''}" data-action="loops-tab" data-tab="iows" role="tab" aria-selected="${st.tab === 'iows'}">全厂 IOW 监控 (${iowData.counts.total})</button>
      </div>
      <div class="cmf-spacer"></div>
      ${headActions}
    </div>`;

  if (st.tab === 'iows') {
    const q = String(st.iowQuery || '').trim().toLowerCase();
    const filtered = iowData.iows.filter(x => {
      if (st.iowFilter !== '全部' && x.status !== st.iowFilter) return false;
      if (q && `${x.id} ${x.variable} ${x.tag} ${x.loopId} ${x.linkedDmsText}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const pills = ['全部', '越界', '偏离', '未接 PI', '正常'].map(k =>
      `<button type="button" class="cmf-pill${st.iowFilter === k ? ' active' : ''}" data-action="loops-iow-filter" data-value="${esc(k)}">${esc(k)}</button>`
    ).join('');

    const statusChipHtml = s => {
      if (s === '越界') return '<span class="chip red">越界</span>';
      if (s === '偏离') return '<span class="chip amber">偏离</span>';
      if (s === '正常') return '<span class="chip green">正常</span>';
      return '<span class="chip grey">未接 PI</span>';
    };

    const rows = filtered.length ? filtered.map(x => {
      const valHtml = x.value === ''
        ? '<span class="muted">待接入</span>'
        : `<b class="cmf-mono ${x.status === '越界' ? 'cmf-val-danger' : x.status === '偏离' ? 'cmf-val-warn' : 'cmf-val-ok'}">${esc(x.value)} ${esc(x.unit)}</b>`;
      return `<tr class="${x.status === '越界' ? 'cmf-row-high' : x.status === '偏离' ? 'cmf-row-warn' : ''}">
        <td>${statusChipHtml(x.status)}</td>
        <td><div class="cmf-cell-main">${esc(x.variable)}</div><div class="cmf-cell-sub">${esc(x.id)}${x.tag ? ` · ${esc(x.tag)}` : ''}</div></td>
        <td class="cmf-mono"><span class="lnk" data-action="loops-go-iow" data-loop="${esc(x.loopId)}">${esc(x.loopId)}</span></td>
        <td>${esc(x.linkedDmsText)}</td>
        <td>${valHtml}<div class="cmf-cell-sub">限值：${esc(x.limitText)}</div></td>
        <td>${renderIowMonthlyCellHTML(x.weeklyEval, esc)}</td>
        <td><button type="button" class="btn sm ghost-blue" data-action="modal" data-modal="evalIow" data-loop="${esc(x.loopId)}" data-iow-id="${esc(x.id)}" data-variable="${esc(x.variable)}" data-tag="${esc(x.tag)}" data-unit="${esc(x.unit)}" data-value="${esc(x.value)}">录入 PI 值</button></td>
      </tr>`;
    }).join('') : `<tr><td colspan="7" class="cmf-empty">当前筛选条件下无 IOW 条目</td></tr>`;

    return `${head}
      <div class="cmf-wrap">
        <section class="cmf-panel">
          <div class="cmf-toolbar">
            <span class="cmf-toolbar-lab">状态</span>${pills}
            ${(st.iowFilter !== '全部' || Boolean(q)) ? '<button type="button" class="btn sm" data-action="loops-iow-clear">清空筛选</button>' : ''}
            <div class="cmf-spacer"></div>
            <span class="comp-result-hint">显示 ${filtered.length} / ${iowData.iows.length} 项</span>
            <input id="loops-iow-search" class="cmf-search" type="search" placeholder="筛选参数 / 编号 / 回路 / 机理" value="${esc(st.iowQuery || '')}">
          </div>
          <div class="cmf-table-wrap">
            <table class="grid">
              <thead>
                <tr>
                  <th style="width:86px">状态</th>
                  <th style="width:235px">IOW 编号与参数</th>
                  <th style="width:90px">所属回路</th>
                  <th style="width:210px">关联机理</th>
                  <th style="width:225px">当前值 / 限值</th>
                  <th style="width:190px">近 4 周判定（月报）</th>
                  <th style="width:105px">操作</th>
                </tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        </section>
      </div>`;
  }

  const q = String(st.query || '').trim().toLowerCase();
  const loopRowsData = allLoops.map(lp => ({
    lp,
    stats: loopStatsForRow(lp, equipment, tasks)
  })).filter(({ lp, stats }) => {
    if (st.status !== '全部' && stats.covStatus !== st.status) return false;
    if (q) {
      const hay = `${lp.id} ${lp.name || ''} ${lp.plant || ''} ${lp.process || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const statusPills = ['全部', '在期', '超期', '待确认', '未覆盖'].map(s =>
    `<button type="button" class="cmf-pill${st.status === s ? ' active' : ''}" data-action="loops-status" data-value="${esc(s)}">${esc(s)}</button>`
  ).join('');

  const bodyRows = loopRowsData.length ? loopRowsData.map(({ lp, stats }) => {
    const memberCount = Array.isArray(lp.members) ? lp.members.length : 0;
    const pct = stats.totalUnits ? Math.round((stats.confirmed / stats.totalUnits) * 100) : 0;
    const plantText = [lp.plant, lp.process].filter(Boolean).join(' / ') || '—';
    const rowCls = stats.taskCounts.overdue > 0 ? 'cmf-row-high' : stats.taskCounts.pendingConfirm > 0 ? 'cmf-row-warn' : stats.covStatus === '在期' ? 'cmf-row-ok' : '';
    return `<tr class="${rowCls}">
      <td><span class="lnk cmf-mono" data-action="go" data-hash="#/loop/${esc(lp.id)}">${esc(lp.id)}</span></td>
      <td><span class="lnk" data-action="go" data-hash="#/loop/${esc(lp.id)}">${esc(lp.name || lp.id)}</span></td>
      <td>${esc(plantText)}</td>
      <td class="num cmf-mono">${memberCount}</td>
      <td>
        <div class="dash-prog-wrap">
          <div class="dash-prog-track"><div class="dash-prog-fill" style="width:${pct}%"></div></div>
          <span class="dash-prog-txt">${stats.confirmed} / ${stats.totalUnits} (${pct}%)</span>
        </div>
      </td>
      <td><span class="chip blue">生效 ${stats.effCount}</span> <span class="chip amber">待裁 ${stats.pendCount}</span></td>
      <td>${iowBadgeGroup(stats.iowStats)}</td>
      <td>${taskBadgeGroup(stats.taskCounts)}</td>
      <td>${statusChip(stats.covStatus)}</td>
    </tr>`;
  }).join('') : `<tr><td colspan="9" class="cmf-empty">没有符合条件的腐蚀回路</td></tr>`;

  return `${head}
    <div class="cmf-wrap">
      <section class="cmf-panel">
        <div class="cmf-toolbar">
          <span class="cmf-toolbar-lab">覆盖状态</span>${statusPills}
          ${(st.status !== '全部' || Boolean(q)) ? '<button type="button" class="btn sm" data-action="loops-clear">清空筛选</button>' : ''}
          <div class="cmf-spacer"></div>
          <span class="comp-result-hint">显示 ${loopRowsData.length} / ${allLoops.length} 个</span>
          <input id="loops-search" class="cmf-search" type="search" placeholder="筛选编号 / 名称 / 装置" value="${esc(st.query || '')}">
        </div>
        <div class="cmf-table-wrap">
          <table class="grid" id="loops">
            <thead>
              <tr>
                <th style="width:82px">回路编号</th>
                <th>腐蚀回路名称</th>
                <th style="width:220px">装置 / 工序</th>
                <th class="num" style="width:84px">范围成员</th>
                <th style="width:168px">工况核认进度</th>
                <th style="width:146px">生效 / 待裁机理</th>
                <th style="width:148px">IOW 状态</th>
                <th style="width:142px">检验任务</th>
                <th style="width:82px">覆盖状态</th>
              </tr>
            </thead>
            <tbody>${bodyRows}</tbody>
          </table>
        </div>
      </section>
    </div>`;
}

function viewLoop(id) {
  const allLoops = resolveLoopList();
  const l = (DB.loops || []).find(x => x.id === id) || allLoops.find(x => x.id === id) || allLoops[0] || { id };
  return viewLedgerLoop(l);
}

function loopComponents() {
  const sideText = side => side === 'tube' ? '管程' : side === 'shell' ? '壳程' : '不适用';
  const rangeText = c => {
    if (!Array.isArray(c.scopeRefs)) return c.loop || '—';
    if (!c.scopeRefs.length) return '未挂载';
    return c.scopeRefs.map(ref => `${ref.loopId}·${sideText(ref.scopeSide)}`).join(' / ');
  };
  return `<div class="pad">${section('部件/风险评估',
    grid({
      id: 'looprbi',
      columns: [{ label: '部件' }, { label: '回路' }, { label: '范围侧' }, { label: '失效模式' }, { label: '最差关键度' }, { label: '评估编号' }, { label: '状态' }],
      rows: DB.components.map(c => {
        const rawRbi = String(c.rbi == null ? '' : c.rbi).trim();
        const hasUnit = /℃\s*$/.test(rawRbi);
        const rbiFormatted = formatTemperatureDisplay(rawRbi.replace(/\s*℃\s*$/, ''));
        const rbiText = rbiFormatted ? `${rbiFormatted}${hasUnit ? ' ℃' : ''}` : '—';
        return `<tr><td>${esc(c.name)}</td><td>${esc(c.loop || '—')}</td><td>${esc(rangeText(c))}</td><td>${esc(c.fm)}</td><td>${esc(c.critical)}</td><td>${esc(rbiText)}</td><td>${statusChip(rbiText)}</td></tr>`;
      })
    }))}</div>`;
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const action = el.dataset.action;
    const st = loopsState();
    if (action === 'loops-tab') {
      st.tab = el.dataset.tab === 'iows' ? 'iows' : 'loops';
      render();
      return;
    }
    if (action === 'loops-status') {
      st.status = el.dataset.value || '全部';
      render();
      return;
    }
    if (action === 'loops-iow-filter') {
      st.iowFilter = el.dataset.value || '全部';
      render();
      return;
    }
    if (action === 'loops-clear') {
      st.status = '全部';
      st.query = '';
      render();
      return;
    }
    if (action === 'loops-iow-clear') {
      st.iowFilter = '全部';
      st.iowQuery = '';
      render();
      return;
    }
    if (action === 'loops-go-iow') {
      const lid = el.dataset.loop;
      if (lid) {
        state.tab[`loop:${lid}`] = '操作窗口 (IOW)';
        location.hash = `#/loop/${lid}`;
      }
    }
  });

  document.addEventListener('input', e => {
    if (!e.target) return;
    if (e.target.id === 'loops-search' || e.target.id === 'loops-iow-search') {
      const id = e.target.id;
      const pos = e.target.selectionStart;
      if (id === 'loops-search') loopsState().query = e.target.value;
      else loopsState().iowQuery = e.target.value;
      render();
      const next = document.getElementById(id);
      if (next) {
        next.focus();
        try { next.setSelectionRange(pos, pos); } catch (_) { /* ignore */ }
      }
    }
  });
}

registerRoutes({
  loops: () => viewLoopList(),
  loop: p => viewLoop(p[1])
});

export { loopComponents, viewLoopList };
