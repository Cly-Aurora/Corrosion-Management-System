/* mechanism-archive —— 机理生命档案只读视图：部件×机理主档案 + 五子页签只读弹窗 + 本地交互 */
import DB from '../data/db.js';
import { ui } from '../core/store.js';
import { esc, toast, taskMethodOptionsHTML } from '../core/ui.js';
import { render } from '../core/router.js';
import { hydrateWorkspace } from '../core/sync.js';
import { toFiniteNumber, formatNumber, isEffectiveMechanism } from '../core/parts.js';
import { sameMechanism } from '../core/mechanisms.js';
import {
  evidenceLevelLabel,
  confirmationStatusLabel,
  verdictMeta,
  conditionUnitsForAsset,
  isConditionConfirmed,
  candidateItemsFromRecognition,
  errorDetail,
  MECHANISM_ADJUDICATION_OPTIONS,
  adjudicationFeedback
} from '../core/condition-review.js';
import {
  isDataVerificationTask,
  taskTypeOf,
  taskTypeTone,
  taskLatestReturnInfo,
  latestReturnSummaryText,
  isIsoCalendarDate
} from '../core/task-state.js';
import {
  filterArchiveGroups,
  findArchiveMechanism,
  tasksForArchiveMechanism
} from '../core/mechanism-archive.js';

const ICONS = {
  archive: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16v14H4z"/><path d="M3 3h18v4H3zM9 11h6"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>',
  chevronDown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="m6 9 6 6 6-6"/></svg>',
  chevronRight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="m9 6 6 6-6 6"/></svg>',
  calculator: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><rect x="7" y="6" width="10" height="4" rx=".6"/><path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01M16 18h.01"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 5 6v6c0 4.2 2.9 7.3 7 9 4.1-1.7 7-4.8 7-9V6l-7-3Z"/><path d="m9 12 2 2 4-4"/></svg>',
  clipboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2M8.5 10h7M8.5 14h7M8.5 18h4"/></svg>',
  activity: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l2.5-7 5 14L17 12h4"/></svg>',
  history: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/></svg>',
  info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/></svg>'
};

const MODAL_TABS = [
  { id: 'quant', label: '专项量化', icon: 'calculator' },
  { id: 'review', label: '评审', icon: 'shield' },
  { id: 'tasks', label: '检查任务', icon: 'clipboard' },
  { id: 'iow', label: 'IOW 预警', icon: 'activity' },
  { id: 'timeline', label: '时间线', icon: 'history' }
];
const MODAL_TAB_IDS = MODAL_TABS.map(tab => tab.id);
const DEFAULT_MODAL_TAB = 'review';

function icon(name) {
  return ICONS[name] || '';
}

function list(value) {
  return Array.isArray(value) ? value : [];
}

function text(value) {
  return String(value == null ? '' : value).trim();
}

function chip(label, tone = 'neutral') {
  return `<span class="eqd-chip eqd-chip-${tone}">${esc(label)}</span>`;
}

function unitValue(value, unit, fallback = '待接入') {
  const raw = text(value);
  if (!raw) return fallback;
  const normalized = unit === '℃' ? raw.replace(/\s*\/\s*/g, ' / ') : raw;
  return `${normalized} ${unit}`;
}

function formatLimit(min, max, unit) {
  const lo = text(min);
  const hi = text(max);
  const suffix = text(unit) ? ` ${esc(text(unit))}` : '';
  if (!lo && !hi) return '未设定';
  if (lo && hi) return `${esc(lo)} ~ ${esc(hi)}${suffix}`;
  return lo ? `≥ ${esc(lo)}${suffix}` : `≤ ${esc(hi)}${suffix}`;
}

function statusTone(status) {
  if (status === '在期' || status === '正常' || status === '已闭环' || status === '已批准') return 'ok';
  if (status === '待确认' || status === '待实测' || status === '待人工核认') return 'warn';
  if (status === '超期' || status === '偏离' || status === '越界') return 'danger';
  return 'neutral';
}

function taskStatusTone(status) {
  if (status === '超期') return 'danger';
  if (status === '在期') return 'info';
  if (status === '待确认') return 'warn';
  if (status === '已闭环') return 'ok';
  return 'neutral';
}

function taskStatusLabel(status) {
  return status === '在期' || status === '超期' ? `待执行（${status}）` : (status || '—');
}

/* ---------- 内存界面状态 ---------- */

function defaultArchiveView(equipmentId = null) {
  return { equipmentId, query: '', collapsed: {}, modal: null, modalTab: DEFAULT_MODAL_TAB, taskForm: null };
}

function ensureArchiveView(equipmentId) {
  let view = ui.archiveView;
  if (!view || typeof view !== 'object') {
    view = defaultArchiveView(null);
    ui.archiveView = view;
  }
  if (!view.collapsed || typeof view.collapsed !== 'object' || Array.isArray(view.collapsed)) view.collapsed = {};
  if (!MODAL_TAB_IDS.includes(view.modalTab)) view.modalTab = DEFAULT_MODAL_TAB;
  if (typeof view.query !== 'string') view.query = view.query == null ? '' : String(view.query);
  if (equipmentId !== undefined && view.equipmentId !== equipmentId) {
    const fresh = defaultArchiveView(equipmentId);
    Object.keys(view).forEach(key => { delete view[key]; });
    Object.assign(view, fresh);
  }
  return view;
}

function syncArchiveEquipment(equipmentId) {
  return ensureArchiveView(equipmentId == null || equipmentId === '' ? null : String(equipmentId));
}

function clearArchiveModal() {
  const view = ensureArchiveView();
  view.modal = null;
  view.modalTab = DEFAULT_MODAL_TAB;
  view.taskForm = null;
}

function archiveTaskCreationState(ctx, group, mechanism) {
  const unitId = text(group && group.unitId);
  const source = ctx && typeof ctx === 'object' ? ctx : {};
  const equipment = source.e && typeof source.e === 'object' ? source.e : {};
  let rawLoops;
  if (Array.isArray(source.loopIds)) rawLoops = source.loopIds;
  else if (Array.isArray(equipment.loopIds)) rawLoops = equipment.loopIds;
  else if (equipment.loopId != null) rawLoops = [equipment.loopId];
  else if (source.loop && source.loop.id != null) rawLoops = [source.loop.id];
  else rawLoops = [];
  const loops = Array.from(new Set((Array.isArray(rawLoops) ? rawLoops : [])
    .map(value => text(value)).filter(Boolean)));
  let reason = '';
  if (!unitId) reason = '无法定位当前核认单元';
  else if (!loops.length) reason = '当前设备未挂载腐蚀回路，无法手动新建任务';
  else if (!isEffectiveMechanism(mechanism)) reason = '仅人工核认为确定或疑似的生效机理可手动新建任务';
  return { available: reason === '', reason, loops, loopId: loops[0] || '', unitId };
}

/* ---------- 主档案 ---------- */

function renderEmpty(title, description) {
  return `<div class="eqd-empty eqd-archive-empty">
    <span class="eqd-empty-icon">${icon('archive')}</span>
    <strong>${esc(title)}</strong>
    <span>${esc(description)}</span>
  </div>`;
}

function renderGroupHeader(group, expanded) {
  const cml = group.cml && typeof group.cml === 'object' ? group.cml : null;
  const thickness = cml
    ? `<span class="eqd-archive-thickness"><span>名义厚度 <b>${formatNumber(cml.charTk)} mm</b></span><span>最小所需 <b>${formatNumber(cml.renewal)} mm</b></span><span class="eqd-archive-ledger-only">台账参考字段，不代表当前实测</span></span>`
    : `<span class="eqd-archive-thickness eqd-archive-thickness-pending"><span>名义厚度 <b>—</b></span><span>最小所需 <b>—</b></span><span class="eqd-evidence">待接入</span></span>`;
  return `<tr class="eqd-archive-group-row" data-action="archive-toggle" data-group="${esc(group.key)}" tabindex="0" aria-expanded="${expanded ? 'true' : 'false'}">
    <td colspan="__COLS__">
      <div class="eqd-archive-group-inner">
        <span class="eqd-archive-chevron${expanded ? ' is-open' : ''}" aria-hidden="true">${icon('chevronRight')}</span>
        <span class="eqd-archive-part-name">${esc(group.partName || '—')}</span>
        <span class="eqd-archive-part-tag">${esc(group.partTag || '')}</span>
        ${chip(group.reviewStatus === '已确认' ? '已确认' : '待确定', group.reviewStatus === '已确认' ? 'ok' : 'warn')}
        <span class="eqd-archive-part-material">材质 <b>${esc(group.material || '—')}</b></span>
        ${thickness}
        <button type="button" class="eqd-note-link eqd-archive-thickness-link" data-action="tab" data-key="__KEY__" data-tab="thickness">来源化测厚见设备详情→测厚点位及趋势</button>
      </div>
    </td>
  </tr>`;
}

