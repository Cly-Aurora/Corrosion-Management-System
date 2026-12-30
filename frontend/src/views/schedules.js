/* schedules —— 顶栏「检验计划」统一视图（测厚长期任务 + 数据核实任务，与回路、设备、部件共享同一批检验任务） */
import { ui } from '../core/store.js';
import DB from '../data/db.js';
import { render, registerRoutes } from '../core/router.js';
import { esc, statusChip, crumbs, pageHead } from '../core/ui.js';
import {
  allTasks,
  computeTaskCounts,
  confirmTask,
  closeTask,
  editTaskDueDate,
  dismissTask
} from '../core/tasks.js';
import { triggerCellHTML } from './shared.js';
import {
  taskTypeOf,
  isDataVerificationTask,
  taskTypeTone,
  taskMethodLabel,
  taskActionLabel,
  taskStatusLabel,
  taskLatestReturnInfo,
  latestReturnSummaryText,
  taskTargetLabel
} from '../core/task-state.js';

function viewSchedulesPage() {
  const tasks = allTasks();
  const counts = computeTaskCounts(tasks);
  const f = ui.schedFilter || '全部';
  const q = (ui.schedQuery || '').trim().toLowerCase();

  const rowsData = tasks.filter(t => {
    if (f !== '全部' && t.status !== f) return false;
    if (q) {
      const evidenceText = (t.triggerEvidence || []).map(e => e.summary || e.type || '').join(' ');
      const hay = `${t.id} ${taskTypeOf(t)} ${t.dm} ${t.desc} ${t.method || ''} ${taskMethodLabel(t)} ${t.triggerType || ''} ${evidenceText} ${(t.assetIds || []).join(' ')} ${(t.componentTags || []).join(' ')} ${(t.conditionUnitIds || []).join(' ')} ${latestReturnSummaryText(t)}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const pills = [
    { k: '全部', label: `全部 (${counts.total})` },
    { k: '超期', label: `超期 (${counts.overdue})` },
    { k: '待确认', label: `待确认 (${counts.pendingConfirm})` },
    { k: '在期', label: `待执行·在期 (${counts.inTime})` },
    { k: '已闭环', label: `已闭环 (${counts.closed})` },
    { k: '已驳回', label: `已驳回 (${counts.dismissed || 0})` }
  ];

  const rows = rowsData.map(t => {
    const isDV = isDataVerificationTask(t);
    const type = taskTypeOf(t);
    const dt = t.status === '已闭环' ? (t.doneDate || t.dueDate) : t.dueDate;
    const assetsHtml = (t.assetIds || []).map(aid =>
      `<span class="lnk" data-action="go" data-hash="#/equipment/${esc(aid)}">${esc(aid)}</span>`
    ).join('、') || '—';
    const unitTags = Array.isArray(t.componentTags) && t.componentTags.length
      ? t.componentTags
      : (Array.isArray(t.conditionUnitIds) ? t.conditionUnitIds : []);
    const targetLabel = taskTargetLabel(t, Array.isArray(DB.equipment) ? DB.equipment : []) || unitTags.join('、') || '—';
    const latestInfo = taskLatestReturnInfo(t);
    const summary = latestReturnSummaryText(t);
    const dueHistory = Array.isArray(t.dueDateHistory) && t.dueDateHistory.length
      ? t.dueDateHistory[t.dueDateHistory.length - 1] : null;
    const historyHtml = dueHistory
      ? `<div class="cell-sub" data-latest-history>最近改期：${esc(dueHistory.from || '—')} → ${esc(dueHistory.to || '—')} · ${esc(dueHistory.source || '—')}${dueHistory.changedBy ? ` · ${esc(dueHistory.changedBy)}` : ''}</div>`
      : '';
    let latestHtml = '';
    if (summary && !(isDV && t.status === '已闭环')) {
      if (latestInfo && latestInfo.kind === 'return') {
        const bits = [];
        bits.push(latestInfo.ech ? `最近回传 <a class="lnk" data-action="go" data-hash="#/ech/${esc(latestInfo.ech)}">${esc(latestInfo.ech)}</a>` : '最近回传');
        if (latestInfo.measuredThickness != null) bits.push(`${esc(latestInfo.measuredThickness)} mm`);
        if (latestInfo.currentRate != null) bits.push(`速率 ${esc(latestInfo.currentRate)} mm/年`);
        if (latestInfo.doneDate) bits.push(esc(latestInfo.doneDate));
        if (latestInfo.thicknessSource) bits.push(`来源：${esc(latestInfo.thicknessSource)}`);
        latestHtml = `<div class="cell-sub" data-latest-return>${bits.join(' · ')}</div>`;
      } else {
        latestHtml = `<div class="cell-sub" data-latest-return>${latestInfo && latestInfo.ech ? `最近回传 <a class="lnk" data-action="go" data-hash="#/ech/${esc(latestInfo.ech)}">${esc(latestInfo.ech)}</a>` : esc(summary)}</div>`;
      }
    }
    const op = t.status === '待确认'
          ? `<div class="row-actions"><button class="btn sm primary" data-action="sched-confirm" data-id="${esc(t.id)}">确认任务</button><button class="btn sm danger" data-action="sched-dismiss" data-id="${esc(t.id)}" data-loop="${esc(t.loopId || 'C005')}">驳回（误报）</button><button class="btn sm" data-action="sched-due-date" data-id="${esc(t.id)}" data-loop="${esc(t.loopId || 'C005')}">${isDV ? '修改日期' : '调整计划'}</button></div>`
      : (t.status === '在期' || t.status === '超期')
        ? `<button class="btn sm" data-action="sched-close" data-id="${esc(t.id)}" data-loop="${esc(t.loopId || 'C005')}">${esc(taskActionLabel(t))}</button>`
        : t.status === '已驳回'
          ? '<span class="muted">已归档</span>'
          : isDV
            ? `<span class="small">${esc(summary || '已核实')}</span>`
            : (t.ech ? `<span class="lnk" data-action="go" data-hash="#/ech/${esc(t.ech)}">${esc(t.ech)}</span>` : '已归档');
    return `<tr data-task-id="${esc(t.id)}" data-task-type="${esc(type)}">
      <td><b>${esc(t.id)}</b>${latestInfo && isDV && latestInfo.doneDate && t.status === '已闭环' ? `<div class="cell-sub">核实完成 ${esc(latestInfo.doneDate)}</div>` : ''}</td>
      <td><span class="chip ${taskTypeTone(t)}">${esc(type)}</span></td>
      <td><span class="lnk" data-action="go" data-hash="#/loop/${esc(t.loopId || 'C005')}">${esc(t.loopId || 'C005')}</span></td>
      <td><div class="cell-main">${assetsHtml}</div><div class="cell-sub" data-task-target-surface>${esc(targetLabel)}</div></td>
      <td><b>${esc(t.dm)}</b></td>
      <td>${triggerCellHTML(t)}</td>
      <td>${esc(t.desc || '—')}</td>
      <td>${esc(taskMethodLabel(t))}</td>
      <td>${esc(dt || '—')}${historyHtml}${latestHtml}</td>
      <td>${statusChip(taskStatusLabel(t.status))}</td>
      <td class="actions sticky-col">${op}</td>
    </tr>`;
  }).join('');

  return `${pageHead('检验计划', { close: false, extra: `<button class="btn primary" data-action="modal" data-modal="addTask" data-loop="C005">＋ 新建检验任务</button><button class="btn" data-action="go" data-hash="#/loops">查看腐蚀回路</button>` })}
  <div class="pad">
    <div class="asset-toolbar">
      <div class="pilltabs">
        ${pills.map(p => `<a class="${f === p.k ? 'on' : ''}" data-action="sched-filter" data-filter="${esc(p.k)}">${esc(p.label)}</a>`).join('')}
      </div>
      <div class="asset-search">
        <input id="sched-search-input" placeholder="搜索任务编号、类型、机理、设备或部件…" value="${esc(ui.schedQuery || '')}">
        <span class="mag">⌕</span>
      </div>
      <span class="right small">数据与腐蚀回路 / 设备 / 部件实时联通 · 显示 ${rowsData.length} / ${counts.total} 条</span>
    </div>
    <div class="gridwrap" style="border-top:1px solid var(--line);border-radius:0 0 3px 3px">
      <div class="grid-scroll">
        <table class="grid sched-grid">
          <colgroup><col style="width:112px"><col style="width:108px"><col style="width:82px"><col style="width:160px"><col style="width:108px"><col style="width:260px"><col style="width:224px"><col style="width:130px"><col style="width:160px"><col style="width:120px"><col style="width:170px"></colgroup>
          <thead><tr>
            <th>任务编号</th><th>任务类型</th><th>所属回路</th><th>关联设备 / 部件</th><th>所属损伤机理</th><th>触发来源与依据</th>
            <th>检验任务说明</th><th>无损检测 / 核实目标</th><th>到期 / 完成日期</th><th>状态</th><th class="sticky-col">结果 / 操作</th>
          </tr></thead>
          <tbody>${rows || '<tr><td colspan="11" class="empty">没有符合条件的检验计划</td></tr>'}</tbody>
        </table>
      </div>
      <div class="gridfoot"><span>一条检验任务归属一个腐蚀减薄机理 · 测厚任务长期回传不关闭，数据核实任务回传后闭环 · 共 ${rowsData.length} 条</span><span class="pager"><b>25</b> ▾</span></div>
    </div>
  </div>`;
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
  if (a === 'sched-filter') { ui.schedFilter = el.dataset.filter; render(); }
  else if (a === 'sched-confirm') { confirmTask(el.dataset.id); }
  else if (a === 'sched-close') { closeTask(el.dataset.id, el.dataset.loop); }
  else if (a === 'sched-due-date') { editTaskDueDate(el.dataset.id, el.dataset.loop); }
  else if (a === 'sched-dismiss') { dismissTask(el.dataset.id, el.dataset.loop); }
});

document.addEventListener('input', e => {
  if (e.target.id === 'sched-search-input') {
    const pos = e.target.selectionStart;
    ui.schedQuery = e.target.value;
    render();
    const inp = document.getElementById('sched-search-input');
    if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
  }
});

registerRoutes({
  schedules: () => viewSchedulesPage()
});

export { viewSchedulesPage };
