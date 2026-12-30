/* dashboard —— 设备工程师单视图只读监控驾驶舱（支持回路作用域筛选与带参下钻） */
import DB from '../data/db.js';
import { ui } from '../core/store.js';
import { esc, statusChip, toast } from '../core/ui.js';
import { hydrateWorkspace } from '../core/sync.js';
import { allTasks, computeTaskCounts, deriveCoverageStatus } from '../core/tasks.js';
import { sameMechanism, isMechanismCovered } from '../core/mechanisms.js';
import {
  taskTypeOf,
  taskTypeTone,
  taskTargetLabel,
  taskStatusLabel
} from '../core/task-state.js';
import { activeConditionUnitsForAsset } from '../core/contact-surfaces.js';
import {
  isConditionConfirmed,
  validRecognitionOf,
  candidateItemsFromRecognition
} from '../core/condition-review.js';
import { registerRoutes, render } from '../core/router.js';

const MOCK_RATE_LOOPS = [
  { id: 'FSHL1', name: '酸水汽提进料', rate: 27.527, mock: true },
  { id: 'FSHL2', name: '加氢高分油', rate: 8.124, mock: true },
  { id: 'XHS', name: '循环氢', rate: 2.453, mock: true },
  { id: 'FS2', name: '反应流出物', rate: 1.812, mock: true },
  { id: 'FS1', name: '新鲜原料', rate: 1.105, mock: true }
];

const MOCK_PI_POINTS = [
  { id: 'LIC-201.T-201', category: '温度', badge: 'PI', value: 138, unit: '℃', delta: '+2', dir: 'up', decimals: 0, status: '正常', mock: true },
  { id: 'PIC-201.P-401', category: '压力', badge: 'PI', value: 0.860, unit: 'MPa', delta: '+0.04', dir: 'up', decimals: 3, status: '正常', mock: true },
  { id: 'AI-301.ER-S401', category: '腐蚀探针', badge: 'LPR', value: 0.524, unit: 'mm/y', delta: '+0.18', dir: 'up', decimals: 3, status: '越界', mock: true },
  { id: 'TI-101.V-17', category: '温度', badge: 'PI', value: 246, unit: '℃', delta: '-1', dir: 'down', decimals: 0, status: '正常', mock: true },
  { id: 'AIC-401.H2S', category: '腐蚀探针', badge: 'PI', value: 8420, unit: 'ppm', delta: '+312', dir: 'up', decimals: 0, status: '偏离', mock: true },
  { id: 'FI-301.R-301', category: '压力', badge: 'PI', value: 1240, unit: 'Nm³/h', delta: '-15', dir: 'down', decimals: 0, status: '正常', mock: true }
];

function getAllLoops() {
  if (DB.loopDataMap && Object.keys(DB.loopDataMap).length) {
    return Object.values(DB.loopDataMap).filter(Boolean);
  }
  if (DB.loopLedger && DB.loopLedger.id) return [DB.loopLedger];
  return [];
}

function scopedLoops(allLoops) {
  const scope = ui.dashScope || 'ALL';
  if (scope === 'ALL') return { loops: allLoops, scope: 'ALL', isAll: true };
  const found = allLoops.filter(lp => lp && lp.id === scope);
  if (found.length) return { loops: found, scope, isAll: false };
  return { loops: allLoops, scope: 'ALL', isAll: true };
}

function assetsForLoops(loops, isAll) {
  const equipment = Array.isArray(DB.equipment) ? DB.equipment : [];
  if (isAll) return equipment;
  const loopIds = new Set(loops.map(lp => String(lp.id || '').trim()).filter(Boolean));
  const memberIds = new Set();
  loops.forEach(lp => {
    (lp.members || []).forEach(m => {
      if (!m || typeof m !== 'object') return;
      const aid = String(m.assetId || '').trim();
      const tag = String(m.tag || '').trim();
      if (aid) memberIds.add(aid);
      if (tag) memberIds.add(tag);
    });
  });
  return equipment.filter(eq => {
    if (!eq || typeof eq !== 'object') return false;
    const id = String(eq.id || '').trim();
    if (id && memberIds.has(id)) return true;
    if (Array.isArray(eq.loopIds) && eq.loopIds.some(lid => loopIds.has(String(lid || '').trim()))) return true;
    if (eq.loopId && loopIds.has(String(eq.loopId).trim())) return true;
    return false;
  });
}