function mechanismStateLabel(mechanism) {
  const status = text(mechanism.status) || '潜在';
  const source = text(mechanism.source);
  if (source === '人工') return `${status}（人工）`;
  if (status === '疑似') return '推荐疑似';
  if (status === '潜在') return '推荐潜在';
  if (status === '确定') return '推荐确定';
  return status;
}

function mechanismStateTone(mechanism) {
  const status = text(mechanism.status) || '潜在';
  if (status === '确定') return 'ok';
  if (status === '疑似') return 'info';
  return 'neutral';
}

function taskCountForMechanism(ctx, group, mechanism) {
  const buckets = tasksForArchiveMechanism({
    tasks: list(ctx && ctx.tasks),
    equipmentId: ctx && ctx.e ? ctx.e.id : '',
    group,
    mechanism,
    catalog: list(ctx && ctx.catalog),
    aliases: (ctx && ctx.aliases) || {}
  });
  return { pending: buckets.pending.length, active: buckets.active.length, total: buckets.pending.length + buckets.active.length };
}

function renderMechanismRow(group, mechanism, yearColumns, ctx = {}) {
  const codes = list(mechanism.codes);
  const codeHtml = codes.length
    ? `<div class="eqd-archive-codes"><span class="eqd-archive-code">${esc(codes.join(' / '))}</span></div>`
    : '';
  const evLabel = evidenceLevelLabel(mechanism.evidenceLevel);
  const tasks = taskCountForMechanism(ctx, group, mechanism);
  const todoHtml = tasks.total
    ? `<div class="eqd-archive-review-cell"><b class="eqd-archive-todo-count">${tasks.total}</b><span class="eqd-archive-cell-sub">待办（待确认 ${tasks.pending} / 进行中 ${tasks.active}）</span></div>`
    : `<span class="eqd-archive-empty-value">—</span><span class="eqd-archive-cell-sub">暂无待办</span>`;
  return `<tr class="eqd-archive-mech-row" data-action="archive-open-mechanism" data-part="${esc(group.partTag)}" data-mechanism="${esc(mechanism.name)}" tabindex="0" role="button" aria-label="打开 ${esc(group.partName)} ${esc(mechanism.name)} 机理档案">
    <td class="eqd-archive-col-dm">
      <div class="eqd-archive-dm">
        <span class="eqd-archive-dm-chevron" aria-hidden="true">${icon('chevronRight')}</span>
        <div class="eqd-archive-dm-main">
          <div class="eqd-archive-dm-title"><strong>${esc(mechanism.name)}</strong><span class="eqd-archive-ledger-badge">引擎识别候选</span></div>
          <div class="eqd-archive-dm-sub">损伤形态：${esc(mechanism.morphology || '待接入')}</div>
          ${evLabel ? `<div class="eqd-archive-dm-sub">证据等级：${esc(evLabel)}</div>` : ''}
          ${codeHtml}
        </div>
      </div>
    </td>
    <td>
      <div class="eqd-archive-review-cell">${chip(mechanismStateLabel(mechanism), mechanismStateTone(mechanism))}<span class="eqd-archive-cell-sub">${esc(mechanism.source === '人工' ? '人工核认状态' : '引擎推荐 · 待人工核认')}</span></div>
    </td>
    <td><span class="eqd-archive-empty-value">—</span><span class="eqd-archive-cell-sub">待接入</span></td>
    <td>${todoHtml}</td>
    ${yearColumns.map(() => '<td class="eqd-archive-year"><span class="eqd-archive-empty-value" title="年度检验证据待接入">—</span></td>').join('')}
  </tr>`;
}

function archiveEmptyText(state) {
  if (state === 'pending') return '尚未核认工况';
  if (state === 'confirmed-unrecognized') return '工况已确认，尚未运行机理识别';
  if (state === 'no-candidates') return '本次识别未得到腐蚀减薄候选';
  return '暂无识别候选';
}

function renderAuxItem(group, item, statusFallback) {
  const status = text(item.status) || statusFallback;
  const source = text(item.source);
  return `<li class="eqd-archive-aux-item"><button type="button" class="eqd-archive-aux-open" data-action="archive-open-mechanism" data-part="${esc(group.partTag)}" data-mechanism="${esc(item.name)}" aria-label="打开 ${esc(group.partName)} ${esc(item.name)} 人工核认条目"><span class="eqd-archive-aux-name">${esc(item.name)}</span><span class="eqd-archive-aux-status">${esc(status)}${source ? `（${esc(source)}）` : ''}</span></button></li>`;
}

/* 人工排除的引擎条目 / 人工新增条目单列只读折叠列表，不计入候选 */
function renderAuxLists(group, totalCols) {
  const excluded = list(group.manualExcluded);
  const added = list(group.manualAdded);
  if (!excluded.length && !added.length) return '';
  const sections = [];
  if (excluded.length) {
    sections.push(`<details class="eqd-archive-aux-list" data-archive-aux="excluded">
      <summary>已人工排除（不计候选）（${excluded.length}）</summary>
      <ul class="eqd-archive-aux-items">${excluded.map(item => renderAuxItem(group, item, '排除')).join('')}</ul>
    </details>`);
  }
  if (added.length) {
    sections.push(`<details class="eqd-archive-aux-list" data-archive-aux="manual">
      <summary>人工添加（非本次识别结果）（${added.length}）</summary>
      <ul class="eqd-archive-aux-items">${added.map(item => renderAuxItem(group, item, '潜在')).join('')}</ul>
    </details>`);
  }
  return `<tr class="eqd-archive-aux-row"><td colspan="${totalCols}"><div class="eqd-archive-aux">${sections.join('')}</div></td></tr>`;
}

/* ---------- 设备级“运行损伤识别”：全部核认单元依次调用既有单部件识别接口 ---------- */

const archiveRecognizingIds = new Set();
const archiveRecognitionRuns = new Map();
const ARCHIVE_RECOGNITION_PENDING_TITLE = '请先在设备详情→风险评估确认全部部件工况';

/* 纯展示门禁：至少一个核认单元，且全部已确认；否则不可运行 */
function archiveRecognitionAvailability(equipment) {
  const units = conditionUnitsForAsset(equipment && typeof equipment === 'object' ? equipment : {})
    .filter(unit => unit && unit.unitId);
  return {
    units,
    allConfirmed: units.length > 0 && units.every(unit => isConditionConfirmed(unit))
  };
}

function archiveRecognitionButtonHTML(equipment) {
  const e = equipment && typeof equipment === 'object' ? equipment : {};
  const id = text(e.id);
  const availability = archiveRecognitionAvailability(e);
  const running = archiveRecognizingIds.has(id);
  let label = '运行损伤识别';
  let attrs;
  if (running) {
    label = '识别中…';
    attrs = ' disabled aria-disabled="true" title="正在识别当前设备全部核认单元，请稍候"';
  } else if (availability.allConfirmed) {
    attrs = ' title="对当前设备全部已确认核认单元依次运行损伤识别（规则初筛）"';
  } else {
    attrs = ` disabled aria-disabled="true" title="${esc(ARCHIVE_RECOGNITION_PENDING_TITLE)}"`;
  }
  return `<button type="button" class="eqd-btn eqd-btn-primary eqd-archive-recognize" data-action="archive-run-recognition" data-equipment="${esc(id)}"${attrs}>${esc(label)}</button>`;
}

