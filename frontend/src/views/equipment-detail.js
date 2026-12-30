/* equipment-detail —— 设备详情：friday 式信息排布 + 原型蓝橙配色 */
import DB from '../data/db.js';
import { state, ui } from '../core/store.js';
import { render } from '../core/router.js';
import { esc } from '../core/ui.js';
import { getMemberList } from './components.js';
import { tasksForAsset } from '../core/tasks.js';
import { DETAIL_TABS, normalizeDetailTab, buildDetailModel } from '../core/equipment-detail.js';
import { buildArchiveModel } from '../core/mechanism-archive.js';
import { renderMechanismArchive, syncArchiveEquipment, clearArchiveModal } from './mechanism-archive.js';
import { resolveThicknessContext, renderThicknessTrendsTab } from './thickness-trends.js';
import { resolveIowChartSeries, renderIowTrendSvg } from '../core/iow-trends.js';
import { renderConditionReview } from './condition-review.js';
import { renderPartRecognition } from './part-recognition.js';
import { formatTemperatureDisplay } from '../core/temperature-display.js';
import {
  buildBadActors,
  buildIowAlertsAndAudit,
  renderIowMonthlyCellHTML
} from '../core/corrosion-alerts.js';
import { activeConditionUnitsForAsset } from '../core/contact-surfaces.js';
import {
  isConditionConfirmed,
  validRecognitionOf,
  candidateItemsFromRecognition
} from '../core/condition-review.js';
import {
  isDataVerificationTask,
  isIsoCalendarDate,
  THICKNESS_SOURCE_OPTIONS,
  taskActionLabel,
  taskMethodLabel,
  latestReturnSummaryText
} from '../core/task-state.js';

const ICONS = {
  arrowLeft: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="m11 18-6-6 6-6"/></svg>',
  printer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V3h12v6"/><rect x="6" y="14" width="12" height="7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M18 12h.01"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 5 6v6c0 4.2 2.9 7.3 7 9 4.1-1.7 7-4.8 7-9V6l-7-3Z"/><path d="m9 12 2 2 4-4"/></svg>',
  layers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 16 9 5 9-5"/></svg>',
  activity: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l2.5-7 5 14L17 12h4"/></svg>',
  clipboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2M8.5 10h7M8.5 14h7M8.5 18h4"/></svg>',
  history: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/></svg>',
  archive: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16v14H4z"/><path d="M3 3h18v4H3zM9 11h6"/></svg>',
  warning: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.7 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.7a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>',
  info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/></svg>',
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H5v18h14V8l-5-5Z"/><path d="M14 3v5h5M8 13h8M8 17h6"/></svg>',
  bolt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m13 2-8 12h7l-1 8 8-12h-7l1-8Z"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>',
  chevronDown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="m6 9 6 6 6-6"/></svg>'
};

function icon(name) {
  return ICONS[name] || '';
}

function list(value) {
  return Array.isArray(value) ? value : [];
}

function evidence(text, tone = '') {
  return `<span class="eqd-evidence${tone ? ` eqd-evidence-${tone}` : ''}">${esc(text)}</span>`;
}

function unitValue(value, unit, fallback = '—') {
  const text = String(value == null ? '' : value).trim();
  return text ? `${esc(text)} ${esc(unit)}` : fallback;
}

function temperatureValue(value, fallback = '—') {
  const text = formatTemperatureDisplay(value);
  return text ? `${esc(text)} ℃` : fallback;
}

function sideNoteValue(value) {
  const raw = value == null ? '' : String(value);
  return raw.replace(
    /工作温度(\s+)(-?\d+(?:\.\d+)?)\s*\/\s*(-?\d+(?:\.\d+)?)(\s*℃)/g,
    (_, _space, inlet, outlet, unit) => `工作温度 进${inlet}/出${outlet}${unit}`
  );
}

function sectionLeaf(equipment) {
  const source = String((equipment && equipment.section) || '').trim();
  const last = source.split('_').map(part => part.trim()).filter(Boolean).pop();
  return last || (equipment && equipment.group) || '设备';
}

function statusTone(status) {
  if (status === '在役' || status === '正常' || status === '已闭环' || status === '已批准') return 'ok';
  if (status === '待确认' || status === '偏离' || status === '限压运行' || status === '待实测') return 'warn';
  if (status === '已测') return 'ok';
  if (status === '超期' || status === '越界') return 'danger';
  if (status === '在期') return 'info';
  return 'neutral';
}

function chip(text, tone = 'neutral') {
  const dot = tone === 'neutral' || tone === 'warn' || tone === 'danger' ? '<i class="eqd-dot"></i>' : '';
  return `<span class="eqd-chip eqd-chip-${tone}">${dot}${esc(text)}</span>`;
}

function taskStatusLabel(status) {
  return status === '在期' || status === '超期' ? `待执行（${status}）` : (status || '—');
}

function equipmentLoopIds(equipment) {
  if (!equipment || typeof equipment !== 'object') return [];
  if (Array.isArray(equipment.loopIds)) {
    return equipment.loopIds.map(id => String(id || '').trim()).filter(Boolean).sort();
  }
  if (equipment.loopId) return [String(equipment.loopId)];
  // 旧数据没有 loopIds/loopId：仅当旧页面确有 C005 回路时兼容，不把新模型的显式 [] 当旧数据。
  return DB.loopDataMap && DB.loopDataMap.C005 ? ['C005'] : [];
}

function getLoopForEquipment(equipment) {
  const loopId = equipmentLoopIds(equipment)[0] || '';
  if (loopId && DB.loopDataMap && DB.loopDataMap[loopId]) return DB.loopDataMap[loopId];
  if (loopId && DB.loopLedger && DB.loopLedger.id === loopId) return DB.loopLedger;
  return { id: loopId, name: '', iows: [], tasks: [], members: [] };
}

function renderTopline(equipment) {
  return `<div class="eqd-topline">
    <div class="eqd-crumbs">
      <a class="eqd-back" href="#/equipment">${icon('arrowLeft')}返回设备台账</a>
      <span class="eqd-crumb-sep">/</span>
      <span>${esc(sectionLeaf(equipment))}</span>
      <span class="eqd-crumb-sep">/</span>
      <span class="eqd-crumb-mono">${esc(equipment.id || '—')}</span>
    </div>
    <div class="eqd-top-actions">
      <button type="button" class="eqd-btn" data-action="print">${icon('printer')}打印</button>
    </div>
  </div>`;
}

function renderHead(equipment, members, tasks, model) {
  const loopIds = equipmentLoopIds(equipment);
  const loopLinkHtml = loopIds.length
    ? loopIds.map(id => {
        const lp = (DB.loopDataMap && DB.loopDataMap[id]) || (DB.loopLedger && DB.loopLedger.id === id ? DB.loopLedger : null);
        return `<a class="eqd-context-link" data-loop-link="${esc(id)}" href="#/loop/${encodeURIComponent(id)}">${esc(id)} · ${esc((lp && lp.name) || id)} →</a>`;
      }).join('<span class="eqd-hm-sep">、</span>')
    : '<span class="eqd-context-empty">未挂载回路</span>';
  const status = equipment.status || '在役';
  const riskChip = equipment.riskEval
    ? `<span class="eqd-chip eqd-chip-warn"><i class="eqd-dot"></i>台账风险 ${esc(equipment.riskEval)} 级 · 待 RBI 复算</span>`
    : `<span class="eqd-chip eqd-chip-neutral">风险待评</span>`;
  const typeText = [equipment.group, equipment.critical || equipment.sapType].filter(Boolean).join(' · ') || '—';
  const codeText = equipment.sap ? `${equipment.id} · ${equipment.sap}` : (equipment.id || '—');
  const lastInspection = equipment.lastInspection || String(equipment.lastModified || '').split('·')[0].trim() || '—';
  const sourceLabel = equipment.isPipe ? '管道数据' : '设备数据';
  const gaps = model && model.gaps;
  let gapDetailsHtml = '';
  if (gaps && gaps.count) {
    const parts = [];
    if (gaps.unmeasured) {
      parts.push(`尚有 ${gaps.unmeasuredCount} 个 CML 无有来源测厚记录；台账名义值仅参考（非实测）`);
    }
    if (gaps.ledgerRiskOnly) parts.push(`台账风险 ${equipment.riskEval} 级尚未经 RBI 复算`);
    parts.push(`关联检验任务 ${tasks.length} 条`);
    gapDetailsHtml = `<details class="eqd-gap-details">
      <summary class="eqd-gap-summary">${icon('warning')}<span>数据口径待核实（${gaps.count}）</span></summary>
      <div class="eqd-gap-panel">${esc(parts.join('；'))}。数据口径：<b>${sourceLabel}台账导入 · 仅名义值</b>（原始资料：${sourceLabel} / 管道数据）。</div>
    </details>`;
  }
  return `<header class="eqd-head">
    <div class="eqd-idrow">
      <span class="eqd-tag">${esc(equipment.id || '—')}</span>
      <h1 class="eqd-title">${esc(equipment.short || equipment.id || '未命名设备')}</h1>
      ${chip(status, status === '在役' ? 'ok' : statusTone(status))}
      ${riskChip}
      ${gapDetailsHtml}
    </div>
    <div class="eqd-headmeta">
      <span><b>设备类别与级别</b>　${esc(typeText)}</span>
      <i class="eqd-hm-sep"></i>
      <span><b>位号 / 编码</b>　<span style="font-family:var(--eqd-mono)">${esc(codeText)}</span></span>
      <i class="eqd-hm-sep"></i>
      <span><b>所属腐蚀回路</b>　${loopLinkHtml}</span>
      <i class="eqd-hm-sep"></i>
      <span>当前部件范围：<b>全部部件（${members.length}）</b></span>
      <span class="eqd-hm-push eqd-hm-right">最近定检 ${esc(lastInspection)}</span>
    </div>
  </header>`;
}