function reviewStatsForAssets(assets) {
  let confirmedUnits = 0;
  let pendingUnits = 0;
  let pendingRecs = 0;
  (Array.isArray(assets) ? assets : []).forEach(asset => {
    if (!asset || typeof asset !== 'object') return;
    const units = activeConditionUnitsForAsset(asset);
    units.forEach(unit => {
      if (isConditionConfirmed(unit)) {
        confirmedUnits += 1;
        const valid = validRecognitionOf(unit);
        if (valid) {
          const candidates = candidateItemsFromRecognition(valid.mechanisms);
          pendingRecs += candidates.filter(m =>
            m && m.source === '推荐' && (m.status === '疑似' || m.status === '潜在')
          ).length;
        }
      } else {
        pendingUnits += 1;
      }
    });
  });
  return {
    confirmedUnits,
    pendingUnits,
    totalUnits: confirmedUnits + pendingUnits,
    pendingRecs
  };
}

function loopReviewProgress(loop) {
  const stats = reviewStatsForAssets(assetsForLoops([loop], false));
  return { confirmed: stats.confirmedUnits, total: stats.totalUnits };
}

function tasksForScopedLoops(loops, isAll) {
  if (isAll) return allTasks();
  const loopIds = new Set(loops.map(lp => lp.id));
  const list = [];
  loops.forEach(lp => {
    (lp.tasks || []).forEach(t => {
      if (t && !t.loopId) t.loopId = lp.id;
      if (t) list.push(t);
    });
  });
  if (list.length) return list;
  return allTasks().filter(t => t && loopIds.has(t.loopId));
}

function mechanismCodeFor(name, catalog, aliases) {
  const target = String(name || '').trim();
  if (!target) return '';
  if (aliases && Array.isArray(aliases[target]) && aliases[target].length) {
    return aliases[target].join('/');
  }
  const hit = (Array.isArray(catalog) ? catalog : []).find(m =>
    m && (m.name === target || m.code === target || sameMechanism(m.name, target, catalog, aliases))
  );
  return hit && hit.code ? String(hit.code) : '';
}

function buildTopCorrosionLoops(loops) {
  /* 实测速率已按来源隔离，本卡不再读取/排序 CML.maxCr 等台账字段，只保留明确标注的模拟占位。 */
  void loops;
  const rows = MOCK_RATE_LOOPS.map(row => ({ ...row, mock: true }));
  rows.sort((a, b) => Number(b.rate) - Number(a.rate));
  return rows.slice(0, 10);
}

function buildPiMonitorItems(loops) {
  const realItems = [];
  (Array.isArray(loops) ? loops : []).forEach(lp => {
    (lp.iows || []).forEach(iow => {
      const unit = String(iow.unit || '').trim();
      const vText = String(iow.variable || '').trim();
      const hasVal = String(iow.value == null ? '' : iow.value).trim() !== '';
      const status = iow.status || '未知';
      const cat = /温|℃/i.test(vText + unit) ? '温度'
        : /压|MPa|kPa/i.test(vText + unit) ? '压力'
          : '腐蚀探针';
      const tagPrefix = String(iow.tag || iow.id || '').trim();
      realItems.push({
        id: tagPrefix ? `${tagPrefix} · ${vText}` : vText,
        category: cat,
        badge: 'IOW',
        value: hasVal ? String(iow.value) : '待接入',
        unit: hasVal ? unit : '',
        delta: status === '越界' ? '越界' : status === '偏离' ? '偏离' : status === '未知' ? '未接 PI' : '稳定',
        dir: (status === '越界' || status === '偏离') ? 'up' : status === '未知' ? 'neutral' : 'down',
        status,
        loopId: lp.id,
        mock: false
      });
    });
  });

  const jitter = ui.piTick || 0;
  const mocks = MOCK_PI_POINTS.map((p, idx) => {
    const wave = jitter ? (((jitter + idx) % 3) - 1) * (p.decimals >= 3 ? 0.004 : p.value > 500 ? 6 : 1) : 0;
    const val = (p.value + wave).toFixed(p.decimals);
    return { ...p, value: val };
  });
  return [...realItems, ...mocks];
}