function runEquipmentRecognition(equipmentId) {
  const id = text(equipmentId);
  if (archiveRecognitionRuns.has(id)) return archiveRecognitionRuns.get(id);
  const assets = Array.isArray(DB.equipment) ? DB.equipment : [];
  const equipment = assets.find(item => item && text(item.id) === id);
  if (!equipment) {
    toast('未找到当前设备，无法运行损伤识别', 'warn');
    return Promise.resolve({ ok: false, blocked: true, succeeded: [], failed: [], totalCandidates: 0 });
  }
  const { units, allConfirmed } = archiveRecognitionAvailability(equipment);
  if (!allConfirmed) {
    toast(ARCHIVE_RECOGNITION_PENDING_TITLE, 'warn');
    return Promise.resolve({ ok: false, blocked: true, succeeded: [], failed: [], totalCandidates: 0 });
  }

  archiveRecognizingIds.add(id);
  const run = (async () => {
    const succeeded = [];
    const failed = [];
    try {
      try { rerenderArchive(); } catch { /* 渲染环境不可用时仍继续识别，结果由 toast 汇总 */ }
      for (const unit of units) {
        const unitId = unit.unitId;
        let res;
        let data;
        try {
          res = await fetch(`/api/equipment/${encodeURIComponent(id)}/components/${encodeURIComponent(unitId)}/recognize-mechanisms`, { method: 'POST' });
          data = await res.json().catch(() => ({}));
        } catch {
          failed.push({ unitId, name: unit.name, detail: '网络请求失败' });
          continue;
        }
        if (!res.ok) {
          failed.push({
            unitId, name: unit.name, status: res.status,
            detail: errorDetail(data && data.detail, `识别请求失败（HTTP ${res.status}）`)
          });
          continue;
        }
        const items = data.recognition && Array.isArray(data.recognition.mechanisms)
          ? data.recognition.mechanisms
          : (Array.isArray(data.recognizedMechanisms) ? data.recognizedMechanisms : []);
        const candidates = candidateItemsFromRecognition(items);
        succeeded.push({ unitId, name: unit.name, candidateCount: candidates.length, totalCount: items.length });
      }

      const totalCandidates = succeeded.reduce((sum, item) => sum + item.candidateCount, 0);
      const unitLabel = item => (item.name && item.name !== item.unitId ? `${item.name}（${item.unitId}）` : item.unitId);
      const summaryParts = [];
      if (succeeded.length) {
        summaryParts.push(`成功 ${succeeded.length} 个单元（${succeeded.map(item => `${unitLabel(item)}：候选 ${item.candidateCount} 项`).join('、')}）`);
      }
      if (failed.length) {
        summaryParts.push(`失败 ${failed.length} 个单元（${failed.map(item => `${unitLabel(item)}：${item.detail}`).join('；')}）`);
      }
      const summary = `损伤识别${failed.length ? '已执行但有失败' : '完成'}：${summaryParts.join('；')}。共推荐候选 ${totalCandidates} 项（规则初筛，不等同于损伤已获检验证实）。`;

      /* 先恢复按钮终态，再拉取后端最新状态并重渲染档案；失败也刷新以保持视图与服务端一致 */
      archiveRecognizingIds.delete(id);
      let hydrated = false;
      try { hydrated = await hydrateWorkspace(true); } catch { hydrated = false; }
      if (!hydrated) {
        try { rerenderArchive(); } catch { /* 保留识别结果与 toast，不让单个渲染异常吞噬汇总 */ }
      }
      toast(summary, failed.length ? 'warn' : 'ok');
      return {
        ok: succeeded.length > 0 && failed.length === 0,
        partial: succeeded.length > 0 && failed.length > 0,
        succeeded, failed, totalCandidates, summary
      };
    } finally {
      archiveRecognizingIds.delete(id);
      archiveRecognitionRuns.delete(id);
    }
  })();
  archiveRecognitionRuns.set(id, run);
  return run;
}

function renderArchiveBoard({ ctx, view, model, filteredGroups }) {
  const e = ctx.e || {};
  const members = list(ctx.members);
  const yearColumns = list(model.yearColumns).map(year => Number(year)).filter(year => Number.isFinite(year));
  const totalCols = 4 + yearColumns.length;
  const allGroups = list(model.groups);
  const tasks = list(ctx.tasks).filter(task => task && task.status !== '已驳回');
  const pendingCount = tasks.filter(task => task.status === '待确认').length;
  const mechanismCount = Number(model.mechanismCount) || 0;
  const rowsCount = Number(model.rowsCount) || 0;
  const pendingUnits = Number(model.pendingUnits) || 0;
  const unrecognizedUnits = Number(model.unrecognizedUnits) || 0;
  const excludedCount = Number(model.manualExcludedCount) || 0;
  const addedCount = Number(model.manualAddedCount) || 0;
  const query = String(view.query || '');
  const searching = text(query) !== '';

  const subtitle = `${text(e.id) || '—'} · ${text(e.short) || text(e.id) || '设备'}：${members.length} 个受压部件 · 有效识别候选 ${mechanismCount} 类机理（${rowsCount} 行）· 待核认 ${pendingUnits} 个部件 · 人工排除 ${excludedCount} / 人工添加 ${addedCount}（不计候选）`;
  const header = `<div class="eqd-content-head eqd-archive-head">
    <div><h2>${icon('archive')}机理生命档案</h2><p>${esc(subtitle)}</p></div>
    <div class="eqd-content-actions">
      <span class="eqd-archive-taskcount">待审批建议 ${pendingCount} · 检查任务 ${tasks.length}</span>
      ${archiveRecognitionButtonHTML(e)}
      <button type="button" class="eqd-btn eqd-btn-disabled eqd-archive-refresh" disabled aria-disabled="true">刷新</button>
    </div>
  </div>`;

  const toolbar = `<div class="eqd-archive-toolbar">
    <div class="eqd-archive-summary">
      <div class="eqd-archive-summary-line">本次识别候选 ${rowsCount} 行 / ${mechanismCount} 类机理 · 待核认 ${pendingUnits} · 已核认未识别 ${unrecognizedUnits} · 已人工排除 ${excludedCount}（不计候选） · 人工添加 ${addedCount}（非本次识别结果）</div>
      <div class="eqd-archive-ledger-count">候选仅来自有效识别结果（conditionReview 已确认且 inputFingerprint 一致）；台账登记机理不再作为档案来源</div>
    </div>
    <label class="eqd-archive-search">${icon('search')}<input class="eqd-archive-search-input" type="search" data-archive-search value="${esc(query)}" placeholder="搜索机理、损伤形态或部位..." aria-label="搜索机理、损伤形态或部位" autocomplete="off" spellcheck="false"></label>
  </div>`;

  let content = '';
  if (!allGroups.length) {
    content = renderEmpty('暂无受压部件', '当前设备未在腐蚀回路中匹配到受压部件成员，待部件数据接入后展示。');
  } else if (!filteredGroups.length) {
    content = renderEmpty('没有匹配的识别候选', '没有与当前搜索词匹配的部件×候选行；可尝试部件名、材质、机理名称、条款码、损伤形态或推荐检测手段。');
  } else {
    const headerCells = `<tr>
      <th class="eqd-archive-col-dm">损伤模式</th>
      <th>人工核认</th>
      <th>专项量化</th>
      <th>待办</th>
      ${yearColumns.map(year => `<th class="eqd-archive-year">${esc(year)}</th>`).join('')}
    </tr>`;
    const bodyRows = [];
    filteredGroups.forEach(group => {
      const expanded = searching ? true : !view.collapsed[group.key];
      let headerHtml = renderGroupHeader(group, expanded)
        .replace('__COLS__', String(totalCols))
        .replace('__KEY__', esc(ctx.key || ''));
      bodyRows.push(headerHtml);
      if (!expanded) return;
      const hasAux = list(group.manualExcluded).length > 0 || list(group.manualAdded).length > 0;
      if (!group.mechanisms.length && !hasAux) {
        bodyRows.push(`<tr class="eqd-archive-empty-row"><td colspan="${totalCols}" data-archive-empty-state="${esc(group.state || '')}">${esc(archiveEmptyText(group.state))}</td></tr>`);
      } else {
        group.mechanisms.forEach(mechanism => bodyRows.push(renderMechanismRow(group, mechanism, yearColumns, ctx)));
      }
      const aux = renderAuxLists(group, totalCols);
      if (aux) bodyRows.push(aux);
    });
    content = `<div class="eqd-archive-table-wrap eqd-table-wrap">
      <table class="eqd-table eqd-archive-table">
        <thead>${headerCells}</thead>
        <tbody>${bodyRows.join('')}</tbody>
      </table>
    </div>`;
  }

  const footnote = `<div class="eqd-archive-footnote">${icon('info')}<span>年度列按现有台账/测点年份占位；人工核认已接入，专项量化与年度检验证据待接入。主清单只读有效识别结果中的引擎候选（规则初筛，不等同于损伤已获检验证实）。测点年份列仅作台账参考，不代表最近实测。</span></div>`;

  return `<section class="eqd-content eqd-archive-root" data-archive-root>
    ${header}
    <div class="eqd-archive-board-card">
      ${toolbar}
      ${content}
      ${footnote}
    </div>
  </section>`;
}

/* ---------- 弹窗子页签内容（全部只读） ---------- */

function renderQuantPane() {
  return `<div class="eqd-archive-pane eqd-archive-pane-quant">
    <div class="eqd-archive-empty-card">
      <span class="eqd-archive-pane-icon">${icon('calculator')}</span>
      <h3>专项量化待接入</h3>
      <p>当前候选仅有引擎规则初筛与六因素辅助解释，尚无专项量化模型与结果。接入量化模型后，将在此展示模型、输入项与量化版本。</p>
      <div class="eqd-archive-placeholder-meta">专项量化模型与版本 —</div>
    </div>
  </div>`;
}