function renderMetrics(equipment, model, key, loop) {
  const units = activeConditionUnitsForAsset(equipment);
  let confirmed = 0;
  let eff = 0;
  let pend = 0;
  units.forEach(unit => {
    if (!isConditionConfirmed(unit)) return;
    confirmed += 1;
    const valid = validRecognitionOf(unit);
    if (!valid || !Array.isArray(valid.mechanisms)) return;
    eff += valid.mechanisms.filter(m =>
      m && m.source === '人工' && (m.status === '确定' || m.status === '疑似')
    ).length;
    pend += candidateItemsFromRecognition(valid).filter(m =>
      m && m.source === '推荐' && (m.status === '疑似' || m.status === '潜在')
    ).length;
  });
  const totalUnits = units.length;
  const allConfirmed = totalUnits > 0 && confirmed === totalUnits;

  const taskList = Array.isArray(model.tasks) ? model.tasks : [];
  const badActors = buildBadActors({
    loops: loop && loop.id ? [loop] : [],
    equipment: [equipment],
    cmls: list(DB.cmls),
    tasks: taskList,
    scope: 'ALL'
  }).filter(r => r.assetId === equipment.id);

  const sourceSet = new Set(THICKNESS_SOURCE_OPTIONS);
  const hasAnyValidReturn = taskList.some(task =>
    Array.isArray(task && task.returns) && task.returns.some(rec =>
      rec && sourceSet.has(String(rec.thicknessSource || '').trim())
      && isIsoCalendarDate(rec.doneDate)
      && Number(rec.measuredThickness) > 0
    )
  );

  let thicknessValue = `<span class="eqd-metric-word">暂无有来源实测</span>${evidence('四来源独立', 'ok')}`;
  let thicknessNote = `按来源独立记录，CML 台账值不混用。 <button type="button" class="eqd-note-link eqd-thickness-entry" data-action="tab" data-key="${esc(key)}" data-tab="thickness" data-subview="trend">查看测厚趋势与记录 →</button>`;
  let thicknessValCls = 'eqd-metric-value eqd-value-muted';

  if (badActors.length) {
    const top = badActors[0];
    const tminText = top.tmin != null ? ` / ${top.tmin.toFixed(2)}` : '';
    const marginText = top.margin != null ? `余量 ${top.margin >= 0 ? '+' : ''}${top.margin.toFixed(2)} mm · ` : '';
    thicknessValue = `<span class="eqd-metric-word">${esc(top.source)} ${top.latest.toFixed(2)}${tminText} mm</span>${chip(top.severity, top.severity === '高危' ? 'danger' : 'warn')}`;
    thicknessValCls = top.severity === '高危' ? 'eqd-metric-value eqd-value-warn' : 'eqd-metric-value';
    thicknessNote = `${esc(marginText)}按来源独立记录，CML 台账值不混用。 <button type="button" class="eqd-note-link eqd-thickness-entry" data-action="tab" data-key="${esc(key)}" data-tab="thickness" data-subview="trend">查看测厚趋势与记录 →</button>`;
  } else if (hasAnyValidReturn) {
    thicknessValue = `<span class="eqd-metric-word">已实测</span>${evidence('四来源独立', 'ok')}`;
    thicknessValCls = 'eqd-metric-value';
  }

  const nextTask = model.nextInspection;
  const activeCount = taskList.filter(t => t.status === '在期').length;
  const closedCount = taskList.filter(t => t.status === '已闭环').length;
  const overdueCount = taskList.filter(t => t.status === '超期').length;
  let nextValue = `<span class="eqd-metric-word">暂无计划</span>`;
  let nextNote = `最近检验 ${esc(equipment.lastInspection || '—')}`;
  if (nextTask) {
    nextValue = `${esc(nextTask.dueDate || '—')} ${chip(taskStatusLabel(nextTask.status), statusTone(nextTask.status))}`;
    nextNote = `在期 ${activeCount} · 已闭环 ${closedCount}${overdueCount ? ` · 超期 ${overdueCount}` : ''}`;
  }

  return `<section class="eqd-metrics" aria-label="四个常驻决策锚点">
    <div class="eqd-metric">
      <div class="eqd-metric-label">工况核认进度</div>
      <div class="eqd-metric-value ${allConfirmed ? '' : 'eqd-value-warn'}"><span class="eqd-metric-word">${confirmed} / ${totalUnits} ${allConfirmed ? '已确认' : '待核认'}</span></div>
      <div class="eqd-metric-note">${allConfirmed ? '全部接触面已确认' : `尚有 ${totalUnits - confirmed} 个接触面待核认`}　<button type="button" class="eqd-note-link" data-action="tab" data-key="${esc(key)}" data-tab="risk">查看风险 →</button></div>
    </div>
    <div class="eqd-metric">
      <div class="eqd-metric-label">腐蚀减薄机理</div>
      <div class="eqd-metric-value"><span class="eqd-metric-word">${eff} 生效 · ${pend} 待裁</span></div>
      <div class="eqd-metric-note">${model.mechanisms.uncovered.length} 类生效机理未覆盖　<button type="button" class="eqd-note-link" data-action="tab" data-key="${esc(key)}" data-tab="archive">机理档案 →</button></div>
    </div>
    <div class="eqd-metric">
      <div class="eqd-metric-label">四来源测厚状态</div>
      <div class="${thicknessValCls}">${thicknessValue}</div>
      <div class="eqd-metric-note">${thicknessNote}</div>
    </div>
    <div class="eqd-metric">
      <div class="eqd-metric-label">检验任务与下次到期</div>
      <div class="eqd-metric-value ${nextTask ? '' : 'eqd-value-muted'}">${nextValue}</div>
      <div class="eqd-metric-note">${nextNote}　<button type="button" class="eqd-note-link" data-action="tab" data-key="${esc(key)}" data-tab="thickness" data-subview="tasks">查看检验任务 →</button></div>
    </div>
  </section>`;
}

function renderNotice(equipment, model, tasks) {
  const gaps = model.gaps;
  if (!gaps || !gaps.count) return '';
  const parts = [];
  if (gaps.unmeasured) {
    parts.push(`尚有 ${gaps.unmeasuredCount} 个 CML 无有来源测厚记录；台账名义值仅参考（非实测）`);
  }
  if (gaps.ledgerRiskOnly) parts.push(`台账风险 ${equipment.riskEval} 级尚未经 RBI 复算`);
  parts.push(`关联检验任务 ${tasks.length} 条`);
  return `<div class="eqd-notice">
    <span class="eqd-notice-icon">${icon('warning')}</span>
    <span class="eqd-notice-tag">数据口径待核实（${gaps.count}）</span>
    <span class="eqd-notice-text">${esc(parts.join('；'))}。</span>
  </div>`;
}

function renderTabs(activeTab, key, tasksCount = 0, echsCount = 0) {
  return `<nav class="eqd-tabs" role="tablist" aria-label="设备详情页签">
    ${DETAIL_TABS.map(tab => {
      const active = tab.id === activeTab;
      const badge = tab.id === 'thickness' && (tasksCount > 0 || echsCount > 0)
        ? `<span class="eqd-tab-badge">${tasksCount} 任务 · ${echsCount} 记录</span>`
        : '';
      return `<button type="button" class="eqd-tab${active ? ' eqd-tab-active' : ''}" data-action="tab" data-key="${esc(key)}" data-tab="${tab.id}" role="tab" aria-selected="${active}">${icon(tab.icon)}${esc(tab.label)}${badge}</button>`;
    }).join('')}
  </nav>`;
}

function renderContentHead(iconName, title, description, actions = '') {
  return `<div class="eqd-content-head">
    <div><h2>${icon(iconName)}${esc(title)}</h2><p>${esc(description)}</p></div>
    ${actions ? `<div class="eqd-content-actions">${actions}</div>` : ''}
  </div>`;
}

/* ---------- 1. 风险评估（结构就位、数据待接入） ---------- */
function renderRiskTab(ctx) {
  const cells = [];
  for (const row of [5, 4, 3, 2, 1]) {
    cells.push(`<span class="eqd-axis">${row}</span>`);
    ['A', 'B', 'C', 'D', 'E'].forEach((col, idx) => {
      const score = row * (idx + 1);
      const tone = score <= 5 ? 'low' : score <= 9 ? 'med' : score <= 14 ? 'medhigh' : 'high';
      cells.push(`<span class="eqd-cell eqd-cell-${tone}">${row}${col}</span>`);
    });
  }
  cells.push('<span></span>');
  ['A', 'B', 'C', 'D', 'E'].forEach(col => cells.push(`<span class="eqd-axis eqd-axis-bottom">${col}</span>`));
  return `${renderPartRecognition(ctx.e)}${renderConditionReview(ctx)}<section class="eqd-content">
    ${renderContentHead('shield', '定量 RBI 风险评估与动态漂移',
      '依据 GB/T 26610 · 当前原型尚未接入 RBI 计算引擎，以下为后续数据的接入位置；不展示推算风险坐标',
      `${evidence('待接入')}<span class="eqd-btn eqd-btn-disabled" aria-disabled="true">风险参数待接入</span><span class="eqd-btn eqd-btn-disabled" aria-disabled="true">高级评估配置 ${icon('chevronDown')}</span>`)}
    <div class="eqd-risk-grid">
      <div class="eqd-card">
        <div class="eqd-card-head"><div><h3>5×5 风险落点与 1–5 年漂移</h3><p>当前台账风险等级：${ctx.e.riskEval ? `${esc(ctx.e.riskEval)} 级` : '待评估'}</p></div>${evidence('待接入')}</div>
        <div class="eqd-matrix-wrap">
          <div class="eqd-matrix">${cells.join('')}</div>
          <div class="eqd-matrix-foot"><span>底色仅为风险矩阵分区示意，无落点数据</span><span class="eqd-legend"><span><i style="background:#eef6e4;border:1px solid #cfe3b6"></i>低</span><span><i style="background:#edf5fc;border:1px solid #c6ddf3"></i>中</span><span><i style="background:#fdf6e0;border:1px solid #f0dda3"></i>中高</span><span><i style="background:#fbeceb;border:1px solid #efc6c3"></i>高</span></span></div>
        </div>
      </div>
      <div class="eqd-risk-side">
        <div class="eqd-card">
          <div class="eqd-card-head"><h3>失效可能性（PoF）拆解</h3>${evidence('待接入')}</div>
          <div class="eqd-factors">
            <div class="eqd-factor"><div class="eqd-factor-label">减薄损伤因子</div><div class="eqd-factor-value eqd-factor-pending">—</div></div>
            <div class="eqd-factor"><div class="eqd-factor-label">外部 / CUI 腐蚀因子</div><div class="eqd-factor-value eqd-factor-pending">—</div></div>
            <div class="eqd-factor"><div class="eqd-factor-label">应力腐蚀因子</div><div class="eqd-factor-value eqd-factor-pending">—</div></div>
          </div>
          <div class="eqd-card-note">后续接入：失效可能性定量拆解与因子依据</div>
        </div>
        <div class="eqd-card">
          <div class="eqd-card-head"><h3>失效后果（CoF）拆解</h3>${evidence('待接入')}</div>
          <div class="eqd-factors">
            <div class="eqd-factor"><div class="eqd-factor-label">安全影响面积</div><div class="eqd-factor-value eqd-factor-pending">—</div></div>
            <div class="eqd-factor"><div class="eqd-factor-label">财务后果</div><div class="eqd-factor-value eqd-factor-pending">—</div></div>
            <div class="eqd-factor"><div class="eqd-factor-label">停产影响</div><div class="eqd-factor-value eqd-factor-pending">—</div></div>
          </div>
          <div class="eqd-card-note">后续接入：后果等级与估算依据</div>
        </div>
        <div class="eqd-risk-footnote">${icon('info')}<div><b>现在已有的判断只有台账风险等级</b>风险等级来自《设备数据》台账，不等同于 RBI 动态风险等级。后续接入 PoF / CoF、漂移轨迹与检验回落模拟后，再由计算引擎填充本页。</div></div>
      </div>
    </div>
  </section>`;
}