function buildMechCoverageSvg(items) {
  const W = 560;
  const H = 178;
  const padL = 32;
  const padR = 14;
  const padT = 16;
  const padB = 38;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const series = [
    { key: 'inTime', name: '在期', color: '#7cb342' },
    { key: 'closed', name: '已闭环', color: '#5b9bd5' },
    { key: 'pendingConfirm', name: '待确认', color: '#e8a33d' },
    { key: 'overdue', name: '超期', color: '#c0504d' }
  ];
  const rows = Array.isArray(items) && items.length
    ? items
    : [{ code: '', label: '暂无机理', short: '暂无机理', inTime: 0, closed: 0, pendingConfirm: 0, overdue: 0 }];
  const totals = rows.map(it => series.reduce((s, sr) => s + (it[sr.key] || 0), 0));
  const maxTotal = Math.max(2, ...totals);
  const yTicks = Math.min(maxTotal, 4);
  const stepVal = maxTotal / yTicks;

  let gridSvg = '';
  for (let i = 0; i <= yTicks; i++) {
    const val = Math.round(stepVal * i);
    const y = padT + plotH - (val / maxTotal) * plotH;
    gridSvg += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#e9edf1" stroke-dasharray="${i === 0 ? '' : '3,3'}"/>`
      + `<text x="${padL - 7}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#788796">${val}</text>`;
  }

  const slotW = plotW / Math.max(rows.length, 1);
  const barW = Math.min(72, Math.max(28, slotW * 0.48));
  let barsSvg = '';
  rows.forEach((it, idx) => {
    const cx = padL + slotW * idx + slotW / 2;
    const x = cx - barW / 2;
    let acc = 0;
    const total = totals[idx];
    const hash = `#/schedules?q=${encodeURIComponent(it.label)}`;
    series.forEach(sr => {
      const v = it[sr.key] || 0;
      if (!v) return;
      const h = (v / maxTotal) * plotH;
      const y = padT + plotH - ((acc + v) / maxTotal) * plotH;
      const tip = `${it.code ? `${it.code} ` : ''}${it.label} · ${sr.name}: ${v} 条`;
      barsSvg += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, h).toFixed(1)}" rx="2" fill="${sr.color}" data-action="go" data-hash="${esc(hash)}" style="cursor:pointer"><title>${esc(tip)}</title></rect>`;
      if (h >= 16) {
        barsSvg += `<text x="${cx.toFixed(1)}" y="${(y + h / 2 + 4).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="600" fill="#fff" pointer-events="none">${v}</text>`;
      }
      acc += v;
    });
    if (total === 0) {
      barsSvg += `<rect x="${x.toFixed(1)}" y="${(padT + plotH - 3).toFixed(1)}" width="${barW.toFixed(1)}" height="3" rx="1.5" fill="#d8dee5" data-action="go" data-hash="${esc(hash)}" style="cursor:pointer"><title>${esc(`${it.label} · 暂无任务（未覆盖）`)}</title></rect>`;
      barsSvg += `<text x="${cx.toFixed(1)}" y="${(padT + plotH - 8).toFixed(1)}" text-anchor="middle" font-size="11" fill="#b63e3a" font-weight="600">0</text>`;
    } else {
      const topY = padT + plotH - (total / maxTotal) * plotH;
      barsSvg += `<text x="${cx.toFixed(1)}" y="${(topY - 5).toFixed(1)}" text-anchor="middle" font-size="11" fill="#4a5866" font-weight="600">${total}</text>`;
    }
    const shortLabel = it.short || (it.code ? `${it.code} ${it.label.slice(0, 5)}` : it.label.slice(0, 7));
    barsSvg += `<text x="${cx.toFixed(1)}" y="${H - 17}" text-anchor="middle" font-size="11.5" fill="#2c3b49" font-weight="500">${esc(shortLabel)}</text>`;
    barsSvg += `<text x="${cx.toFixed(1)}" y="${H - 4}" text-anchor="middle" font-size="10.5" fill="${total === 0 ? '#b63e3a' : '#7b8a98'}">${total === 0 ? '未覆盖' : '已挂任务'}</text>`;
  });

  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="按腐蚀机理检验覆盖堆叠柱图">${gridSvg}${barsSvg}</svg>`;
}

function renderTopLoopsCard(topLoops) {
  const rows = Array.isArray(topLoops) ? topLoops : [];
  const maxVal = Math.max(...rows.map(x => Number(x.rate)).filter(Number.isFinite), 0.1);
  const barColor = rate => (rate >= 5 ? '#d9534f' : rate >= 2 ? '#e67e22' : rate >= 0.5 ? '#e8a33d' : '#2b9bb3');
  return `<div class="chartcard is-mock-card">
    <div class="card-head-row">
      <h4><span class="head-bar"></span>腐蚀速率最快回路 TOP 10</h4>
      <span class="sub-inline">mm/y</span>
      <span class="right chip grey">模拟占位</span>
    </div>
    <div class="rate-top-list">
      ${rows.length ? rows.map((row, idx) => {
        const rate = Number(row.rate);
        const safeRate = Number.isFinite(rate) ? rate : 0;
        const pct = Math.max(4, Math.min(100, (safeRate / maxVal) * 100));
        const col = barColor(safeRate);
        const rank = String(idx + 1).padStart(2, '0');
        return `<div class="rate-row">
          <div class="rate-row-top">
            <span class="rate-rank">${rank}</span>
            <span class="rate-name">${esc(row.id)} ${esc(row.name)}</span>
            <span class="rate-tag mock">模拟</span>
            <b class="rate-val" style="color:${col}">${safeRate.toFixed(3)}</b>
            <span class="rate-unit">mm/y</span>
          </div>
          <div class="rate-track"><div class="rate-fill" style="width:${pct.toFixed(1)}%;background:${col}"></div></div>
        </div>`;
      }).join('') : '<div class="dash-todo-empty">暂无模拟数据</div>'}
    </div>
  </div>`;
}

function renderPiMonitorCard(loops) {
  const cat = ui.piCategory || '全部';
  const mode = ui.piRefreshMode || '自动';
  const items = buildPiMonitorItems(loops).filter(x => cat === '全部' || x.category === cat).slice(0, 6);
  const cats = ['全部', '腐蚀探针', '温度', '压力'];
  const modes = ['自动', '1s', '5s'];
  return `<div class="chartcard">
    <div class="card-head-row">
      <h4><span class="head-bar"></span>在线监测 · PI 实时</h4>
      <div class="pi-cats">
        ${cats.map(c => `<a class="${cat === c ? 'on' : ''}" data-action="pi-cat" data-cat="${esc(c)}">${esc(c)}</a>`).join('')}
      </div>
      <div class="pi-modes">
        ${modes.map(m => `<button type="button" class="pi-mode-btn ${mode === m ? 'on' : ''}" data-action="pi-mode" data-mode="${esc(m)}">${esc(m)}</button>`).join('')}
      </div>
    </div>
    <div class="pi-grid">
      ${items.map(it => {
        const alertCls = it.status === '越界' ? 'alert-red' : it.status === '偏离' ? 'alert-amber' : it.status === '未知' ? 'is-unknown' : '';
        const deltaCls = it.dir === 'up' ? 'up' : it.dir === 'down' ? 'down' : 'neutral';
        const arrow = it.dir === 'up' ? '▲ ' : it.dir === 'down' ? '▼ ' : '';
        const valCls = it.value === '待接入' ? 'pi-val muted' : 'pi-val';
        return `<div class="pi-card ${alertCls} ${it.mock ? 'is-mock' : ''} ${it.loopId ? 'clickable' : ''}" ${it.loopId ? `data-action="go" data-hash="#/loop/${esc(encodeURIComponent(it.loopId))}"` : ''}>
          <div class="pi-card-top">
            <span class="pi-dot">▣</span>
            <span class="pi-tag-name" title="${esc(it.id)}">${esc(it.id)}</span>
            <span class="pi-badge ${it.mock ? 'mock' : 'real'}">${esc(it.badge)}${it.mock ? '·模拟' : ''}</span>
          </div>
          <div class="pi-card-bottom">
            <div class="pi-val-wrap"><b class="${valCls}">${esc(it.value)}</b><span class="pi-unit">${esc(it.unit)}</span></div>
            <span class="pi-delta ${deltaCls}">${arrow}${esc(it.delta)}</span>
          </div>
        </div>`;
      }).join('')}
    </div>
  </div>`;
}

function renderTodoQueueCard(tasks, catalog, aliases) {
  const activeTasks = tasks.filter(t => t && t.status !== '已驳回');
  const rank = st => (st === '超期' ? 0 : st === '待确认' ? 1 : st === '在期' ? 2 : 3);
  const todoTasks = activeTasks
    .filter(t => t.status === '超期' || t.status === '待确认' || t.status === '在期')
    .slice()
    .sort((a, b) => rank(a.status) - rank(b.status) || String(a.dueDate || '').localeCompare(String(b.dueDate || '')))
    .slice(0, 5);
  const equipment = Array.isArray(DB.equipment) ? DB.equipment : [];
  return `<div class="chartcard">
    <div class="card-head-row">
      <h4><span class="head-bar"></span>近期待办任务队列</h4>
      <span class="right lnk" data-action="go" data-hash="#/schedules">查看全部任务 (${activeTasks.length}) →</span>
    </div>
    <div class="dash-todo-list">
      ${todoTasks.length ? todoTasks.map(t => {
        const stCls = t.status === '超期' ? 'st-overdue' : t.status === '待确认' ? 'st-pending' : 'st-intime';
        const target = taskTargetLabel(t, equipment) || (Array.isArray(t.assetIds) ? t.assetIds.join('、') : '') || '—';
        const dmCode = mechanismCodeFor(t.dm, catalog, aliases);
        const hash = `#/schedules?q=${encodeURIComponent(t.id || '')}`;
        return `<div class="dash-todo-item ${stCls}" data-action="go" data-hash="${esc(hash)}" title="${esc(t.desc || '')}">
          <div class="dash-todo-main">
            <div class="dash-todo-top">
              <span class="dash-todo-id">${esc(t.id || '—')}</span>
              <span class="chip ${taskTypeTone(t)}">${esc(taskTypeOf(t))}</span>
              ${statusChip(taskStatusLabel(t.status))}
            </div>
            <div class="dash-todo-meta"><b>${esc(target)}</b> · ${dmCode ? `${esc(dmCode)} ` : ''}${esc(t.dm || '—')}</div>
          </div>
          <div class="dash-todo-side">
            <span class="dash-todo-due ${t.status === '超期' ? 'overdue' : ''}">到期 ${esc(t.dueDate || '—')}</span>
            <span class="dash-todo-drill">查看 →</span>
          </div>
        </div>`;
      }).join('') : '<div class="dash-todo-empty">当前暂无待办检验任务</div>'}
    </div>
  </div>`;
}

function viewHome() {
  const allLoops = getAllLoops();
  const { loops, scope, isAll } = scopedLoops(allLoops);
  const tasks = tasksForScopedLoops(loops, isAll);
  const k = computeTaskCounts(tasks);
  const activeTasks = tasks.filter(t => t && t.status !== '已驳回');
  const catalog = Array.isArray(DB.mechanisms) ? DB.mechanisms : [];
  const aliases = (DB.mechanismMeta && DB.mechanismMeta.aliases) || {};

  const scopedAssets = assetsForLoops(loops, isAll);
  const reviewStats = reviewStatsForAssets(scopedAssets);
  const reviewGap = reviewStats.pendingUnits + reviewStats.pendingRecs;

  const mechList = [];
  const addMech = raw => {
    const m = String(raw || '').trim();
    if (m && !mechList.some(x => sameMechanism(m, x, catalog, aliases))) mechList.push(m);
  };
  loops.forEach(lp => {
    (lp.mechanisms || []).forEach(addMech);
    (lp.members || []).forEach(mem => {
      String((mem && mem.mech) || '').split(/[\s，,、;；]+/).filter(Boolean).forEach(addMech);
    });
  });
  activeTasks.forEach(t => addMech(t.dm));

  const mechCov = mechList.map(dm => {
    const matched = tasks.filter(t => sameMechanism(t.dm, dm, catalog, aliases));
    const mc = computeTaskCounts(matched);
    const activeCount = matched.filter(t => t && t.status !== '已驳回').length;
    const code = mechanismCodeFor(dm, catalog, aliases);
    const shortBase = dm.replace(/\(.*?\)|（.*?）/g, '');
    return {
      label: dm,
      code,
      short: code ? `${code} ${shortBase.slice(0, 5)}` : shortBase.slice(0, 7),
      ...mc,
      activeCount,
      covered: isMechanismCovered(dm, activeTasks, catalog, aliases)
    };
  });
  const uncoveredList = mechCov.filter(m => !m.covered);

  const iows = loops.flatMap(lp => (Array.isArray(lp.iows) ? lp.iows : []));
  const iowExceed = iows.filter(i => i && i.status === '越界').length;
  const iowDeviate = iows.filter(i => i && i.status === '偏离').length;
  const iowUnknown = iows.filter(i => i && i.status === '未知').length;
  const iowAlert = iowExceed + iowDeviate;
  const iowDrillHash = loops.length === 1 ? `#/loop/${encodeURIComponent(loops[0].id)}` : '#/loops';

  const cmfList = loops.map(lp => {
    const lTasks = Array.isArray(lp.tasks) ? lp.tasks : [];
    const lc = computeTaskCounts(lTasks);
    const lStatus = deriveCoverageStatus(lTasks);
    const lMechs = [];
    const addLoopMech = raw => {
      const m = String(raw || '').trim();
      if (m && !lMechs.some(x => sameMechanism(m, x, catalog, aliases))) lMechs.push(m);
    };
    (lp.mechanisms || []).forEach(addLoopMech);
    (lp.members || []).forEach(mem => {
      String((mem && mem.mech) || '').split(/[\s，,、;；]+/).filter(Boolean).forEach(addLoopMech);
    });
    const lpIows = Array.isArray(lp.iows) ? lp.iows : [];
    const prog = loopReviewProgress(lp);
    return {
      loop: lp.id,
      name: lp.name || lp.id,
      memberCount: Array.isArray(lp.members) ? lp.members.length : 0,
      prog,
      dms: lMechs.length,
      ...lc,
      iowEx: lpIows.filter(i => i && i.status === '越界').length,
      iowDv: lpIows.filter(i => i && i.status === '偏离').length,
      iowUk: lpIows.filter(i => i && i.status === '未知').length,
      status: lStatus
    };
  });

  const kpiCards = [
    {
      label: '超期任务', value: k.overdue, unit: '条',
      tone: 'tone-red', dot: 'red', alert: k.overdue > 0 ? 'is-red-alert' : '',
      sub: k.overdue > 0 ? '需立即安排执行/回传' : '当前无超期检验任务',
      drill: '查看 →', hash: `#/schedules?status=${encodeURIComponent('超期')}`
    },
    {
      label: '待确认任务', value: k.pendingConfirm, unit: '条',
      tone: 'tone-amber', dot: 'amber', alert: k.pendingConfirm > 0 ? 'is-amber-alert' : '',
      sub: k.pendingConfirm > 0 ? '待工程师确认或驳回' : '无待人工确认任务',
      drill: '去处理 →', hash: `#/schedules?status=${encodeURIComponent('待确认')}`
    },
    {
      label: '待核认缺口', value: reviewGap, unit: '项',
      tone: 'tone-blue', dot: 'blue', alert: '',
      sub: `工况待核认 ${reviewStats.pendingUnits} · 机理待核认 ${reviewStats.pendingRecs}`,
      drill: '去核认 →', hash: '#/components'
    },
    {
      label: '未覆盖机理', value: uncoveredList.length, unit: '类',
      tone: uncoveredList.length > 0 ? 'tone-grey' : 'tone-green',
      dot: uncoveredList.length > 0 ? 'grey' : 'green', alert: '',
      sub: uncoveredList.length
        ? uncoveredList.map(u => u.code || u.label).join('、')
        : '全部机理已挂检验任务',
      drill: '排查 →', hash: '#/cmf'
    },
    {
      label: 'IOW 异常', value: iowAlert, unit: '项',
      tone: iowExceed > 0 ? 'tone-red' : iowDeviate > 0 ? 'tone-amber' : 'tone-grey',
      dot: iowExceed > 0 ? 'red' : iowDeviate > 0 ? 'amber' : 'grey',
      alert: iowExceed > 0 ? 'is-red-alert' : iowDeviate > 0 ? 'is-amber-alert' : '',
      sub: `越界 ${iowExceed} · 偏离 ${iowDeviate} · 未知 ${iowUnknown}`,
      drill: '去回路 →', hash: iowDrillHash
    }
  ];

  const scopeOptions = `<option value="ALL"${scope === 'ALL' ? ' selected' : ''}>全部回路 (${allLoops.length})</option>`
    + allLoops.map(lp => `<option value="${esc(lp.id)}"${scope === lp.id ? ' selected' : ''}>${esc(lp.id)} · ${esc(lp.name || lp.id)}</option>`).join('');

  return `<div class="dash-headbar">
    <h1 class="dash-title"><span class="dash-title-dot"></span>驾驶舱 · 设备工程师工作台</h1>
    <select id="dash-scope-select" class="dash-scope-select" aria-label="回路作用域">${scopeOptions}</select>
    <div class="right">
      <button type="button" class="btn sm" data-action="dash-refresh">⟳ 刷新</button>
    </div>
  </div>
  <div class="dash-wrap">
    <section class="dash-kpi-card" aria-label="关键行动指标">
      <div class="kpis kpis-5" style="border:0">
        ${kpiCards.map(card => `<div class="dash-kpi ${card.tone} ${card.alert}" data-action="go" data-hash="${esc(card.hash)}">
          <div class="lab"><span class="dot ${card.dot}"></span>${esc(card.label)}</div>
          <div class="kpi-val-row"><span class="val">${card.value}</span><span class="val-unit">${esc(card.unit)}</span></div>
          <div class="foot"><span class="sub-detail" title="${esc(card.sub)}">${esc(card.sub)}</span><span class="drill">${esc(card.drill)}</span></div>
        </div>`).join('')}
      </div>
    </section>

    <div class="dash-row2">
      <div class="chartcard">
        <div class="card-head-row">
          <h4><span class="head-bar"></span>按腐蚀机理检验覆盖</h4>
          <span class="right lnk" data-action="go" data-hash="#/cmf">腐蚀管理总览 →</span>
        </div>
        <div class="dash-svg-wrap">${buildMechCoverageSvg(mechCov)}</div>
        ${mechCov.length ? `<div class="dash-mech-chips">
          ${mechCov.map(m => `<button type="button" class="dash-mech-chip ${m.covered ? '' : 'uncovered'}" data-action="go" data-hash="#/schedules?q=${encodeURIComponent(m.label)}">
            ${m.code ? `<span class="code">${esc(m.code)}</span>` : ''}<span>${esc(m.label)}</span><b>${m.activeCount}条</b>
          </button>`).join('')}
        </div>` : ''}
        <div class="dash-chart-foot">
          <div class="legend">
            <span><i style="background:#7cb342"></i>在期</span>
            <span><i style="background:#5b9bd5"></i>已闭环</span>
            <span><i style="background:#e8a33d"></i>待确认</span>
            <span><i style="background:#c0504d"></i>超期</span>
          </div>
        </div>
      </div>

      ${renderPiMonitorCard(loops)}
    </div>

    <div class="dash-row2">
      ${renderTopLoopsCard(buildTopCorrosionLoops(loops))}
      ${renderTodoQueueCard(tasks, catalog, aliases)}
    </div>

    <section class="dash-table-card" aria-label="腐蚀回路态势总表">
      <div class="dash-table-head">
        <h4><span class="head-bar"></span>腐蚀回路态势总表</h4>
        <span class="right">共 ${cmfList.length} 个回路</span>
      </div>
      <div class="grid-scroll">
        <table class="grid">
          <thead><tr>
            <th>回路名称</th><th>编号</th><th class="num">范围成员</th><th>工况核认进度</th>
            <th class="num">损伤机理</th><th class="num">在期</th><th class="num">超期</th>
            <th class="num">待确认</th><th class="num">已闭环</th><th>IOW 状态</th><th>覆盖状态</th>
          </tr></thead>
          <tbody>${cmfList.length ? cmfList.map(c => {
            const pct = c.prog.total ? Math.round((c.prog.confirmed / c.prog.total) * 100) : 0;
            const iowCell = c.iowEx > 0
              ? `<span class="chip red">越界 ${c.iowEx}</span>${c.iowDv ? ` <span class="chip amber">偏离 ${c.iowDv}</span>` : ''}`
              : c.iowDv > 0
                ? `<span class="chip amber">偏离 ${c.iowDv}</span>`
                : c.iowUk > 0
                  ? `<span class="chip grey">未知 ${c.iowUk}</span>`
                  : '<span class="chip green">正常</span>';
            const rowCls = c.overdue > 0 ? 'cmf-row-high' : c.pendingConfirm > 0 ? 'cmf-row-warn' : c.status === '在期' ? 'cmf-row-ok' : '';
            return `<tr class="${rowCls}">
              <td><span class="lnk" data-action="go" data-hash="#/loop/${esc(encodeURIComponent(c.loop))}"><b>${esc(c.name)}</b></span></td>
              <td style="font-family:Consolas,monospace;font-weight:600">${esc(c.loop)}</td>
              <td class="num">${c.memberCount}</td>
              <td><div class="dash-prog-wrap"><div class="dash-prog-track"><div class="dash-prog-fill" style="width:${pct}%"></div></div><span class="dash-prog-txt">${c.prog.confirmed} / ${c.prog.total} (${pct}%)</span></div></td>
              <td class="num">${c.dms}</td>
              <td class="num">${c.inTime}</td>
              <td class="num" style="color:${c.overdue ? '#b63e3a' : 'inherit'};font-weight:${c.overdue ? '700' : '400'}">${c.overdue}</td>
              <td class="num" style="color:${c.pendingConfirm ? '#b67c14' : 'inherit'};font-weight:${c.pendingConfirm ? '700' : '400'}">${c.pendingConfirm}</td>
              <td class="num">${c.closed}</td>
              <td>${iowCell}</td>
              <td>${statusChip(c.status)}</td>
            </tr>`;
          }).join('') : '<tr><td colspan="11" class="empty">暂无腐蚀回路</td></tr>'}</tbody>
        </table>
      </div>
    </section>
  </div>`;
}

let piTimer = null;

function syncPiTimer() {
  if (piTimer) { clearInterval(piTimer); piTimer = null; }
  const mode = ui.piRefreshMode || '自动';
  const ms = mode === '1s' ? 1000 : mode === '5s' ? 5000 : 0;
  if (ms > 0) {
    piTimer = setInterval(() => {
      if ((location.hash || '#/home').startsWith('#/home')) {
        ui.piTick = (ui.piTick || 0) + 1;
        render();
      }
    }, ms);
  }
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
  if (a === 'pi-cat') {
    ui.piCategory = el.dataset.cat || '全部';
    render();
  } else if (a === 'pi-mode') {
    ui.piRefreshMode = el.dataset.mode || '自动';
    syncPiTimer();
    render();
  } else if (a === 'dash-refresh') {
    hydrateWorkspace(true).then(() => toast('已刷新驾驶舱数据')).catch(() => render());
  }
});

document.addEventListener('change', e => {
  if (e.target && e.target.id === 'dash-scope-select') {
    ui.dashScope = e.target.value || 'ALL';
    render();
  }
});

registerRoutes({ home: () => viewHome() });

export { viewHome, buildTopCorrosionLoops, renderTopLoopsCard };