function evidenceList(items, emptyText) {
  const clean = list(items)
    .map(item => (item && typeof item === 'object' ? text(item.text || item.summary || item.message) : text(item)))
    .filter(Boolean);
  if (!clean.length) return `<div class="eqd-archive-evidence-empty">${esc(emptyText)}</div>`;
  return `<ul class="eqd-archive-evidence-list">${clean.map(item => `<li>${esc(item)}</li>`).join('')}</ul>`;
}

function renderFactorMatrix(mechanism) {
  const matrix = list(mechanism.factorMatrix).filter(cell => cell && typeof cell === 'object');
  if (!matrix.length) {
    return `<div class="eqd-archive-factor-empty">该识别项未携带六因素辅助解释数据（factorMatrix 为空），不在此推测。</div>`;
  }
  return `<div class="eqd-archive-factor-grid eqd-archive-factor-grid-real">${matrix.map(cell => {
    const verdict = verdictMeta(cell.verdict);
    const value = text(cell.value) || '未确认';
    return `<div class="eqd-archive-factor-cell eqd-archive-factor-cell-${verdict.tone}" data-factor-key="${esc(cell.key || '')}" data-factor-verdict="${esc(cell.verdict || '')}">
      <div class="eqd-archive-factor-label">${esc(text(cell.label) || text(cell.key) || '—')}</div>
      <div class="eqd-archive-factor-value eqd-archive-factor-value-real">${esc(value)}</div>
      <div class="eqd-archive-factor-verdict eqd-factor-verdict-${verdict.tone}">${esc(verdict.label)}</div>
      <div class="eqd-archive-factor-note">${esc(text(cell.note) || '—')}</div>
    </div>`;
  }).join('')}</div>`;
}

function renderReviewPane({ ctx, group, mechanism }) {
  const codes = list(mechanism.codes);
  const codeText = codes.length ? codes.join(' / ') : '—';
  const evLabel = evidenceLevelLabel(mechanism.evidenceLevel);
  const csLabel = confirmationStatusLabel(mechanism.confirmationStatus);
  const statusText = `${text(mechanism.status) || '潜在'}（${text(mechanism.source) || '推荐'}）`;
  const gateRaw = mechanism.confirmationGate;
  const gate = gateRaw == null ? '' : (typeof gateRaw === 'string' ? text(gateRaw) : (() => {
    try { return JSON.stringify(gateRaw); } catch { return text(gateRaw); }
  })());
  const currentStatus = MECHANISM_ADJUDICATION_OPTIONS.some(option => option.value === text(mechanism.status))
    ? text(mechanism.status) : '疑似';
  const reasonValue = mechanism.source === '人工' ? text(mechanism.reason) : '';
  const actionCode = text(mechanism.code) || codes[0] || '';

  return `<div class="eqd-archive-pane eqd-archive-pane-review">
    <section class="eqd-archive-review-section">
      <h3>一、工程研判与 6 因素证据对照</h3>
      <div class="eqd-archive-review-facts">
        <span>标准条款 ${esc(codeText)}</span>
        <span>损伤形态 ${esc(mechanism.morphology || '待接入')}</span>
        <span>推荐检测手段 ${esc(mechanism.method || '待接入')}</span>
        <span>数据口径 引擎识别结果 · 只读透传</span>
        <span>候选状态 ${esc(statusText)}</span>
        ${evLabel ? `<span>证据等级 ${esc(evLabel)}</span>` : ''}
        ${csLabel ? `<span>确认状态 ${esc(csLabel)}</span>` : ''}
      </div>
      <div class="eqd-archive-review-badges">
        ${chip(mechanismStateLabel(mechanism), mechanismStateTone(mechanism))}
        ${evLabel ? `<span class="eqd-archive-evidence-badge">${esc(evLabel)}</span>` : ''}
        ${csLabel ? `<span class="eqd-archive-evidence-badge is-muted">${esc(csLabel)}</span>` : ''}
      </div>
      <div class="eqd-archive-review-note">六因素为本次引擎候选的只读辅助解释，不参与候选判定；证据由引擎透传，不等同于损伤已获检验证实。</div>
      ${renderFactorMatrix(mechanism)}
      <div class="eqd-archive-evidence-grid">
        <div class="eqd-archive-evidence-col"><h4>支持证据</h4>${evidenceList(mechanism.matchedTriggers, '暂无命中证据记录')}</div>
        <div class="eqd-archive-evidence-col"><h4>反对证据 / 排除依据</h4>${evidenceList(mechanism.contradictions, '暂无记录')}</div>
        <div class="eqd-archive-evidence-col"><h4>关键缺失与待查项</h4>${evidenceList(mechanism.missingChecks, '暂无缺失记录')}${gate ? `<div class="eqd-archive-evidence-gate">确认门禁：${esc(gate)}</div>` : ''}</div>
      </div>
    </section>
    <section class="eqd-archive-review-section">
      <h3>二、人工核认</h3>
      <div class="eqd-archive-review-writable" data-archive-adjudication>
        <div class="eqd-archive-review-current">${chip(mechanismStateLabel(mechanism), mechanismStateTone(mechanism))}${chip(mechanism.source === '人工' ? '人工核认' : '推荐（未经人工核认）', mechanism.source === '人工' ? 'info' : 'neutral')}</div>
        <div class="eqd-archive-review-form">
          <label class="eqd-archive-review-field" for="eqd-archive-adjudication-status">核认状态 <span class="req">*</span>
          <select id="eqd-archive-adjudication-status" class="eqd-archive-review-select" data-archive-adjudication-status aria-label="人工核认结论">
            ${MECHANISM_ADJUDICATION_OPTIONS.map(option => `<option value="${esc(option.value)}" ${option.value === currentStatus ? 'selected' : ''}>${esc(option.label)}</option>`).join('')}
          </select>
          </label>
          <label class="eqd-archive-review-field" for="eqd-archive-adjudication-reason">核认理由 <span class="req">*</span>
          <textarea id="eqd-archive-adjudication-reason" class="eqd-archive-review-reason" data-archive-adjudication-reason aria-label="人工核认理由" placeholder="必填：请结合设备材质、实际介质组分、历史检验或现场工况说明核认依据…">${esc(reasonValue)}</textarea>
          </label>
          <button type="button" class="eqd-btn eqd-btn-primary eqd-archive-review-submit" data-action="archive-adjudicate-submit" data-asset="${esc(group.assetId || (ctx && ctx.e && ctx.e.id) || '')}" data-component="${esc(group.partTag)}" data-code="${esc(actionCode)}">提交人工核认</button>
        </div>
        <p class="eqd-archive-readonly-text">人工核认为确定/疑似才计入生效机理；潜在只观察，排除不计入生效。提交调用既有 /adjudicate 接口，原人工核认理由会预填并可修改。</p>
      </div>
    </section>
    <section class="eqd-archive-review-section">
      <h3>三、关闭建议与关闭依据</h3>
      <div class="eqd-archive-close-advice">关闭建议待接入；当前为引擎识别候选（规则初筛），尚未进入正式关闭评审。</div>
    </section>
  </div>`;
}

function renderTaskCard(task, kind) {
  const status = task.status || '';
  const type = taskTypeOf(task);
  const head = `<div class="eqd-archive-task-head"><b class="eqd-archive-task-id">${esc(task.id || '—')}</b>${chip(type, taskTypeTone(task))}${chip(taskStatusLabel(status), taskStatusTone(status))}</div>`;
  const meta = [];
  const push = (label, value) => {
    if (value == null || value === '') return;
    meta.push(`<div class="eqd-archive-task-field"><dt>${esc(label)}</dt><dd>${value}</dd></div>`);
  };
  push('说明', esc(task.desc || '—'));
  push('方法', esc(task.method || '—'));
  if (kind === 'pending') {
    push('到期日', esc(task.dueDate || '待接入'));
    if (text(task.triggerType)) push('触发类型', esc(task.triggerType));
  } else if (kind === 'active') {
    push('到期日', esc(task.dueDate || '待接入'));
    if (text(task.triggerType)) push('触发类型', esc(task.triggerType));
    const summary = latestReturnSummaryText(task);
    if (summary) push('最新回传', esc(summary));
  } else {
    push('完成日期', esc(task.doneDate || task.dueDate || '待接入'));
    if (isDataVerificationTask(task) && task.verificationResult) {
      push('核实结果', esc(latestReturnSummaryText(task) || '已完成核实'));
      if (text(task.verificationResult.note)) push('核实说明', esc(task.verificationResult.note));
    }
    if (text(task.conclusion)) push('结论', esc(task.conclusion));
    if (text(task.ech)) {
      const ech = String(task.ech);
      push('eCH', `<a class="eqd-note-link" href="#/ech/${encodeURIComponent(ech)}">${esc(ech)}</a>`);
    }
    if (!isDataVerificationTask(task)) {
      const latest = taskLatestReturnInfo(task);
      if (latest && latest.ech && latest.ech !== text(task.ech)) {
        push('最新回传', esc(`${latest.ech}${latest.doneDate ? ` · ${latest.doneDate}` : ''}`));
      }
    }
  }
  return `<article class="eqd-archive-task-card" data-task-id="${esc(task.id || '')}">${head}<dl class="eqd-archive-task-meta">${meta.join('')}</dl></article>`;
}