/* ---------- 3. 工艺 IOW 与化验 ---------- */
function formatLimit(min, max, unit) {
  const lo = String(min == null ? '' : min).trim();
  const hi = String(max == null ? '' : max).trim();
  const u = String(unit == null ? '' : unit).trim();
  if (!lo && !hi) return '未设定';
  const suffix = u ? ` ${esc(u)}` : '';
  if (lo && hi) return `${esc(lo)} ~ ${esc(hi)}${suffix}`;
  return lo ? `≥ ${esc(lo)}${suffix}` : `≤ ${esc(hi)}${suffix}`;
}

function syncIowEquipment(equipmentId) {
  const id = equipmentId ? String(equipmentId) : null;
  if (!ui.iowView || typeof ui.iowView !== 'object') {
    ui.iowView = { equipmentId: id, selectedIowId: '' };
  } else if (ui.iowView.equipmentId !== id) {
    ui.iowView.equipmentId = id;
    ui.iowView.selectedIowId = '';
  }
  return ui.iowView;
}

function renderIowChartCard(iows, activeRow) {
  const series = resolveIowChartSeries(activeRow);
  const ev = series.evalResult;
  const realValText = series.realValue !== ''
    ? `${series.realValue}${series.unit ? ` ${series.unit}` : ''}`
    : '未接 PI';
  const missingCount = series.weeks.filter(w => !w.valid).length;
  const validNote = missingCount ? `缺数据 ${missingCount} 周` : '4 周数据完整';

  return `<div class="eqd-card" style="margin-bottom:12px" data-iow-chart-card="${esc(series.id)}">
    <div class="eqd-iow-toolbar">
      <div class="eqd-iow-pills" role="tablist" aria-label="切换 IOW 参数">
        ${iows.map(item => {
          const selected = item.id === activeRow.id;
          return `<button type="button" class="eqd-iow-pill${selected ? ' is-active' : ''}" data-action="iow-select" data-iow-id="${esc(item.id)}" role="tab" aria-selected="${selected}">
            <span>${esc(item.variable)}</span><span class="eqd-iow-pill-code">${esc(item.id)}</span>
          </button>`;
        }).join('')}
      </div>
      <div class="eqd-iow-toolbar-right">
        ${series.isMock ? '<span class="eqd-iow-mock-pill" data-iow-mock-badge title="当前未接入 PI 近 4 周历史时序，先展示模拟范围条 preview">PI-模拟</span>' : ''}
        <div class="eqd-iow-legend" aria-label="IOW 图表图例">
          <span class="eqd-iow-legend-item"><i class="eqd-iow-swatch" style="background:#2b7cd3"></i>正常周</span>
          <span class="eqd-iow-legend-item"><i class="eqd-iow-swatch" style="background:#d9534f"></i>越限周</span>
          <span class="eqd-iow-legend-item"><i class="eqd-iow-swatch-line" style="border-color:#d9534f"></i>完整性限值</span>
          <span class="eqd-iow-legend-item"><i class="eqd-iow-swatch-line" style="border-color:#e08a1e"></i>目标限值</span>
        </div>
      </div>
    </div>
    <div class="eqd-iow-summary-grid">
      <div class="eqd-iow-summary-card">
        <div class="eqd-iow-sum-k">当前实时值</div>
        <div class="eqd-iow-sum-v">${esc(realValText)}</div>
        <div class="eqd-iow-sum-sub">${esc(series.isMock ? 'PI 时序待接入' : (series.realStatus || '正常'))}</div>
      </div>
      <div class="eqd-iow-summary-card">
        <div class="eqd-iow-sum-k">完整性 / 目标限值${series.isMock ? '（模拟参考）' : ''}</div>
        <div class="eqd-iow-sum-v" style="font-size:13.5px">${esc(series.limitText)}</div>
        <div class="eqd-iow-sum-sub">关联机理：${esc(activeRow.linkedDmsText || '整条回路')}</div>
      </div>
      <div class="eqd-iow-summary-card">
        <div class="eqd-iow-sum-k">近 4 周判定（月报）</div>
        <div class="eqd-iow-sum-v"><span class="chip ${esc(ev.badgeTone)}">${esc(ev.badge)}</span></div>
        <div class="eqd-iow-sum-sub">${esc(ev.sub)}</div>
      </div>
      <div class="eqd-iow-summary-card">
        <div class="eqd-iow-sum-k">有效统计周</div>
        <div class="eqd-iow-sum-v" style="font-family:var(--eqd-mono)">${ev.validWeeks} / 4 周</div>
        <div class="eqd-iow-sum-sub">${esc(validNote)}</div>
      </div>
    </div>
    <div class="eqd-iow-chart-scroll">${renderIowTrendSvg(series, { width: 1280, height: 340 })}</div>
  </div>`;
}

function renderIowTab(ctx) {
  const { e, loop, tasks } = ctx;
  const loopIds = equipmentLoopIds(e);
  const loopId = (loop && loop.id) || loopIds[0] || '';
  const multiLoop = loopIds.length > 1;
  const iowData = buildIowAlertsAndAudit({
    loops: loop && loop.id ? [loop] : [],
    tasks: Array.isArray(tasks) ? tasks : [],
    scope: loopId || 'ALL'
  });
  const iows = iowData.iows;
  const iv = syncIowEquipment(e.id || null);
  if (iows.length && !iows.some(item => item.id === iv.selectedIowId)) {
    iv.selectedIowId = iows[0].id;
  }
  const activeRow = iows.find(item => item.id === iv.selectedIowId) || iows[0] || null;
  const liveCount = iows.filter(item => item.value !== '').length;
  const actions = `<span class="eqd-mini-flag">已登记规则 ${iows.length}</span><span class="eqd-mini-flag${liveCount < iows.length ? ' eqd-flag-warn' : ''}">已接入实时值 ${liveCount} / ${iows.length}</span><a class="eqd-btn eqd-btn-soft eqd-btn-sm" href="#/loop/${encodeURIComponent(loopId)}">查看${multiLoop ? '首回路' : '回路'} IOW →</a>`;
  const chartCardHtml = activeRow ? renderIowChartCard(iows, activeRow) : '';
  const rows = iows.length ? iows.map(x => {
    const isSelected = activeRow && x.id === activeRow.id;
    const valHtml = x.value !== ''
      ? `${x.tag ? `${esc(x.tag)}：` : ''}<b>${esc(x.value)}</b> ${esc(x.unit)}`
      : '<span style="color:var(--eqd-muted)">— 未接入</span>';
    return `<tr class="eqd-iow-row${isSelected ? ' is-selected' : ''}" data-iow-id="${esc(x.id || '')}" data-iow-row-id="${esc(x.id || '')}">
      <td>${chip(x.status, statusTone(x.status === '未接 PI' ? '未知' : x.status))}</td>
      <td><span class="eqd-td-main">${esc(x.variable)}</span><div class="eqd-td-sub">${esc(x.id)}${x.tag ? ` · ${esc(x.tag)}` : ''}</div></td>
      <td>${esc(x.linkedDmsText)}</td>
      <td class="eqd-td-nowrap">${valHtml}</td>
      <td class="eqd-td-nowrap">${esc(x.limitText)}</td>
      <td>${renderIowMonthlyCellHTML(x.weeklyEval, esc)}</td>
      <td><button type="button" class="btn sm ghost-blue" data-action="modal" data-modal="evalIow" data-loop="${esc(loopId)}" data-iow-id="${esc(x.id)}" data-variable="${esc(x.variable)}" data-tag="${esc(x.tag)}" data-unit="${esc(x.unit)}" data-value="${esc(x.value)}">录入 PI 值</button></td>
    </tr>`;
  }).join('') : '<tr class="eqd-empty-row"><td colspan="7">该回路尚未登记 IOW 规则</td></tr>';
  const primaryLabel = multiLoop ? `首回路 ${loopId}（loopIds[0]）` : `所属腐蚀回路 ${loopId || '—'}`;
  const multiLoopNote = multiLoop ? `多回路设备仅展开首回路 IOW，其他见回路详情（${loopIds.slice(1).join('、')}）` : '';
  const description = `${primaryLabel} · ${iows.length} 项完整性操作窗口${multiLoopNote ? ` · ${multiLoopNote}` : ''}`;
  return `<section class="eqd-content">
    ${renderContentHead('activity', '工艺 IOW', description, actions)}
    ${chartCardHtml}
    <div class="eqd-card">
      <div class="eqd-card-head"><div><h3>所属回路完整性操作窗口（IOW）</h3></div></div>
      <div class="eqd-table-wrap"><table class="eqd-table">
        <thead><tr><th>状态</th><th>IOW 编号与参数</th><th>关联机理</th><th>当前实时值</th><th>完整性 / 目标限值</th><th>近 4 周判定（月报）</th><th>操作</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
    </div>
  </section>`;
}

/* ---------- 4. 测厚与检验（合并视图：测厚趋势与记录 | 检验任务） ---------- */
const WP_SOURCES = [
  { name: '日常巡检', key: 'daily', color: '#d94a4a' },
  { name: '大修', key: 'overhaul', color: '#2f6fed' },
  { name: '定检', key: 'regular', color: '#e08a1e' },
  { name: '年度测厚', key: 'annual', color: '#2e9e6b' }
];
const WP_SOURCE_MAP = Object.fromEntries(WP_SOURCES.map(s => [s.name, s]));
const WP_DEFAULT_RATE_THRESHOLD = 0.600;

function defaultWorkpackState(equipmentId = null) {
  return {
    equipmentId: equipmentId || null,
    subview: 'trend',
    recordScope: 'part',
    treeTab: 'task',
    treeQuery: '',
    selectedTaskId: 'ALL',
    selectedSource: 'ALL',
    selectedDate: 'ALL',
    query: '',
    taskTypeFilter: 'ALL',
    focusedTaskId: null,
    drawerEchId: null
  };
}

function workpackState(equipmentId = null) {
  if (!ui.workpackView || typeof ui.workpackView !== 'object') {
    ui.workpackView = defaultWorkpackState(equipmentId);
  }
  const wp = ui.workpackView;
  if (wp.subview !== 'tasks') wp.subview = 'trend';
  if (wp.recordScope !== 'all') wp.recordScope = 'part';
  if (!wp.selectedDate) wp.selectedDate = 'ALL';
  if (!wp.taskTypeFilter) wp.taskTypeFilter = 'ALL';
  return wp;
}

function syncWorkpackEquipment(equipmentId) {
  const id = equipmentId ? String(equipmentId) : null;
  const wp = workpackState(id);
  if (wp.equipmentId !== id) {
    Object.assign(wp, defaultWorkpackState(id));
  }
  return wp;
}