function renderTaskBlock({ kind, title, count, note, emptyText, tasks }) {
  const listHtml = tasks.length
    ? `<div class="eqd-archive-task-list">${tasks.map(task => renderTaskCard(task, kind)).join('')}</div>`
    : `<div class="eqd-archive-task-empty">${esc(emptyText)}</div>`;
  return `<section class="eqd-archive-task-block eqd-archive-task-block-${kind}">
    <div class="eqd-archive-task-block-head"><h4>${esc(title)}（${count}）</h4>${note ? `<span>${esc(note)}</span>` : ''}</div>
    ${listHtml}
  </section>`;
}

function renderArchiveTaskForm({ ctx, group, mechanism, state }) {
  const e = ctx.e || {};
  const loops = state.loops;
  const loopField = loops.length > 1
    ? `<div class="eqd-archive-task-field-wrap"><label for="eqd-archive-task-loop">所属腐蚀回路 <span class="eqd-archive-req">*</span></label>
        <select id="eqd-archive-task-loop" aria-label="所属腐蚀回路">${loops.map((id, index) => `<option value="${esc(id)}"${index === 0 ? ' selected' : ''}>${esc(id)}</option>`).join('')}</select>
      </div>`
    : `<div class="eqd-archive-task-field-wrap"><span class="eqd-archive-task-label">所属腐蚀回路</span>
        <div class="eqd-archive-task-readonly-loop"><b>${esc(loops[0] || '')}</b><input type="hidden" id="eqd-archive-task-loop" value="${esc(loops[0] || '')}"></div>
      </div>`;
  const recommendedMethod = text(mechanism.recommendedNdt || mechanism.method || '');
  return `<section class="eqd-archive-task-form" data-archive-task-form aria-label="手动新建测厚任务">
    <div class="eqd-archive-task-form-head">
      <div><h3>手动新建测厚任务</h3><p>固定为当前部件 × 当前机理人工测厚任务；手动新建固定为测厚任务，不改变当前档案上下文。</p></div>
      <button type="button" class="eqd-btn" data-action="archive-task-cancel">取消</button>
    </div>
    <div class="eqd-archive-task-context" data-archive-task-context>设备 ${esc(text(e.id))} · 部件 ${esc(text(group.partTag))} · 机理 ${esc(text(mechanism.name))} · 回路 ${esc(loops.join(' / '))}</div>
    <div class="eqd-archive-task-form-grid">
      ${loopField}
      <div class="eqd-archive-task-field-wrap"><label for="eqd-archive-task-method">无损检测方法 <span class="eqd-archive-req">*</span></label>
        <select id="eqd-archive-task-method" aria-label="无损检测方法">${taskMethodOptionsHTML(recommendedMethod)}</select>
      </div>
      <div class="eqd-archive-task-field-wrap"><label for="eqd-archive-task-due">到期日期 <span class="eqd-archive-req">*</span></label>
        <input id="eqd-archive-task-due" type="date" value="2026-12-31" aria-label="到期日期">
      </div>
      <div class="eqd-archive-task-field-wrap"><label for="eqd-archive-task-status">初始状态 <span class="eqd-archive-req">*</span></label>
        <select id="eqd-archive-task-status" aria-label="初始状态"><option value="待确认" selected>待确认（建议任务）</option><option value="在期">在期</option></select>
      </div>
    </div>
    <div class="eqd-archive-task-field-wrap eqd-archive-task-desc-wrap"><label for="eqd-archive-task-desc">检验任务说明 <span class="eqd-archive-req">*</span></label>
      <textarea id="eqd-archive-task-desc" rows="3" aria-label="检验任务说明" placeholder="例如：本次检验范围、部位与重点检查内容"></textarea>
    </div>
    <div class="eqd-archive-task-form-foot">
      <span class="eqd-archive-task-submit-hint">目标单元与机理已由当前档案锁定；提交后仅新建一条测厚任务。</span>
      <button type="button" class="eqd-btn eqd-btn-primary" id="eqd-archive-task-submit" data-action="archive-task-submit" data-asset="${esc(text(e.id))}" data-part="${esc(text(group.partTag))}" data-unit="${esc(state.unitId)}" data-mechanism="${esc(text(mechanism.name))}" data-loops="${esc(JSON.stringify(state.loops))}">创建任务</button>
    </div>
  </section>`;
}

function renderTasksPane({ ctx, group, mechanism, view }) {
  const e = ctx.e || {};
  const taskView = view || ensureArchiveView();
  const creation = archiveTaskCreationState(ctx, group, mechanism);
  const buckets = tasksForArchiveMechanism({
    tasks: list(ctx.tasks),
    equipmentId: e.id,
    group,
    mechanism,
    catalog: list(ctx.catalog),
    aliases: ctx.aliases || {}
  });
  const activeForm = taskView.taskForm && typeof taskView.taskForm === 'object'
    && text(taskView.taskForm.partTag) === text(group.partTag)
    && text(taskView.taskForm.mechanism) === text(mechanism.name)
    && creation.available;
  const createButton = creation.available
    ? `<button type="button" class="eqd-btn eqd-btn-primary" id="eqd-archive-task-open" data-action="archive-task-open" data-part="${esc(text(group.partTag))}" data-mechanism="${esc(text(mechanism.name))}" title="为当前部件与机理手动新建测厚任务">＋ 手动新建任务</button>`
    : `<button type="button" class="eqd-btn eqd-archive-disabled-btn" id="eqd-archive-task-open" disabled aria-disabled="true" title="${esc(creation.reason)}">＋ 手动新建任务</button>`;
  const description = creation.available
    ? '为当前部件与机理手动新建测厚任务；提交后按初始状态进入待审批建议或进行中任务。'
    : creation.reason;
  const createCard = `<div class="eqd-archive-task-create">
      <div><h3>手动新建检查任务</h3><p>${esc(description)}</p></div>
      ${createButton}
    </div>`;
  return `<div class="eqd-archive-pane eqd-archive-pane-tasks">
    ${activeForm ? renderArchiveTaskForm({ ctx, group, mechanism, state: creation }) : createCard}
    ${renderTaskBlock({ kind: 'pending', title: '待审批建议', count: buckets.pending.length, note: '异常数据只生成建议，审批下达后才建正式任务', emptyText: '当前机理没有待审批建议。', tasks: buckets.pending })}
    ${renderTaskBlock({ kind: 'active', title: '进行中任务', count: buckets.active.length, note: '执行与结果录入在检维修', emptyText: '当前没有进行中的检查任务。', tasks: buckets.active })}
    ${renderTaskBlock({ kind: 'history', title: '历史任务', count: buckets.history.length, note: '', emptyText: '暂无历史任务。', tasks: buckets.history })}
  </div>`;
}

function iowStatusTone(status) {
  if (status === '正常') return 'ok';
  if (status === '偏离' || status === '越界') return 'danger';
  return 'neutral';
}

function renderIowPane({ ctx, mechanism }) {
  const loop = ctx.loop || {};
  const linked = list(loop.iows).filter(item => item && list(item.linkedDms).some(dm => sameMechanism(dm, mechanism.name, list(ctx.catalog), ctx.aliases || {})));
  let rulesHtml = '';
  if (linked.length) {
    const rows = linked.map(item => {
      const unit = text(item.unit);
      const value = text(item.value);
      const piText = value ? `${esc(value)}${unit ? ` ${esc(unit)}` : ''}` : '— 未接入';
      const status = text(item.status) || '未知';
      return `<tr>
        <td><span class="eqd-archive-iow-variable">${esc(text(item.variable) || '—')}</span></td>
        <td>${esc(unit || '—')}</td>
        <td>${formatLimit(item.tMin, item.tMax, unit)}</td>
        <td>${formatLimit(item.iMin, item.iMax, unit)}</td>
        <td>${piText}</td>
        <td>${chip(status, iowStatusTone(status))}</td>
      </tr>`;
    }).join('');
    rulesHtml = `<section class="eqd-archive-iow-section">
      <h4>关联 IOW 规则（${linked.length}）</h4>
      <div class="eqd-archive-iow-table-wrap">
        <table class="eqd-table eqd-archive-iow-table">
          <thead><tr><th>变量</th><th>单位</th><th>目标限值</th><th>完整性限值</th><th>PI 值</th><th>状态</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </section>`;
  } else {
    rulesHtml = `<div class="eqd-archive-empty-card eqd-archive-iow-unlinked">
      <h3>该机理未关联 IOW 规则</h3>
      <p>当前台账没有关联到该机理的 IOW 规则；预警评估与近 7 天工艺数据待接入。</p>
    </div>`;
  }
  return `<div class="eqd-archive-pane eqd-archive-pane-iow">
    ${rulesHtml}
    <section class="eqd-archive-iow-section eqd-archive-iow-alerts">
      <h4>IOW 预警记录（0）</h4>
      <div class="eqd-archive-task-empty">当前机理暂无 IOW 预警记录。</div>
    </section>
    <div class="eqd-archive-chart-placeholder">
      ${icon('activity')}
      <b>近 7 天工艺数据待接入</b>
      <span>PI 时序曲线、工艺日志回放与越界事件待接入；当前不产生预警判定或检查任务。</span>
    </div>
  </div>`;
}

function renderTimelinePane() {
  return `<div class="eqd-archive-pane eqd-archive-pane-timeline">
    <div class="eqd-archive-empty-card">
      <span class="eqd-archive-pane-icon">${icon('history')}</span>
      <h3>该机理尚未产生评审、检查任务或检验事件。</h3>
      <p>评审、检查任务与检验记录接入后，将按时间顺序在此展示事件与证据出处；当前不展示推算日期或事件。</p>
    </div>
  </div>`;
}

function archiveMechanismBucket(group, mechanism) {
  const name = text(mechanism && mechanism.name);
  for (const bucket of ['mechanisms', 'manualExcluded', 'manualAdded']) {
    if (list(group && group[bucket]).some(item => text(item && item.name) === name)) return bucket;
  }
  return 'mechanisms';
}

function renderArchiveModal({ ctx, group, mechanism, view, bucket: suppliedBucket }) {
  const e = ctx.e || {};
  const activeTab = MODAL_TAB_IDS.includes(view.modalTab) ? view.modalTab : DEFAULT_MODAL_TAB;
  const codes = list(mechanism.codes);
  const codeText = codes.length ? codes.join(' / ') : '—';
  const catalog = list(ctx.catalog);
  const standardName = codes
    .map(code => {
      const found = catalog.find(item => item && item.code === code);
      return found && found.name ? `${code} ${found.name}` : code;
    })
    .join(' / ');
  const subtitle = `${text(e.id) || '—'} · ${group.partTag} · 有效识别结果 · 映射条款 ${codeText}`;
  const evLabel = evidenceLevelLabel(mechanism.evidenceLevel);
  const csLabel = confirmationStatusLabel(mechanism.confirmationStatus);
  const bucket = suppliedBucket || archiveMechanismBucket(group, mechanism);
  const kickerLabel = bucket === 'manualExcluded'
    ? '人工核认条目 · 人工排除'
    : bucket === 'manualAdded' ? '人工核认条目 · 人工添加' : '引擎识别候选';
  let pane = '';
  if (activeTab === 'quant') pane = renderQuantPane();
  else if (activeTab === 'review') pane = renderReviewPane({ ctx, group, mechanism });
  else if (activeTab === 'tasks') pane = renderTasksPane({ ctx, group, mechanism, view });
  else if (activeTab === 'iow') pane = renderIowPane({ ctx, mechanism });
  else pane = renderTimelinePane();

  return `<div class="eqd-archive-overlay" data-archive-backdrop>
    <div class="eqd-archive-modal" role="dialog" aria-modal="true" aria-labelledby="eqd-archive-modal-title" tabindex="-1">
      <header class="eqd-archive-modal-head">
        <div class="eqd-archive-modal-top">
          <div class="eqd-archive-modal-heading">
            <div class="eqd-archive-modal-kicker">${esc(kickerLabel)} · ${esc(text(group.partName) || text(group.partTag))}</div>
            <h2 id="eqd-archive-modal-title">${esc(mechanism.name)}</h2>
            <div class="eqd-archive-modal-sub">${esc(subtitle)}</div>
            ${standardName && standardName !== codeText ? `<div class="eqd-archive-modal-std">${esc(standardName)}</div>` : ''}
          </div>
          <button type="button" class="eqd-archive-modal-close" data-action="archive-modal-close" aria-label="关闭机理档案弹窗">×</button>
        </div>
        <div class="eqd-archive-modal-badges">
          <span class="eqd-chip eqd-chip-${mechanismStateTone(mechanism)}">${esc(mechanismStateLabel(mechanism))}</span>
          ${evLabel ? `<span class="eqd-archive-evidence-badge">${esc(evLabel)}</span>` : ''}
          ${csLabel ? `<span class="eqd-archive-evidence-badge is-muted">${esc(csLabel)}</span>` : ''}
          <span class="eqd-archive-modal-morph">损伤形态：${esc(mechanism.morphology || '待接入')}</span>
        </div>
        <div class="eqd-archive-modal-dates">
          <span>下次任务计划 待接入</span><span>控制日期 待接入</span><span>最近闭环 待接入</span>
        </div>
      </header>
      <div class="eqd-archive-modal-tabs" role="tablist" aria-label="机理档案子页签">
        ${MODAL_TABS.map(tab => {
          const active = tab.id === activeTab;
          return `<button type="button" role="tab" id="eqd-archive-tab-${tab.id}" aria-controls="eqd-archive-pane-${tab.id}" class="eqd-archive-modal-tab${active ? ' is-active' : ''}" data-action="archive-modal-tab" data-tab="${tab.id}" aria-selected="${active}">${icon(tab.icon)}<span>${esc(tab.label)}</span></button>`;
        }).join('')}
      </div>
      <div class="eqd-archive-modal-body" role="tabpanel" id="eqd-archive-pane-${activeTab}" aria-labelledby="eqd-archive-tab-${activeTab}" tabindex="0">
        ${pane}
      </div>
      <footer class="eqd-archive-modal-foot">
        <span class="eqd-archive-foot-readonly">人工核认可写 · 手动新建测厚任务已接入</span>
        <button type="button" class="eqd-btn" data-action="archive-modal-close">关闭</button>
      </footer>
    </div>
  </div>`;
}

function renderMechanismArchive(ctx = {}) {
  const e = ctx.e || {};
  const view = ensureArchiveView(e.id || null);
  const model = ctx.model || {};
  const groups = list(model.groups);
  const filteredGroups = filterArchiveGroups(groups, view.query);
  let modalHtml = '';
  if (view.modal && typeof view.modal === 'object') {
    const found = findArchiveMechanism(groups, view.modal.partTag, view.modal.mechanism);
    if (found) modalHtml = renderArchiveModal({ ctx, group: found.group, mechanism: found.mechanism, view, bucket: found.bucket });
    else {
      view.modal = null;
      view.modalTab = DEFAULT_MODAL_TAB;
      view.taskForm = null;
    }
  }
  return `${renderArchiveBoard({ ctx, view, model, filteredGroups })}${modalHtml}`;
}

/* ---------- 本地只读交互 ---------- */

let archiveFocusRequest = null;
let archiveModalOpener = null;
let archiveComposing = false;
const MODAL_FOCUSABLE_SELECTOR = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusElementQuietly(el) {
  if (!el || typeof el.focus !== 'function') return false;
  try { el.focus({ preventScroll: true }); } catch { try { el.focus(); } catch { return false; } }
  return true;
}

function applyArchiveFocusRequest() {
  const request = archiveFocusRequest;
  archiveFocusRequest = null;
  if (!request || typeof document === 'undefined' || typeof document.querySelector !== 'function') return false;
  if (request.type === 'search') {
    const input = document.querySelector('[data-archive-search]');
    if (!input) return false;
    const focused = focusElementQuietly(input);
    const pos = request.caret == null ? String(input.value == null ? '' : input.value).length : Math.max(0, Number(request.caret) || 0);
    if (typeof input.setSelectionRange === 'function') input.setSelectionRange(pos, pos);
    return focused;
  }
  if (request.type === 'task-desc' || request.type === 'task-open') {
    const id = request.type === 'task-desc' ? 'eqd-archive-task-desc' : 'eqd-archive-task-open';
    const el = typeof document.getElementById === 'function' ? document.getElementById(id) : null;
    return focusElementQuietly(el);
  }
  let el = null;
  if (request.type === 'dialog') {
    el = document.querySelector('.eqd-archive-modal');
  } else if (request.type === 'tab') {
    el = document.querySelector(`.eqd-archive-modal-tab[data-tab="${request.tab}"]`);
  } else if (request.type === 'group') {
    const rows = typeof document.querySelectorAll === 'function'
      ? Array.from(document.querySelectorAll('[data-action="archive-toggle"]'))
      : [];
    el = rows.find(row => row && row.dataset && row.dataset.group === request.group) || null;
  } else if (request.type === 'row') {
    const rows = typeof document.querySelectorAll === 'function'
      ? Array.from(document.querySelectorAll('[data-action="archive-open-mechanism"]'))
      : [];
    el = rows.find(row => row && row.dataset
      && row.dataset.part === request.partTag && row.dataset.mechanism === request.mechanism) || null;
  }
  return focusElementQuietly(el);
}