function finiteNumber(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function parseFoundThickness(foundText) {
  const m = String(foundText || '').match(/(\d+(?:\.\d+)?)\s*mm/i);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function taskMatchesPart(task, partId) {
  const pid = String(partId || '').trim();
  if (!task || !pid) return false;
  const matchToken = raw => {
    const token = String(raw == null ? '' : raw).trim();
    return token === pid || token.startsWith(`${pid}@`);
  };
  if (Array.isArray(task.conditionUnitIds) && task.conditionUnitIds.some(matchToken)) return true;
  if (Array.isArray(task.componentTags) && task.componentTags.some(matchToken)) return true;
  return false;
}

function firstMatchingPartId(task, targets) {
  if (!task || !targets || !targets.hasParts) return '';
  const match = targets.parts.find(part => taskMatchesPart(task, part.id));
  return match ? match.id : '';
}

function recordBelongsToPart(rec, activePart, partCmlSet) {
  if (!rec || !activePart) return false;
  if (rec.cml && partCmlSet && partCmlSet.has(rec.cml)) return true;
  if (rec.cml) return false;
  const pid = String(activePart.id || '').trim();
  const label = String(activePart.label || '').trim();
  if (Array.isArray(rec.partMatchIds) && rec.partMatchIds.some(id => id === pid || String(id).startsWith(`${pid}@`))) {
    return true;
  }
  return Boolean(rec.component && (rec.component === pid || (label && rec.component === label)));
}

function relatedEchs(e, tasks, members) {
  const taskIds = new Set(tasks.map(task => task.id).filter(Boolean));
  const echIds = new Set(tasks.map(task => task.ech).filter(Boolean));
  const memberTags = new Set((Array.isArray(members) ? members : []).map(member => member.tag).filter(Boolean));
  return list(DB.echs).filter(record => record && (
    record.equipment === e.id
    || memberTags.has(record.equipment)
    || taskIds.has(record.scope)
    || echIds.has(record.id)
  ));
}

function enrichEquipmentEchs(e, tasks, rawEchs, cmls) {
  const returnByEchId = new Map();
  const taskById = new Map();
  list(tasks).forEach(task => {
    if (!task) return;
    if (task.id) taskById.set(String(task.id), task);
    list(task.returns).forEach(rec => {
      if (rec && rec.ech) {
        returnByEchId.set(String(rec.ech), { rec, task });
      }
    });
  });

  const cmlByName = new Map();
  list(cmls).forEach(cml => {
    if (cml && cml.name) cmlByName.set(String(cml.name), cml);
  });

  const validSources = new Set(THICKNESS_SOURCE_OPTIONS);
  const ca = finiteNumber(e && e.ca);
  const designLife = finiteNumber(e && e.designLife);
  const defaultRateThreshold = (ca != null && ca > 0 && designLife != null && designLife > 0)
    ? ca / designLife
    : WP_DEFAULT_RATE_THRESHOLD;

  return list(rawEchs).map(record => {
    const id = String(record.id || '').trim();
    const matched = returnByEchId.get(id) || null;
    const ret = matched ? matched.rec : null;
    const taskId = String(record.scope || (matched && matched.task && matched.task.id) || '').trim();
    const task = (taskId && taskById.get(taskId)) || (matched && matched.task) || null;
    const rawSource = String(record.thicknessSource || (ret && ret.thicknessSource) || '').trim();
    const source = validSources.has(rawSource) ? rawSource : '';
    const foundText = String((record.sections && record.sections.found && record.sections.found.what) || '').trim();
    const retThickness = ret ? finiteNumber(ret.measuredThickness) : null;
    const thickness = (retThickness != null && retThickness > 0) ? retThickness : parseFoundThickness(foundText);
    const cmlName = String((ret && ret.cmlName) || '').trim();
    const cml = cmlName ? (cmlByName.get(cmlName) || null) : null;
    // 只读台账最小所需壁厚字段作为参考余量，绝不读 cml.lastValue / cml.maxCr
    const tmin = cml ? (finiteNumber(cml.renewal) ?? finiteNumber(cml.minTk)) : null;
    const compTags = task && Array.isArray(task.componentTags) ? task.componentTags.filter(Boolean) : [];
    const unitIds = task && Array.isArray(task.conditionUnitIds) ? task.conditionUnitIds.filter(Boolean) : [];
    const partMatchIds = [...new Set([...compTags, ...unitIds])];
    const component = compTags.join('、') || String(record.equipment || (e && e.id) || '').trim();
    const method = String((record.sections && record.sections.done && record.sections.done.method) || (task && task.method) || '').trim();
    const prevThickness = ret ? finiteNumber(ret.previousThickness) : null;
    const prevDate = ret && ret.previousDate ? String(ret.previousDate) : '';
    const deltaDays = ret ? finiteNumber(ret.deltaDays) : null;
    const rate = ret ? finiteNumber(ret.currentRate) : null;
    const date = String(record.conditionDate || record.date || (ret && ret.doneDate) || '').trim();

    return {
      id,
      date,
      event: String(record.event || '检验').trim(),
      taskId,
      component,
      partMatchIds,
      cml: cmlName,
      source,
      method,
      thickness,
      prevThickness,
      prevDate,
      deltaDays,
      rate,
      tmin,
      rateThreshold: defaultRateThreshold,
      status: String(record.status || '').trim(),
      approvedBy: String(record.approvedBy || (ret && ret.inspector) || '').trim(),
      approvedAt: String(record.approvedAt || '').trim(),
      desc: String(record.description || '').trim(),
      narrative: String(record.narrative || (ret && ret.conclusion) || record.description || '').trim(),
      foundText
    };
  }).sort((a, b) => {
    const dc = b.date.localeCompare(a.date);
    if (dc) return dc;
    return b.id.localeCompare(a.id);
  });
}

function renderSourceBadge(sourceName) {
  const meta = WP_SOURCE_MAP[sourceName];
  if (!meta) return `<span class="eqd-muted">—</span>`;
  return `<span class="eqd-wp-src eqd-wp-src-${meta.key}"><i class="eqd-wp-src-dot"></i>${esc(sourceName)}</span>`;
}

function renderRateBadge(rate, threshold) {
  if (rate == null) return `<span class="eqd-wp-rate is-base">基准</span>`;
  const high = rate > threshold;
  return `<span class="eqd-wp-rate ${high ? 'is-high' : 'is-warn'}">${rate.toFixed(3)} mm/年</span>`;
}

function renderTaskAction(task, loopId) {
  if (task.status === '待确认') {
    return `<div class="eqd-row-actions"><button type="button" class="eqd-btn eqd-btn-primary eqd-btn-sm" data-action="comp-confirm-task" data-loop="${esc(loopId)}" data-id="${esc(task.id)}">确认任务</button><button type="button" class="eqd-btn eqd-btn-danger eqd-btn-sm" data-action="comp-dismiss-task" data-loop="${esc(loopId)}" data-id="${esc(task.id)}">驳回</button></div>`;
  }
  if (task.status === '在期' || task.status === '超期') {
    return `<button type="button" class="eqd-btn eqd-btn-sm" data-action="comp-close-task" data-loop="${esc(loopId)}" data-id="${esc(task.id)}">${esc(taskActionLabel(task))}</button>`;
  }
  if (task.ech) return `<a class="eqd-note-link" href="#/ech/${encodeURIComponent(task.ech)}">${esc(task.ech)}</a>`;
  if (isDataVerificationTask(task)) return esc(latestReturnSummaryText(task) || '已完成核实');
  return '—';
}

function renderTaskRows(ctx, tasks, countByTask, focusedTaskId) {
  const loopId = (ctx.loop && ctx.loop.id) || ctx.e.loopId || 'C005';
  return tasks.map(task => {
    const latest = latestReturnSummaryText(task);
    const closedDate = task.status === '已闭环' ? (task.doneDate || task.dueDate || '—') : (task.dueDate || '—');
    const tid = String(task.id || '');
    const cnt = countByTask.get(tid) || 0;
    const isDV = isDataVerificationTask(task);
    const isFocused = tid && focusedTaskId === tid;
    const triggerLabel = String(task.triggerType || '').trim();
    const recordCol = isDV
      ? `<div class="eqd-wp-verify-summary"><strong>${esc(latest || '待核实')}</strong><span>不产 eCH</span></div>`
      : `<button type="button" class="eqd-wp-rec-btn${cnt === 0 ? ' is-empty' : ''}" data-action="workpack-jump-task-records" data-task-id="${esc(tid)}">查看测厚记录 (${cnt}) →</button>`;
    return `<tr class="eqd-wp-task-row${isFocused ? ' is-selected' : ''}" data-task-id="${esc(tid)}">
    <td><b>${esc(tid || '—')}</b><div class="eqd-td-sub">${chip(isDV ? '数据核实任务' : '测厚任务', isDV ? 'warn' : 'info')}</div></td>
    <td>${esc(task.dm || '—')}</td>
    <td class="eqd-td-clip">${triggerLabel ? `<div>${chip(`触发：${triggerLabel}`, 'neutral')}</div>` : ''}${esc(task.desc || '—')}</td>
    <td>${esc(taskMethodLabel(task))}</td>
    <td class="eqd-td-nowrap">${esc(closedDate)}${latest && !isDV ? `<div class="eqd-td-sub">最新回传：${esc(latest)}</div>` : ''}</td>
    <td>${chip(taskStatusLabel(task.status), statusTone(task.status))}</td>
    <td>${recordCol}</td>
    <td>${renderTaskAction(task, task.loopId || loopId)}</td>
  </tr>`;
  }).join('');
}

function renderWorkpackDrawer(e, allEchs, filtered, wp) {
  if (!wp.drawerEchId) return '';
  const rec = allEchs.find(r => r.id === wp.drawerEchId);
  if (!rec) {
    wp.drawerEchId = null;
    return '';
  }
  const fIdx = filtered.findIndex(r => r.id === rec.id);
  const navList = fIdx >= 0 ? filtered : allEchs;
  const navIdx = fIdx >= 0 ? fIdx : allEchs.findIndex(r => r.id === rec.id);
  const prevId = navIdx > 0 ? navList[navIdx - 1].id : '';
  const nextId = navIdx < navList.length - 1 ? navList[navIdx + 1].id : '';

  const margin = (rec.thickness != null && rec.tmin != null) ? (rec.thickness - rec.tmin) : null;
  const rateHigh = rec.rate != null && rec.rate > rec.rateThreshold;
  const compareText = rec.prevThickness != null
    ? `${rec.prevThickness.toFixed(2)} mm（${rec.prevDate || '—'}${rec.deltaDays === 0 ? ' · 同日复测' : (rec.deltaDays != null ? ` · 间隔 ${rec.deltaDays} 天` : '')}）`
    : '基准读数（无同来源历史）';

  const highlightsHtml = (rec.thickness != null || rec.rate != null)
    ? `<div class="eqd-wp-drawer-kpis">
        <div class="eqd-wp-drawer-kpi">
          <div class="eqd-wp-drawer-k">实测壁厚</div>
          <div class="eqd-wp-drawer-v${margin != null && margin < 1.0 ? ' is-warn' : ''}">${rec.thickness != null ? `${rec.thickness.toFixed(2)} mm` : '—'}</div>
          <div class="eqd-wp-drawer-sub">${margin != null ? `距最小所需壁厚 ${rec.tmin.toFixed(2)} mm 余量 ${margin >= 0 ? '+' : ''}${margin.toFixed(2)} mm` : (rec.foundText || '台账未提供最小壁厚参考')}</div>
        </div>
        <div class="eqd-wp-drawer-kpi">
          <div class="eqd-wp-drawer-k">同来源腐蚀速率</div>
          <div class="eqd-wp-drawer-v${rateHigh ? ' is-high' : ''}">${rec.rate != null ? `${rec.rate.toFixed(3)} mm/年` : '—'}</div>
          <div class="eqd-wp-drawer-sub">${rec.rate != null ? (rateHigh ? `高于阈值 ${rec.rateThreshold.toFixed(3)} mm/年` : `未超阈值 ${rec.rateThreshold.toFixed(3)} mm/年`) : '无有效间隔对比数据'}</div>
        </div>
      </div>`
    : '';

  return `<div class="eqd-wp-drawer-mask" data-action="workpack-close-drawer"></div>
    <aside class="eqd-wp-drawer" role="dialog" aria-modal="true" aria-labelledby="eqd-wp-drawer-title">
      <div class="eqd-wp-drawer-head">
        <span class="eqd-wp-drawer-title" id="eqd-wp-drawer-title">${esc(rec.id)}</span>
        ${rec.status ? chip(rec.status, statusTone(rec.status)) : ''}
        <span class="eqd-wp-spacer"></span>
        <button type="button" class="eqd-wp-drawer-close" data-action="workpack-close-drawer" aria-label="关闭详情">×</button>
      </div>
      <div class="eqd-wp-drawer-body">
        ${highlightsHtml}
        <div class="eqd-wp-drawer-sec">
          <div class="eqd-wp-drawer-sec-head">检验基础信息</div>
          <div class="eqd-wp-kv">
            <div class="eqd-wp-kv-item"><div class="eqd-wp-kv-k">关联设备</div><div class="eqd-wp-kv-v">${esc(e.id || '—')}${e.short ? ` · ${esc(e.short)}` : ''}</div></div>
            <div class="eqd-wp-kv-item"><div class="eqd-wp-kv-k">关联部件 / 测点</div><div class="eqd-wp-kv-v">${esc(rec.component || '—')}${rec.cml ? ` · ${esc(rec.cml)}` : ''}</div></div>
            <div class="eqd-wp-kv-item"><div class="eqd-wp-kv-k">关联任务</div><div class="eqd-wp-kv-v">${rec.taskId ? `<button type="button" class="eqd-wp-task-chip" data-action="workpack-select-task" data-task-id="${esc(rec.taskId)}" data-close-drawer="1">${esc(rec.taskId)}</button>` : '—'}</div></div>
            <div class="eqd-wp-kv-item"><div class="eqd-wp-kv-k">检验日期</div><div class="eqd-wp-kv-v" style="font-family:var(--eqd-mono)">${esc(rec.date || '—')}</div></div>
            <div class="eqd-wp-kv-item"><div class="eqd-wp-kv-k">测厚来源</div><div class="eqd-wp-kv-v">${renderSourceBadge(rec.source)}</div></div>
            <div class="eqd-wp-kv-item"><div class="eqd-wp-kv-k">无损检测方法</div><div class="eqd-wp-kv-v">${esc(rec.method || '—')}</div></div>
            <div class="eqd-wp-kv-item is-full"><div class="eqd-wp-kv-k">同来源上次测厚对比</div><div class="eqd-wp-kv-v" style="font-family:var(--eqd-mono)">${esc(compareText)}</div></div>
          </div>
        </div>
        <div class="eqd-wp-drawer-sec">
          <div class="eqd-wp-drawer-sec-head">检验说明与现场发现</div>
          <div class="eqd-wp-drawer-text">
            <p><strong>回传摘要：</strong>${esc(rec.narrative || '—')}</p>
            ${rec.desc && rec.desc !== rec.narrative ? `<p style="color:var(--eqd-muted)">${esc(rec.desc)}</p>` : ''}
          </div>
        </div>
        <div class="eqd-wp-drawer-sec">
          <div class="eqd-wp-drawer-sec-head">审批记录</div>
          <div class="eqd-wp-kv">
            <div class="eqd-wp-kv-item"><div class="eqd-wp-kv-k">审批状态</div><div class="eqd-wp-kv-v">${rec.status ? chip(rec.status, statusTone(rec.status)) : '—'}</div></div>
            <div class="eqd-wp-kv-item"><div class="eqd-wp-kv-k">事件类型</div><div class="eqd-wp-kv-v">${esc(rec.event || '—')}</div></div>
            <div class="eqd-wp-kv-item"><div class="eqd-wp-kv-k">批准人</div><div class="eqd-wp-kv-v">${esc(rec.approvedBy || '—')}</div></div>
            <div class="eqd-wp-kv-item"><div class="eqd-wp-kv-k">批准时间</div><div class="eqd-wp-kv-v" style="font-family:var(--eqd-mono)">${esc(rec.approvedAt || '—')}</div></div>
          </div>
        </div>
      </div>
      <div class="eqd-wp-drawer-foot">
        <button type="button" class="eqd-btn eqd-btn-sm"${prevId ? ` data-action="workpack-drawer-nav" data-ech-id="${esc(prevId)}"` : ' disabled'}>← 上一条</button>
        <button type="button" class="eqd-btn eqd-btn-sm"${nextId ? ` data-action="workpack-drawer-nav" data-ech-id="${esc(nextId)}"` : ' disabled'}>下一条 →</button>
        <span class="eqd-wp-drawer-pos">${navIdx + 1} / ${navList.length}</span>
        <span class="eqd-wp-spacer"></span>
        ${rec.taskId ? `<button type="button" class="eqd-btn eqd-btn-soft eqd-btn-sm" data-action="workpack-select-task" data-task-id="${esc(rec.taskId)}" data-close-drawer="1">按此任务筛选</button>` : ''}
        ${rec.taskId ? `<button type="button" class="eqd-btn eqd-btn-primary eqd-btn-sm" data-action="workpack-jump-task" data-task-id="${esc(rec.taskId)}">查看所属任务 →</button>` : ''}
        <a class="eqd-note-link" href="#/ech/${encodeURIComponent(rec.id)}">完整原始档案 →</a>
      </div>
    </aside>`;
}

function renderThicknessRecordsCard(ctx, { allEchs, targets, model, wp }) {
  const { e, tasks } = ctx;
  const loopId = (ctx.loop && ctx.loop.id) || e.loopId || 'C005';
  const activePart = targets.hasParts ? model.target : null;
  const partCmlSet = new Set(Array.isArray(model.cmlNames) ? model.cmlNames : []);
  const partPool = activePart ? allEchs.filter(r => recordBelongsToPart(r, activePart, partCmlSet)) : allEchs;
  const scopedPool = (targets.hasParts && wp.recordScope === 'part') ? partPool : allEchs;

  const thicknessTasks = tasks.filter(t => !isDataVerificationTask(t));
  const countByTaskScoped = new Map();
  thicknessTasks.forEach(t => countByTaskScoped.set(String(t.id || ''), 0));
  scopedPool.forEach(r => {
    if (r.taskId && countByTaskScoped.has(r.taskId)) {
      countByTaskScoped.set(r.taskId, (countByTaskScoped.get(r.taskId) || 0) + 1);
    }
  });

  const scopedThicknessTasks = (targets.hasParts && wp.recordScope === 'part' && activePart)
    ? thicknessTasks.filter(t => (countByTaskScoped.get(String(t.id || '')) || 0) > 0 || taskMatchesPart(t, activePart.id))
    : thicknessTasks;

  if (wp.selectedTaskId !== 'ALL' && !scopedThicknessTasks.some(t => String(t.id || '') === wp.selectedTaskId)) {
    wp.selectedTaskId = 'ALL';
  }

  const activeTask = wp.selectedTaskId !== 'ALL'
    ? scopedThicknessTasks.find(t => String(t.id || '') === wp.selectedTaskId) || null
    : null;
  const activeSource = wp.selectedSource !== 'ALL'
    ? WP_SOURCES.find(s => s.name === wp.selectedSource) || null
    : null;
  const activeDate = wp.selectedDate && wp.selectedDate !== 'ALL' ? wp.selectedDate : '';

  const taskScoped = activeTask
    ? scopedPool.filter(r => r.taskId === String(activeTask.id || ''))
    : scopedPool;

  const sourceCounts = {};
  const totalSourceCounts = {};
  WP_SOURCES.forEach(s => { sourceCounts[s.name] = 0; totalSourceCounts[s.name] = 0; });
  taskScoped.forEach(r => { if (r.source && r.source in sourceCounts) sourceCounts[r.source] += 1; });
  scopedPool.forEach(r => { if (r.source && r.source in totalSourceCounts) totalSourceCounts[r.source] += 1; });

  const q = String(wp.query || '').trim().toLowerCase();
  const filtered = taskScoped.filter(r => {
    if (wp.selectedSource !== 'ALL' && r.source !== wp.selectedSource) return false;
    if (activeDate && r.date !== activeDate) return false;
    if (q) {
      const hay = `${r.id} ${r.date} ${r.source} ${r.taskId} ${r.component} ${r.desc} ${r.narrative} ${r.thickness != null ? r.thickness.toFixed(2) : ''} ${r.approvedBy}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const hasFilter = Boolean(activeTask || activeSource || activeDate || q);
  const scopeToggleHtml = targets.hasParts
    ? `<div class="eqd-wp-scope-toggle" role="group" aria-label="记录范围粒度">
        <button type="button" class="eqd-wp-scope-btn${wp.recordScope === 'part' ? ' is-active' : ''}" data-action="workpack-record-scope" data-scope="part">仅当前部件 (${partPool.length})</button>
        <button type="button" class="eqd-wp-scope-btn${wp.recordScope === 'all' ? ' is-active' : ''}" data-action="workpack-record-scope" data-scope="all">全部部件 (${allEchs.length})</button>
      </div>`
    : '';

  let echsBody = '';
  if (!allEchs.length) {
    echsBody = `<div class="eqd-empty" style="padding:22px 18px 25px"><span class="eqd-empty-icon">${icon('file')}</span><strong>暂无测厚记录</strong><span>测厚任务回传后生成 eCH 记录并按来源归档。</span></div>`;
  } else {
    const tq = String(wp.treeQuery || '').trim().toLowerCase();
    let treeBodyHtml = '';
    if (wp.treeTab === 'source') {
      const visibleSources = WP_SOURCES.filter(s => !tq || s.name.toLowerCase().includes(tq));
      treeBodyHtml = `<button type="button" class="eqd-wp-tnode${wp.selectedSource === 'ALL' ? ' is-on' : ''}" data-action="workpack-tree-source" data-source="ALL">
          <span class="eqd-wp-tcaret">▤</span>
          <span class="eqd-wp-tmain"><span class="eqd-wp-tlabel">全部测厚来源</span></span>
          <span class="eqd-wp-tcnt">${scopedPool.length}</span>
        </button>
        ${visibleSources.length
          ? visibleSources.map(s => `<button type="button" class="eqd-wp-tnode is-child${wp.selectedSource === s.name ? ' is-on' : ''}" data-action="workpack-tree-source" data-source="${esc(s.name)}">
              <span class="eqd-wp-tdot" style="background:${s.color}"></span>
              <span class="eqd-wp-tmain"><span class="eqd-wp-tlabel">${esc(s.name)}</span></span>
              <span class="eqd-wp-tcnt">${totalSourceCounts[s.name] || 0}</span>
            </button>`).join('')
          : '<div class="eqd-wp-tempty">无匹配来源</div>'}`;
    } else {
      const visibleTasks = scopedThicknessTasks.filter(t => {
        if (!tq) return true;
        return `${t.id || ''} 测厚任务 ${t.dm || ''} ${t.status || ''}`.toLowerCase().includes(tq);
      });
      treeBodyHtml = `<button type="button" class="eqd-wp-tnode${wp.selectedTaskId === 'ALL' ? ' is-on' : ''}" data-action="workpack-tree-task" data-task-id="ALL">
          <span class="eqd-wp-tcaret">▤</span>
          <span class="eqd-wp-tmain"><span class="eqd-wp-tlabel">全部测厚记录</span></span>
          <span class="eqd-wp-tcnt">${scopedPool.length}</span>
        </button>
        ${visibleTasks.length
          ? visibleTasks.map(t => {
              const tid = String(t.id || '');
              const meta = `测厚任务 · ${t.status || '—'}`;
              return `<button type="button" class="eqd-wp-tnode is-child${wp.selectedTaskId === tid ? ' is-on' : ''}" data-action="workpack-tree-task" data-task-id="${esc(tid)}">
                <span class="eqd-wp-tcaret">▸</span>
                <span class="eqd-wp-tmain">
                  <span class="eqd-wp-tlabel" style="font-family:var(--eqd-mono)">${esc(tid)}</span>
                  <span class="eqd-wp-tmeta">${esc(meta)}</span>
                </span>
                <span class="eqd-wp-tcnt">${countByTaskScoped.get(tid) || 0}</span>
              </button>`;
            }).join('')
          : '<div class="eqd-wp-tempty">当前范围暂无测厚任务</div>'}`;
    }

    const secondaryFilterHtml = wp.treeTab === 'source'
      ? `<select id="eqd-wp-task-select" class="eqd-wp-select" aria-label="按测厚任务筛选">
          <option value="ALL"${wp.selectedTaskId === 'ALL' ? ' selected' : ''}>全部测厚任务 (${scopedPool.length})</option>
          ${scopedThicknessTasks.map(t => {
            const tid = String(t.id || '');
            return `<option value="${esc(tid)}"${wp.selectedTaskId === tid ? ' selected' : ''}>${esc(tid)} · ${esc(t.dm || '测厚任务')} (${countByTaskScoped.get(tid) || 0})</option>`;
          }).join('')}
        </select>`
      : `<div class="eqd-wp-pills" role="group" aria-label="按测厚来源筛选">
          <button type="button" class="eqd-wp-pill${wp.selectedSource === 'ALL' ? ' is-active' : ''}" data-action="workpack-select-source" data-source="ALL">全部来源 <span class="eqd-wp-pill-cnt">(${taskScoped.length})</span></button>
          ${WP_SOURCES.map(s => `<button type="button" class="eqd-wp-pill${wp.selectedSource === s.name ? ' is-active' : ''}" data-action="workpack-select-source" data-source="${esc(s.name)}"><i class="eqd-wp-src-dot" style="background:${s.color}"></i>${esc(s.name)} <span class="eqd-wp-pill-cnt">(${sourceCounts[s.name] || 0})</span></button>`).join('')}
        </div>`;

    const taskStripHtml = activeTask
      ? `<div class="eqd-wp-task-strip" aria-label="当前选中测厚任务信息">
          <span class="eqd-wp-task-strip-id">${esc(activeTask.id)}</span>
          ${chip('测厚任务', 'info')}
          ${chip(taskStatusLabel(activeTask.status), statusTone(activeTask.status))}
          <span class="eqd-wp-task-strip-meta">${esc(activeTask.dm || '—')} · 到期 <span style="font-family:var(--eqd-mono)">${esc(activeTask.dueDate || '—')}</span></span>
          <span class="eqd-wp-spacer"></span>
          ${renderTaskAction(activeTask, activeTask.loopId || loopId)}
          <button type="button" class="eqd-btn eqd-btn-soft eqd-btn-sm" data-action="workpack-jump-task" data-task-id="${esc(activeTask.id)}">在检验任务中查看 →</button>
        </div>`
      : '';

    const recRowsHtml = filtered.map(r => {
      const valueCell = r.thickness != null
        ? `<span style="font-family:var(--eqd-mono);font-weight:700">${r.thickness.toFixed(2)} mm</span>${r.source ? renderRateBadge(r.rate, r.rateThreshold) : ''}`
        : esc(r.foundText || '—');
      return `<tr class="eqd-wp-rec-row${wp.drawerEchId === r.id ? ' is-focused' : ''}" data-ech-id="${esc(r.id)}">
        <td><button type="button" class="eqd-wp-id-btn" data-action="workpack-open-ech" data-ech-id="${esc(r.id)}">${esc(r.id)}</button></td>
        <td class="eqd-td-nowrap" style="font-family:var(--eqd-mono)">${esc(r.date || '—')}</td>
        <td>${renderSourceBadge(r.source)}</td>
        <td class="eqd-td-nowrap">${valueCell}</td>
        <td>${r.taskId ? `<button type="button" class="eqd-wp-task-chip" data-action="workpack-select-task" data-task-id="${esc(r.taskId)}">${esc(r.taskId)}</button>` : '—'}</td>
        <td class="eqd-wp-clip" title="${esc(r.narrative)}">${esc(r.narrative || '—')}</td>
        <td class="eqd-td-nowrap">${r.status ? chip(r.status, statusTone(r.status)) : '—'}${r.approvedBy ? `<div class="eqd-td-sub">${esc(r.approvedBy)}</div>` : ''}</td>
        <td><button type="button" class="eqd-btn eqd-btn-soft eqd-btn-sm" data-action="workpack-open-ech" data-ech-id="${esc(r.id)}">查看详情</button></td>
      </tr>`;
    }).join('');

    let tableOrEmptyHtml = '';
    if (filtered.length) {
      tableOrEmptyHtml = `<div class="eqd-wp-table-scroll"><table class="eqd-table">
          <thead><tr><th>记录编号</th><th>检验日期</th><th>测厚来源</th><th>实测壁厚 / 速率</th><th>关联任务</th><th>检验说明</th><th>状态 / 审批</th><th>操作</th></tr></thead>
          <tbody>${recRowsHtml}</tbody>
        </table></div>`;
    } else if (targets.hasParts && wp.recordScope === 'part' && scopedPool.length === 0) {
      tableOrEmptyHtml = `<div class="eqd-wp-empty">
          <strong>当前部件（${esc(activePart ? activePart.label : '—')}）暂无 eCH 测厚记录</strong>
          <span>默认与上方趋势图保持部件粒度一致；如需查看设备其余部件的记录，可切换为全部部件。</span>
          <button type="button" class="eqd-btn eqd-btn-soft eqd-btn-sm" data-action="workpack-record-scope" data-scope="all">切换查看全部部件记录 (${allEchs.length})</button>
        </div>`;
    } else {
      tableOrEmptyHtml = `<div class="eqd-wp-empty">
          <strong>没有符合当前筛选条件的测厚记录</strong>
          <span>可尝试切换左侧节点、测厚来源、日期或清空搜索关键词。</span>
          <button type="button" class="eqd-btn eqd-btn-soft eqd-btn-sm" data-action="workpack-reset-filters">重置筛选</button>
        </div>`;
    }

    echsBody = `<div class="eqd-wp-split">
      <aside class="eqd-wp-tree" aria-label="测厚记录分类目录">
        <div class="eqd-wp-tree-head">
          <span>记录目录</span>
          <input id="eqd-wp-tree-search" type="search" placeholder="筛选测厚任务或来源…" value="${esc(wp.treeQuery || '')}" />
        </div>
        <div class="eqd-wp-tree-tabs" role="tablist">
          <button type="button" class="${wp.treeTab !== 'source' ? 'is-on' : ''}" data-action="workpack-tree-tab" data-tab="task" role="tab" aria-selected="${wp.treeTab !== 'source'}">按测厚任务 (${scopedThicknessTasks.length})</button>
          <button type="button" class="${wp.treeTab === 'source' ? 'is-on' : ''}" data-action="workpack-tree-tab" data-tab="source" role="tab" aria-selected="${wp.treeTab === 'source'}">按测厚来源 (${WP_SOURCES.length})</button>
        </div>
        <div class="eqd-wp-tree-body">${treeBodyHtml}</div>
      </aside>
      <div class="eqd-wp-main">
        ${taskStripHtml}
        <div class="eqd-wp-toolbar">
          ${secondaryFilterHtml}
          <span class="eqd-wp-spacer"></span>
          <input id="eqd-wp-search" class="eqd-wp-search" type="search" placeholder="搜索记录编号 / 日期 / 说明…" value="${esc(wp.query || '')}" />
        </div>
        ${tableOrEmptyHtml}
      </div>
    </div>`;
  }

  return {
    filtered,
    html: `<div id="eqd-wp-records-card" class="eqd-card eqd-card-spaced${activeTask || activeSource || activeDate ? ' is-linked' : ''}">
      <div class="eqd-wp-card-head">
        <h3><span class="eqd-wp-bar"></span>测厚记录（eCH）</h3>
        <span class="eqd-wp-count-chip${hasFilter ? ' is-blue' : ''}">${allEchs.length ? `${filtered.length} / ${scopedPool.length} 条` : '0 条'}</span>
        ${activeTask ? `<span class="eqd-wp-filter-chip">当前测厚任务：${esc(activeTask.id)}<button type="button" data-action="workpack-select-task" data-task-id="ALL" title="清除任务筛选">×</button></span>` : ''}
        ${activeSource ? `<span class="eqd-wp-filter-chip">来源：${esc(activeSource.name)}<button type="button" data-action="workpack-select-source" data-source="ALL" title="清除来源筛选">×</button></span>` : ''}
        ${activeDate ? `<span class="eqd-wp-filter-chip">日期：${esc(activeDate)}<button type="button" data-action="workpack-clear-date" title="清除日期筛选">×</button></span>` : ''}
        <div class="eqd-wp-card-right">
          ${hasFilter ? `<button type="button" class="eqd-btn eqd-btn-sm" data-action="workpack-reset-filters">清除全部筛选</button>` : ''}
          ${scopeToggleHtml}
        </div>
      </div>
      ${echsBody}
    </div>`
  };
}

function renderTasksSubview(ctx, allEchs, wp) {
  const { e, tasks } = ctx;
  const countByTask = new Map();
  tasks.forEach(t => countByTask.set(String(t.id || ''), 0));
  allEchs.forEach(r => {
    if (r.taskId) countByTask.set(r.taskId, (countByTask.get(r.taskId) || 0) + 1);
  });

  const thicknessCount = tasks.filter(t => !isDataVerificationTask(t)).length;
  const verifyCount = tasks.filter(isDataVerificationTask).length;
  const typeFilter = wp.taskTypeFilter === '测厚任务' || wp.taskTypeFilter === '数据核实任务' ? wp.taskTypeFilter : 'ALL';
  const visibleTasks = tasks.filter(t => {
    if (typeFilter === '测厚任务') return !isDataVerificationTask(t);
    if (typeFilter === '数据核实任务') return isDataVerificationTask(t);
    return true;
  });

  const tasksBody = visibleTasks.length
    ? `<div class="eqd-wp-table-scroll"><table class="eqd-table">
        <thead><tr><th>任务编号 / 类型</th><th>所属损伤机理</th><th>触发来源与任务说明</th><th>方式 / 目标</th><th>到期 / 完成日期</th><th>状态</th><th>关联记录 / 核实结论</th><th>操作 / 记录</th></tr></thead>
        <tbody>${renderTaskRows(ctx, visibleTasks, countByTask, wp.focusedTaskId)}</tbody>
      </table></div>`
    : `<div class="eqd-empty"><span class="eqd-empty-icon">${icon('clipboard')}</span><strong>${tasks.length ? '当前类型暂无检验任务' : '暂无关联检验任务'}</strong><span>${tasks.length ? '可切换为「全部任务」查看其余任务。' : '在腐蚀回路或部件机理中创建的检验任务会在这里汇总。'}</span>${tasks.length ? '<button type="button" class="eqd-btn eqd-btn-soft eqd-btn-sm" data-action="workpack-task-type" data-task-type="ALL">查看全部任务</button>' : '<a class="eqd-btn eqd-btn-soft eqd-btn-sm" href="#/schedules">前往检验计划</a>'}</div>`;

  return `<section class="eqd-content">
    ${renderContentHead('clipboard', '检验任务', `关联设备 ${e.id} · ${tasks.length} 条检验任务（测厚任务 ${thicknessCount} · 数据核实任务 ${verifyCount}）`, '<a class="eqd-btn eqd-btn-soft" href="#/schedules">查看检验计划 →</a>')}
    <div class="eqd-card">
      <div class="eqd-wp-card-head">
        <h3><span class="eqd-wp-bar"></span>设备关联检验任务</h3>
        <span class="eqd-wp-count-chip">${visibleTasks.length} / ${tasks.length} 条</span>
        <div class="eqd-wp-card-right">
          <div class="eqd-wp-pills" role="group" aria-label="按任务大类筛选">
            <button type="button" class="eqd-wp-pill${typeFilter === 'ALL' ? ' is-active' : ''}" data-action="workpack-task-type" data-task-type="ALL">全部任务 <span class="eqd-wp-pill-cnt">(${tasks.length})</span></button>
            <button type="button" class="eqd-wp-pill${typeFilter === '测厚任务' ? ' is-active' : ''}" data-action="workpack-task-type" data-task-type="测厚任务">测厚任务 <span class="eqd-wp-pill-cnt">(${thicknessCount})</span></button>
            <button type="button" class="eqd-wp-pill${typeFilter === '数据核实任务' ? ' is-active' : ''}" data-action="workpack-task-type" data-task-type="数据核实任务">数据核实任务 <span class="eqd-wp-pill-cnt">(${verifyCount})</span></button>
          </div>
        </div>
      </div>
      ${tasksBody}
    </div>
  </section>`;
}

function renderUnifiedThicknessTab(ctx) {
  const { e, tasks, allEchs, wp } = ctx;
  const resolved = resolveThicknessContext(ctx);
  const openCount = tasks.filter(t => ['待确认', '在期', '超期'].includes(t.status)).length;
  const trendBadge = `${resolved.targets.hasParts ? `${resolved.targets.parts.length} 部件 · ` : ''}${allEchs.length} 记录`;
  const taskBadge = `${tasks.length} 任务${openCount ? ` · ${openCount} 待办` : ''}`;

  const switcherHtml = `<div class="eqd-subview-bar">
    <div class="eqd-seg-switch" role="tablist" aria-label="测厚与检验视图切换">
      <button type="button" class="eqd-seg-btn${wp.subview === 'trend' ? ' is-active' : ''}" data-action="workpack-subview" data-subview="trend" role="tab" aria-selected="${wp.subview === 'trend'}">
        测厚趋势与记录<span class="eqd-seg-badge">${esc(trendBadge)}</span>
      </button>
      <button type="button" class="eqd-seg-btn${wp.subview === 'tasks' ? ' is-active' : ''}" data-action="workpack-subview" data-subview="tasks" role="tab" aria-selected="${wp.subview === 'tasks'}">
        检验任务<span class="eqd-seg-badge">${esc(taskBadge)}</span>
      </button>
    </div>
    <span class="eqd-wp-spacer"></span>
    <div class="eqd-subview-actions">
      ${wp.subview === 'trend'
        ? `<button type="button" class="eqd-btn eqd-btn-soft" data-action="workpack-subview" data-subview="tasks">查看检验任务 (${tasks.length}) →</button>`
        : `<button type="button" class="eqd-btn" data-action="workpack-subview" data-subview="trend">← 返回测厚趋势与记录</button><a class="eqd-btn eqd-btn-soft" href="#/schedules">查看检验计划 →</a>`}
    </div>
  </div>`;

  if (wp.subview === 'tasks') {
    wp.drawerEchId = null;
    return `<div class="eqd-unified-wrap">${switcherHtml}${renderTasksSubview(ctx, allEchs, wp)}</div>`;
  }

  const recordsCard = renderThicknessRecordsCard(ctx, { allEchs, targets: resolved.targets, model: resolved.model, wp });
  const trendHtml = renderThicknessTrendsTab({
    ...ctx,
    resolved,
    recordsHtml: recordsCard.html,
    interactiveCards: true,
    selectedSource: wp.selectedSource,
    selectedDate: wp.selectedDate
  });
  return `<div class="eqd-unified-wrap">${switcherHtml}${trendHtml}${renderWorkpackDrawer(e, allEchs, recordsCard.filtered, wp)}</div>`;
}

/* ---------- 5. 全寿命档案（原基础档案字段归位） ---------- */
function renderLifecycleTab(ctx) {
  const { e, members, model, key } = ctx;
  const sourceLabel = e.isPipe ? '管道数据' : '设备数据';
  const reg = v => {
    const text = String(v == null ? '' : v).trim();
    return text ? esc(text) : '—';
  };
  return `<section class="eqd-content">
    <div class="eqd-spec-lead">
      <span class="eqd-spec-lead-icon">${icon('file')}</span>
      <div><h2>设备技术特性与法定身份档案</h2><p>汇集设计操作工况、使用登记、材质与绝热信息 · 当前全部来自 Excel 台账导入</p></div>
      <span class="eqd-lead-source">${evidence(`来源：《${sourceLabel}》· 台账口径`)}</span>
    </div>
    <div class="eqd-spec-section">
      <h3>法定身份与制造信息</h3>
      <div class="eqd-defgrid">
        <div class="eqd-def"><div class="eqd-def-label">位号 / 编码</div><div class="eqd-def-value"><span class="eqd-def-mono">${esc(e.id || '—')}${e.sap ? ` · ${esc(e.sap)}` : ''}</span></div></div>
        <div class="eqd-def"><div class="eqd-def-label">使用登记证编号</div><div class="eqd-def-value"><span class="eqd-def-mono">${reg(e.partNo)}</span></div></div>
        <div class="eqd-def"><div class="eqd-def-label">出厂 / 识别编号</div><div class="eqd-def-value"><span class="eqd-def-mono">${reg(e.serial)}</span></div></div>
        <div class="eqd-def"><div class="eqd-def-label">设备类别与级别</div><div class="eqd-def-value">${reg(e.group)} <span class="eqd-def-sep">·</span> ${reg(e.critical || e.sapType)}</div></div>
        <div class="eqd-def eqd-span-2"><div class="eqd-def-label">设计 / 制造单位</div><div class="eqd-def-value">${reg(e.supplier)} <span class="eqd-def-sep">/</span> ${reg(e.manufacturer)}</div></div>
        <div class="eqd-def"><div class="eqd-def-label">最近定检日期</div><div class="eqd-def-value"><span class="eqd-def-mono">${reg(e.lastInspection || e.lastModified)}</span></div></div>
        <div class="eqd-def"><div class="eqd-def-label">下次检验日期</div><div class="eqd-def-value">${e.nextInspection ? `<span class="eqd-def-mono">${esc(e.nextInspection)}</span>` : '<span style="color:var(--eqd-muted)">—</span> ' + evidence('待接入')}</div></div>
        <div class="eqd-def eqd-span-2"><div class="eqd-def-label">检验机构</div><div class="eqd-def-value eqd-def-regular">${reg(e.jurisdiction)}</div></div>
        <div class="eqd-def"><div class="eqd-def-label">当前定检状态</div><div class="eqd-def-value">${reg(e.status)}</div></div>
        <div class="eqd-def"><div class="eqd-def-label">设备类别</div><div class="eqd-def-value eqd-def-regular">${reg(e.group)} · ${reg(e.sapType)}</div></div>
      </div>
    </div>
    <div class="eqd-spec-section">
      <h3>设计与操作工况</h3>
      <div class="eqd-defgrid">
        <div class="eqd-def"><div class="eqd-def-label">设计压力</div><div class="eqd-def-value">${unitValue(e.designP, 'MPa')}</div></div>
        <div class="eqd-def"><div class="eqd-def-label">工作压力</div><div class="eqd-def-value">${unitValue(e.workP, 'MPa')}</div></div>
        <div class="eqd-def"><div class="eqd-def-label">设计温度</div><div class="eqd-def-value">${unitValue(e.designT, '℃')}</div></div>
        <div class="eqd-def"><div class="eqd-def-label">工作温度</div><div class="eqd-def-value">${temperatureValue(e.workT)}</div></div>
        <div class="eqd-def eqd-span-2"><div class="eqd-def-label">工作介质</div><div class="eqd-def-value eqd-def-regular">${reg(e.medium)}</div></div>
        <div class="eqd-def eqd-span-2"><div class="eqd-def-label">所属层级</div><div class="eqd-def-value eqd-def-regular">${reg(e.hierarchy)}</div></div>
        <div class="eqd-def eqd-span-4"><div class="eqd-def-label">管 / 壳程说明</div><div class="eqd-def-value eqd-def-regular">${reg(sideNoteValue(e.sideNote))}</div></div>
      </div>
    </div>
    <div class="eqd-spec-section">
      <h3>材质、腐蚀余量与绝热层</h3>
      <div class="eqd-defgrid">
        <div class="eqd-def eqd-span-2"><div class="eqd-def-label">主体材质</div><div class="eqd-def-value">${reg(e.material)}</div></div>
        <div class="eqd-def"><div class="eqd-def-label">腐蚀余量</div><div class="eqd-def-value">${unitValue(e.ca, 'mm')}</div></div>
        <div class="eqd-def"><div class="eqd-def-label">绝热层配置</div><div class="eqd-def-value">${reg(e.insulation)}</div></div>
        <div class="eqd-def"><div class="eqd-def-label">受压部件 / 专属 CML</div><div class="eqd-def-value">${members.length} 个部件 <span class="eqd-def-sep">·</span> ${model.cmls.length} 个专属测点 <button type="button" class="eqd-note-link" data-action="tab" data-key="${esc(key)}" data-tab="archive" style="margin-left:6px">查看档案 →</button></div></div>
        <div class="eqd-def"><div class="eqd-def-label">台账型号说明</div><div class="eqd-def-value eqd-def-regular">${reg(e.sapType)} · ${reg(e.short)}</div></div>
        <div class="eqd-def eqd-span-2"><div class="eqd-def-label">设备描述</div><div class="eqd-def-value eqd-def-regular">${reg(e.description)}</div></div>
      </div>
    </div>
  </section>`;
}

function renderEquipmentDetail(equipment) {
  const e = equipment || {};
  const key = 'eq:' + (e.id || '');
  const rawTab = state.tab[key];
  const wp = syncWorkpackEquipment(e.id || null);
  if (rawTab === 'workpack') {
    state.tab[key] = 'thickness';
    wp.subview = 'tasks';
    wp.drawerEchId = null;
  }
  const activeTab = normalizeDetailTab(state.tab[key]);
  syncArchiveEquipment(e.id || null);
  if (activeTab !== 'archive' && ui.archiveView && ui.archiveView.modal) clearArchiveModal();
  if (activeTab !== 'thickness' && wp.drawerEchId) wp.drawerEchId = null;
  const members = getMemberList(e.id);
  const tasks = list(tasksForAsset(e.id)).filter(task => task && task.status !== '已驳回');
  const allEchs = enrichEquipmentEchs(e, tasks, relatedEchs(e, tasks, members), list(DB.cmls));
  const catalog = list(DB.mechanisms);
  const aliases = (DB.mechanismMeta && DB.mechanismMeta.aliases) || {};
  const model = buildDetailModel({ equipment: e, members, cmls: list(DB.cmls), tasks, catalog, aliases });
  const archiveModel = activeTab === 'archive'
    ? buildArchiveModel({ equipment: e, members, cmls: list(DB.cmls), catalog, aliases })
    : null;
  const ctx = { e, key, members, tasks, allEchs, wp, model: archiveModel || model, catalog, aliases, activeTab, loop: getLoopForEquipment(e), loopIds: equipmentLoopIds(e) };

  let body;
  switch (activeTab) {
    case 'risk': body = renderRiskTab(ctx); break;
    case 'archive': body = renderMechanismArchive(ctx); break;
    case 'thickness': body = renderUnifiedThicknessTab(ctx); break;
    case 'iow': body = renderIowTab(ctx); break;
    case 'lifecycle': body = renderLifecycleTab(ctx); break;
    default: body = renderRiskTab(ctx);
  }

  return `<div class="eqd-root" data-equipment-detail="${esc(e.id || '')}"><div class="eqd-canvas">
    ${renderTopline(e)}
    <article class="eqd-panel">
      ${renderHead(e, members, tasks, model)}
      ${renderMetrics(e, model, key, ctx.loop)}
      ${renderTabs(activeTab, key, tasks.length, allEchs.length)}
      ${body}
    </article>
  </div></div>`;
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('click', ev => {
    const el = ev.target && typeof ev.target.closest === 'function' ? ev.target.closest('[data-action]') : null;
    if (el) {
      const a = el.dataset.action;
      if (a === 'workpack-subview') {
        const wp = workpackState();
        wp.subview = el.dataset.subview === 'tasks' ? 'tasks' : 'trend';
        wp.drawerEchId = null;
        render();
        return;
      }
      if (a === 'workpack-record-scope') {
        const wp = workpackState();
        wp.recordScope = el.dataset.scope === 'all' ? 'all' : 'part';
        if (wp.recordScope === 'all') wp.selectedDate = 'ALL';
        render();
        return;
      }
      if (a === 'workpack-card-source') {
        const wp = workpackState();
        const src = el.dataset.source || 'ALL';
        const alreadyActive = wp.selectedSource === src && wp.selectedDate === 'ALL';
        wp.treeTab = 'source';
        wp.selectedDate = 'ALL';
        wp.selectedSource = alreadyActive ? 'ALL' : src;
        render();
        return;
      }
      if (a === 'workpack-clear-date') {
        workpackState().selectedDate = 'ALL';
        render();
        return;
      }
      if (a === 'workpack-task-type') {
        workpackState().taskTypeFilter = el.dataset.taskType || 'ALL';
        render();
        return;
      }
      if (a === 'workpack-jump-task') {
        const wp = workpackState();
        wp.drawerEchId = null;
        wp.subview = 'tasks';
        wp.taskTypeFilter = 'ALL';
        wp.focusedTaskId = el.dataset.taskId || null;
        render();
        return;
      }
      if (a === 'workpack-jump-task-records') {
        const wp = workpackState();
        const tid = el.dataset.taskId || 'ALL';
        const eq = (DB.equipment || []).find(item => item && item.id === wp.equipmentId) || null;
        const eqTasks = eq ? list(tasksForAsset(eq.id)).filter(t => t && t.status !== '已驳回') : [];
        const matchedTask = eqTasks.find(t => String(t.id || '') === tid) || null;
        if (eq && matchedTask) {
          const resolved = resolveThicknessContext({ e: eq, tasks: eqTasks });
          const targetPartId = firstMatchingPartId(matchedTask, resolved.targets);
          if (targetPartId) {
            ui.thicknessTrend = { equipmentId: eq.id, partId: targetPartId };
          }
        }
        wp.subview = 'trend';
        wp.recordScope = 'part';
        wp.treeTab = 'task';
        wp.selectedTaskId = tid;
        wp.selectedSource = 'ALL';
        wp.selectedDate = 'ALL';
        wp.query = '';
        wp.drawerEchId = null;
        render();
        const recCard = document.getElementById('eqd-wp-records-card');
        if (recCard && typeof recCard.scrollIntoView === 'function') {
          recCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        return;
      }
      if (a === 'workpack-open-ech') {
        const wp = workpackState();
        wp.drawerEchId = el.dataset.echId || null;
        render();
        return;
      }
      if (a === 'workpack-close-drawer') {
        workpackState().drawerEchId = null;
        render();
        return;
      }
      if (a === 'workpack-drawer-nav') {
        if (el.dataset.echId) {
          workpackState().drawerEchId = el.dataset.echId;
          render();
        }
        return;
      }
      if (a === 'workpack-tree-tab') {
        const wp = workpackState();
        wp.treeTab = el.dataset.tab === 'source' ? 'source' : 'task';
        wp.treeQuery = '';
        render();
        return;
      }
      if (a === 'workpack-tree-task' || a === 'workpack-select-task') {
        const wp = workpackState();
        wp.treeTab = 'task';
        wp.selectedTaskId = el.dataset.taskId || 'ALL';
        if (el.dataset.closeDrawer === '1') wp.drawerEchId = null;
        render();
        return;
      }
      if (a === 'workpack-toggle-task') {
        const wp = workpackState();
        const tid = el.dataset.taskId || 'ALL';
        wp.treeTab = 'task';
        wp.selectedTaskId = wp.selectedTaskId === tid ? 'ALL' : tid;
        render();
        return;
      }
      if (a === 'workpack-tree-source') {
        const wp = workpackState();
        wp.treeTab = 'source';
        wp.selectedSource = el.dataset.source || 'ALL';
        if (wp.selectedSource === 'ALL') wp.selectedDate = 'ALL';
        render();
        return;
      }
      if (a === 'workpack-select-source') {
        const wp = workpackState();
        wp.selectedSource = el.dataset.source || 'ALL';
        if (wp.selectedSource === 'ALL') wp.selectedDate = 'ALL';
        render();
        return;
      }
      if (a === 'iow-select') {
        syncIowEquipment(ui.iowView && ui.iowView.equipmentId).selectedIowId = el.dataset.iowId || '';
        render();
        return;
      }
      if (a === 'workpack-reset-filters') {
        const wp = workpackState();
        wp.selectedTaskId = 'ALL';
        wp.selectedSource = 'ALL';
        wp.selectedDate = 'ALL';
        wp.query = '';
        wp.treeQuery = '';
        render();
        return;
      }
    }
    const barEl = ev.target && typeof ev.target.closest === 'function' ? ev.target.closest('rect[data-thickness-bar]') : null;
    if (barEl) {
      const wp = workpackState();
      const src = barEl.dataset.source || 'ALL';
      const dt = barEl.dataset.date || 'ALL';
      const alreadyActive = wp.selectedSource === src && wp.selectedDate === dt;
      wp.treeTab = 'source';
      wp.recordScope = 'part';
      if (alreadyActive) {
        wp.selectedSource = 'ALL';
        wp.selectedDate = 'ALL';
      } else {
        wp.selectedSource = src;
        wp.selectedDate = dt;
      }
      render();
      if (!alreadyActive) {
        const recCard = document.getElementById('eqd-wp-records-card');
        if (recCard && typeof recCard.scrollIntoView === 'function') {
          recCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }
      return;
    }
    const iowRow = ev.target && typeof ev.target.closest === 'function' ? ev.target.closest('tr[data-iow-row-id]') : null;
    if (iowRow && !(ev.target.closest && ev.target.closest('a, button, input, select'))) {
      const iid = iowRow.dataset.iowRowId || '';
      if (iid) {
        syncIowEquipment(ui.iowView && ui.iowView.equipmentId).selectedIowId = iid;
        render();
      }
    }
  });

  document.addEventListener('input', ev => {
    const target = ev.target;
    if (!target || (target.id !== 'eqd-wp-search' && target.id !== 'eqd-wp-tree-search')) return;
    const wp = workpackState();
    const pos = target.selectionStart;
    if (target.id === 'eqd-wp-search') wp.query = target.value;
    else wp.treeQuery = target.value;
    render();
    const restored = document.getElementById(target.id);
    if (restored) {
      restored.focus();
      if (typeof restored.setSelectionRange === 'function' && pos != null) {
        restored.setSelectionRange(pos, pos);
      }
    }
  });

  document.addEventListener('change', ev => {
    const target = ev.target;
    if (target && target.id === 'eqd-wp-task-select') {
      workpackState().selectedTaskId = target.value || 'ALL';
      render();
    }
  });

  document.addEventListener('keydown', ev => {
    if (ev.key === 'Escape' && ui.workpackView && ui.workpackView.drawerEchId) {
      ui.workpackView.drawerEchId = null;
      render();
    }
  });
}

export { renderEquipmentDetail, getLoopForEquipment, equipmentLoopIds };