function getArchiveModalFocusState() {
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return { modal: null, items: [] };
  const modal = document.querySelector('.eqd-archive-modal');
  if (!modal) return { modal: null, items: [] };
  let items = [];
  if (typeof modal.querySelectorAll === 'function') {
    items = Array.from(modal.querySelectorAll(MODAL_FOCUSABLE_SELECTOR));
  }
  items = items.filter(el => el && typeof el.focus === 'function'
    && !(typeof el.hasAttribute === 'function' && (el.hasAttribute('disabled') || el.hasAttribute('inert'))));
  return { modal, items };
}

function closeArchiveModal(view) {
  const opener = archiveModalOpener || (view.modal && typeof view.modal === 'object'
    ? { partTag: view.modal.partTag, mechanism: view.modal.mechanism }
    : null);
  archiveModalOpener = null;
  view.modal = null;
  view.modalTab = DEFAULT_MODAL_TAB;
  view.taskForm = null;
  archiveFocusRequest = opener ? { type: 'row', partTag: opener.partTag, mechanism: opener.mechanism } : null;
  rerenderArchive();
}

function rerenderArchive({ resetModalScroll = false } = {}) {
  const scrollY = typeof window !== 'undefined' && Number.isFinite(window.scrollY) ? window.scrollY : 0;
  const oldBody = typeof document !== 'undefined' && document.querySelector ? document.querySelector('.eqd-archive-modal-body') : null;
  const modalScroll = oldBody && Number.isFinite(oldBody.scrollTop) ? oldBody.scrollTop : 0;
  render();
  if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') window.scrollTo(0, scrollY);
  const newBody = typeof document !== 'undefined' && document.querySelector ? document.querySelector('.eqd-archive-modal-body') : null;
  if (newBody) newBody.scrollTop = resetModalScroll ? 0 : modalScroll;
  applyArchiveFocusRequest();
}

function isBackdropTarget(target) {
  if (!target) return false;
  if (typeof target.matches === 'function' && target.matches('[data-archive-backdrop]')) return true;
  return Boolean(target.dataset && Object.prototype.hasOwnProperty.call(target.dataset, 'archiveBackdrop'));
}

const archiveAdjudicating = new Set();
const archiveTaskSubmitting = new Set();

function setArchiveAdjudicationBusy(el, busy) {
  if (!el) return;
  try { el.disabled = Boolean(busy); } catch { /* 测试/非真实 DOM 可忽略 */ }
  if (typeof el.setAttribute === 'function') {
    el.setAttribute('aria-disabled', busy ? 'true' : 'false');
  }
}

function setArchiveTaskBusy(el, busy) {
  if (!el) return;
  try { el.disabled = Boolean(busy); } catch { /* 测试/非真实 DOM 可忽略 */ }
  if (typeof el.setAttribute === 'function') {
    el.setAttribute('aria-disabled', busy ? 'true' : 'false');
  }
  try { el.textContent = busy ? '创建中…' : '创建任务'; } catch { /* 测试/非真实 DOM 可忽略 */ }
}

async function submitArchiveTask(el) {
  const view = ensureArchiveView();
  const dataset = (el && el.dataset) || {};
  const form = view.taskForm && typeof view.taskForm === 'object' ? view.taskForm : null;
  const datasetPart = text(dataset.part);
  const datasetMechanism = text(dataset.mechanism);
  const unitId = text(dataset.unit);
  const assetId = text(dataset.asset);
  const submittingKey = `${assetId}\u0000${unitId}\u0000${text((form && form.mechanism) || datasetMechanism)}`;
  // 防重入覆盖 POST → hydrate → toast：即使成功先清 taskForm，hydrate 周期内 stale click 仍返回 busy。
  if (archiveTaskSubmitting.has(submittingKey)) return { ok: false, busy: true };
  const invalidContext = () => {
    toast('当前上下文已变化，请关闭表单后重试', 'warn');
    return { ok: false, validation: true };
  };
  if (!form || !text(form.partTag) || !text(form.mechanism)
    || datasetPart !== text(form.partTag) || datasetMechanism !== text(form.mechanism)
    || !assetId || !unitId || unitId !== text(form.partTag)) return invalidContext();
  let allowedLoops;
  try {
    allowedLoops = JSON.parse(String(dataset.loops == null ? '' : dataset.loops));
  } catch {
    return invalidContext();
  }
  if (!Array.isArray(allowedLoops)) return invalidContext();
  allowedLoops = Array.from(new Set(allowedLoops.map(value => text(value)).filter(Boolean)));
  if (!allowedLoops.length) return invalidContext();
  const fieldValue = id => {
    const node = typeof document.getElementById === 'function' ? document.getElementById(id) : null;
    return text(node && node.value);
  };
  const desc = fieldValue('eqd-archive-task-desc');
  if (!desc) { toast('请填写检验任务说明', 'warn'); return { ok: false, validation: true }; }
  const method = fieldValue('eqd-archive-task-method');
  if (!method) { toast('请选择有效的无损检测方法', 'warn'); return { ok: false, validation: true }; }
  const dueDate = fieldValue('eqd-archive-task-due');
  if (!isIsoCalendarDate(dueDate)) { toast('请选择真实存在的合法到期日期（YYYY-MM-DD）', 'warn'); return { ok: false, validation: true }; }
  const status = fieldValue('eqd-archive-task-status');
  if (status !== '待确认' && status !== '在期') { toast('请选择合法的初始状态', 'warn'); return { ok: false, validation: true }; }
  const loopId = fieldValue('eqd-archive-task-loop');
  if (!loopId || !allowedLoops.includes(loopId)) { toast('请选择所属腐蚀回路', 'warn'); return { ok: false, validation: true }; }

  archiveTaskSubmitting.add(submittingKey);
  setArchiveTaskBusy(el, true);
  try {
    let res;
    let data;
    try {
      res = await fetch(`/api/loops/${encodeURIComponent(loopId)}/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dm: text(form.mechanism), method, conditionUnitIds: [unitId], desc, dueDate, status
        })
      });
      data = await res.json().catch(() => ({}));
    } catch {
      toast('创建任务失败，请检查服务连接后重试；请先刷新确认任务未被创建再重试', 'warn');
      return { ok: false, network: true };
    }
    if (!res.ok) {
      const detail = errorDetail(data && data.detail, '创建任务失败');
      const prompt = res.status >= 500 ? '；请先刷新确认任务未被创建再重试' : '';
      toast(`${detail}${prompt}`, 'warn');
      return { ok: false, status: res.status, detail };
    }
    const taskId = text(data && data.task && data.task.id);
    const taskStatus = text(data && data.task && data.task.status) || status;
    view.taskForm = null;
    let hydrated = false;
    try {
      hydrated = await hydrateWorkspace(true);
    } catch {
      hydrated = false;
    }
    if (!hydrated) {
      try { rerenderArchive(); } catch { /* 渲染环境不可用时仍保留已创建事实 */ }
      toast(`任务已创建（${taskId || '新任务'}），但页面刷新失败，请手动刷新`, 'warn');
      return { ok: true, hydrated: false, taskId, status: taskStatus };
    }
    const createdMessage = taskId ? `测厚任务 ${taskId} 已创建` : '测厚任务已创建';
    toast(`${createdMessage}（${taskStatus}）`);
    return { ok: true, hydrated: true, taskId, status: taskStatus };
  } finally {
    archiveTaskSubmitting.delete(submittingKey);
    setArchiveTaskBusy(el, false);
  }
}

async function submitArchiveAdjudication(el) {
  const view = ensureArchiveView();
  const dataset = (el && el.dataset) || {};
  const assetId = text(dataset.asset || (view.modal && view.modal.assetId));
  const componentId = text(dataset.component || (view.modal && view.modal.partTag));
  const code = text(dataset.code);
  const statusEl = document.getElementById('eqd-archive-adjudication-status');
  const reasonEl = document.getElementById('eqd-archive-adjudication-reason');
  const status = text(statusEl && statusEl.value);
  const reason = text(reasonEl && reasonEl.value);
  if (!MECHANISM_ADJUDICATION_OPTIONS.some(option => option.value === status)) {
    toast('请选择核认状态', 'warn');
    return { ok: false, validation: true };
  }
  if (!reason) {
    toast('请填写核认理由（必填）', 'warn');
    return { ok: false, validation: true };
  }
  if (!assetId || !componentId || !code) {
    toast('无法定位人工核认目标，请刷新后重试', 'warn');
    return { ok: false, validation: true };
  }
  const key = `${assetId}\u0000${componentId}\u0000${code}`;
  if (archiveAdjudicating.has(key)) return { ok: false, busy: true };
  archiveAdjudicating.add(key);
  setArchiveAdjudicationBusy(el, true);
  const name = text(view.modal && view.modal.mechanism);
  try {
    let res;
    let data;
    try {
      res = await fetch(`/api/equipment/${encodeURIComponent(assetId)}/components/${encodeURIComponent(componentId)}/mechanisms/${encodeURIComponent(code)}/adjudicate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, reason })
      });
      data = await res.json().catch(() => ({}));
    } catch {
      toast('人工核认失败，请检查服务连接后重试', 'warn');
      return { ok: false, network: true };
    }
    if (!res.ok) {
      const detail = errorDetail(data && data.detail, '人工核认保存失败');
      toast(detail, 'warn');
      return { ok: false, status: res.status, detail };
    }
    const feedback = adjudicationFeedback(data, { code, name, status });
    let hydrated = false;
    try {
      hydrated = await hydrateWorkspace(true);
    } catch {
      hydrated = false;
    }
    if (!hydrated) {
      try { rerenderArchive(); } catch { /* 渲染环境不可用时仍保留已保存结果提示 */ }
      toast(`${feedback.message}；若状态未更新请刷新`, 'warn');
      return { ok: true, hydrated: false, status };
    }
    toast(feedback.message, feedback.tone);
    return { ok: true, hydrated: true, status };
  } finally {
    // 防重入覆盖整个周期（含 hydrate、失败 fallback 与 toast）；只有完整操作结束才释放。
    archiveAdjudicating.delete(key);
    setArchiveAdjudicationBusy(el, false);
  }
}

function handleArchiveClick(event) {
  const target = event && event.target;
  if (!target) return false;
  const view = ensureArchiveView();
  if (isBackdropTarget(target)) {
    if (!view.modal) return false;
    closeArchiveModal(view);
    return true;
  }
  if (typeof target.closest !== 'function') return false;
  const el = target.closest('[data-action]');
  if (!el || !el.dataset) return false;
  const action = el.dataset.action;
  if (action === 'archive-adjudicate-submit') {
    submitArchiveAdjudication(el);
    return true;
  }
  if (action === 'archive-task-open') {
    const partTag = text(el.dataset.part);
    const mechanism = text(el.dataset.mechanism);
    if (!partTag || !mechanism) return false;
    view.modalTab = 'tasks';
    view.taskForm = { partTag, mechanism };
    archiveFocusRequest = { type: 'task-desc' };
    rerenderArchive();
    return true;
  }
  if (action === 'archive-task-cancel') {
    view.taskForm = null;
    archiveFocusRequest = { type: 'task-open' };
    rerenderArchive();
    return true;
  }
  if (action === 'archive-task-submit') {
    submitArchiveTask(el);
    return true;
  }
  if (action === 'archive-toggle') {
    const groupKey = el.dataset.group;
    if (!groupKey) return false;
    view.collapsed = view.collapsed && typeof view.collapsed === 'object' ? view.collapsed : {};
    view.collapsed[groupKey] = !view.collapsed[groupKey];
    archiveFocusRequest = { type: 'group', group: groupKey };
    rerenderArchive();
    return true;
  }
  if (action === 'archive-open-mechanism') {
    const partTag = text(el.dataset.part);
    const mechanism = text(el.dataset.mechanism);
    if (!partTag || !mechanism) return false;
    archiveModalOpener = { partTag, mechanism };
    view.taskForm = null;
    view.modal = { partTag, mechanism };
    view.modalTab = DEFAULT_MODAL_TAB;
    archiveFocusRequest = { type: 'dialog' };
    rerenderArchive({ resetModalScroll: true });
    return true;
  }
  if (action === 'archive-modal-close') {
    if (!view.modal) return false;
    closeArchiveModal(view);
    return true;
  }
  if (action === 'archive-modal-tab') {
    const tab = el.dataset.tab;
    if (!view.modal || !MODAL_TAB_IDS.includes(tab)) return false;
    if (tab !== 'tasks') view.taskForm = null;
    view.modalTab = tab;
    archiveFocusRequest = { type: 'tab', tab };
    rerenderArchive();
    return true;
  }
  if (action === 'archive-run-recognition') {
    const equipmentId = text(el.dataset.equipment);
    if (!equipmentId) return false;
    view.taskForm = null;
    runEquipmentRecognition(equipmentId);
    return true;
  }
  return false;
}

function isArchiveSearchTarget(target) {
  if (!target) return false;
  if (typeof target.matches === 'function' && target.matches('[data-archive-search]')) return true;
  return Boolean(target.dataset && Object.prototype.hasOwnProperty.call(target.dataset, 'archiveSearch') && !target.dataset.action);
}

function handleArchiveInput(event) {
  const target = event && event.target;
  if (!isArchiveSearchTarget(target)) return false;
  if (archiveComposing || (event && event.isComposing)) return true;
  const view = ensureArchiveView();
  view.query = target.value == null ? '' : String(target.value);
  const caret = target.selectionStart == null ? view.query.length : target.selectionStart;
  archiveFocusRequest = { type: 'search', caret };
  rerenderArchive();
  return true;
}

function handleArchiveCompositionStart(event) {
  const target = event && event.target;
  if (!isArchiveSearchTarget(target)) return false;
  archiveComposing = true;
  return true;
}

function handleArchiveCompositionEnd(event) {
  const target = event && event.target;
  if (!isArchiveSearchTarget(target)) return false;
  archiveComposing = false;
  const view = ensureArchiveView();
  const value = target.value == null ? '' : String(target.value);
  view.query = value;
  const caret = target.selectionStart == null ? value.length : target.selectionStart;
  archiveFocusRequest = { type: 'search', caret };
  rerenderArchive();
  return true;
}

function handleArchiveKeydown(event) {
  if (!event) return false;
  const view = ensureArchiveView();
  if (event.key === 'Tab') {
    const { modal, items } = getArchiveModalFocusState();
    if (!modal) return false;
    if (typeof event.preventDefault === 'function') event.preventDefault();
    if (!items.length) {
      focusElementQuietly(modal);
      return true;
    }
    const current = typeof document !== 'undefined' ? document.activeElement : null;
    const currentIndex = items.indexOf(current);
    let nextIndex;
    if (currentIndex === -1) nextIndex = event.shiftKey ? items.length - 1 : 0;
    else nextIndex = (currentIndex + (event.shiftKey ? -1 : 1) + items.length) % items.length;
    focusElementQuietly(items[nextIndex]);
    return true;
  }
  if (event.key === 'Escape' || event.key === 'Esc') {
    if (!view.modal) return false;
    const mounted = typeof document !== 'undefined' && typeof document.querySelector === 'function'
      && document.querySelector('.eqd-archive-modal');
    if (!mounted) return false;
    if (typeof event.preventDefault === 'function') event.preventDefault();
    closeArchiveModal(view);
    return true;
  }
  if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return false;
  const target = event.target;
  if (!target || typeof target.closest !== 'function') return false;
  const el = target.closest('[data-action]');
  if (!el || !el.dataset) return false;
  if (el.dataset.action !== 'archive-toggle' && el.dataset.action !== 'archive-open-mechanism') return false;
  const tagName = String(el.tagName || '').toUpperCase();
  if (tagName === 'BUTTON' || tagName === 'A' || tagName === 'INPUT') return false;
  if (typeof event.preventDefault === 'function') event.preventDefault();
  return handleArchiveClick({ target });
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', handleArchiveClick);
  document.addEventListener('input', handleArchiveInput);
  document.addEventListener('compositionstart', handleArchiveCompositionStart);
  document.addEventListener('compositionend', handleArchiveCompositionEnd);
  document.addEventListener('keydown', handleArchiveKeydown);
}

export {
  renderMechanismArchive,
  renderArchiveModal,
  renderQuantPane,
  renderReviewPane,
  renderTasksPane,
  renderIowPane,
  renderTimelinePane,
  ensureArchiveView,
  syncArchiveEquipment,
  clearArchiveModal,
  closeArchiveModal,
  handleArchiveClick,
  handleArchiveInput,
  handleArchiveCompositionStart,
  handleArchiveCompositionEnd,
  handleArchiveKeydown,
  submitArchiveAdjudication,
  archiveTaskCreationState,
  submitArchiveTask,
  archiveRecognitionAvailability,
  archiveRecognitionButtonHTML,
  runEquipmentRecognition
};
