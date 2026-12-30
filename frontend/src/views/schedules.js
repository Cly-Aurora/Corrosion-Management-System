/* schedules —— 模块 7「检验计划与排期审计」（三页签 + 右侧 eCH 回传抽屉，与回路/设备/部件共享同一批实时检验任务） */
import { ui } from '../core/store.js';
import DB from '../data/db.js';
import { render, registerRoutes } from '../core/router.js';
import { esc, statusChip, toast } from '../core/ui.js';
import { hydrateWorkspace } from '../core/sync.js';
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
import {
  ALERT_SOURCES,
  ALERT_SOURCE_MAP,
  getScopedLoops,
  buildIowAlertsAndAudit,
  buildEffectiveCoverageGaps,
  buildReviewBacklog
} from '../core/corrosion-alerts.js';

function schedState() {
  if (!ui.schedulesView || typeof ui.schedulesView !== 'object') {
    ui.schedulesView = {
      scope: 'ALL',
      activeTab: 'tasks',
      typeFilter: '全部类型',
      auditFilter: '全部',
      auditQuery: '',
      drawerTaskId: null,
      echSource: '全部来源',
      echQuery: '',
      expandedEchId: null
    };
  }
  return ui.schedulesView;
}

function isIowAuditSource(source) {
  return String(source || '').includes('IOW');
}

function renderKpiStrip(st, counts, effGaps, auditRows, thkCount, dvCount) {
  const overdue = counts.overdue || 0;
  const pending = counts.pendingConfirm || 0;
  const urgent = overdue + pending;
  const gapCount = effGaps.length;
  const gapUncov = effGaps.filter(g => g.gapStatus === '未覆盖').length;
  const iowAuditCount = auditRows.filter(a => isIowAuditSource(a.source)).length;
  const manualAuditCount = auditRows.length - iowAuditCount;
  const curFilter = ui.schedFilter || '全部';

  const kpis = [
    {
      key: 'urgent',
      tone: overdue > 0 ? 'tone-red' : (pending > 0 ? 'tone-amber' : 'comp-kpi-green'),
      active: st.activeTab === 'tasks' && (curFilter === '超期' || curFilter === '待确认'),
      dot: overdue > 0 ? 'red' : (pending > 0 ? 'amber' : 'green'),
      label: '超期 / 待确认任务',
      value: String(urgent),
      unit: '条',
      sub: `超期 ${overdue} · 待确认 ${pending}`,
      drill: urgent > 0 ? '去处理 →' : '查看全部 →'
    },
    {
      key: 'intime',
      tone: 'tone-blue',
      active: st.activeTab === 'tasks' && curFilter === '在期',
      dot: 'blue',
      label: '待执行（在期）任务',
      value: String(counts.inTime || 0),
      unit: '条',
      sub: `已闭环 ${counts.closed || 0} · 测厚 ${thkCount} · 核实 ${dvCount}`,
      drill: '筛选在期 →'
    },
    {
      key: 'gaps',
      tone: gapUncov > 0 ? 'tone-red' : (gapCount > 0 ? 'tone-amber' : 'comp-kpi-green'),
      active: st.activeTab === 'gaps',
      dot: gapUncov > 0 ? 'red' : (gapCount > 0 ? 'amber' : 'green'),
      label: '生效机理覆盖缺口',
      value: String(gapCount),
      unit: '项',
      sub: gapCount ? `未覆盖 ${gapUncov} 项` : '已裁定生效机理 0 缺口',
      drill: '排查缺口 →'
    },
    {
      key: 'audit',
      tone: 'tone-blue',
      active: st.activeTab === 'audit',
      dot: iowAuditCount > 0 ? 'amber' : 'grey',
      label: '改期与提前期审计',
      value: String(auditRows.length),
      unit: '条',
      sub: `IOW 提前 ${iowAuditCount} · 人工调整 ${manualAuditCount}`,
      drill: '查看流水 →'
    }
  ];

  return `<section class="cmf-kpi-strip" aria-label="检验计划核心指标">
    ${kpis.map(k => `<div class="cmf-kpi ${k.tone}${k.active ? ' is-active' : ''}" data-action="sched-kpi" data-kpi="${k.key}">
      <div class="cmf-kpi-lab"><span class="dot ${k.dot}"></span>${esc(k.label)}</div>
      <div class="cmf-kpi-val-row"><span class="cmf-kpi-val">${esc(k.value)}</span><span class="cmf-kpi-unit">${esc(k.unit)}</span></div>
      <div class="cmf-kpi-foot"><span class="cmf-kpi-sub">${esc(k.sub)}</span><span class="cmf-kpi-drill">${esc(k.drill)}</span></div>
    </div>`).join('')}
  </section>`;
}

function renderTasksTab(st, tasks, counts, defaultLoop) {
  const f = ui.schedFilter || '全部';
  const typeFilter = st.typeFilter || '全部类型';
  const q = (ui.schedQuery || '').trim().toLowerCase();
  const equipmentList = Array.isArray(DB.equipment) ? DB.equipment : [];

  const rowsData = tasks.filter(t => {
    if (f !== '全部' && t.status !== f) return false;
    const type = taskTypeOf(t);
    if (typeFilter !== '全部类型' && type !== typeFilter) return false;
    if (q) {
      const evidenceText = (t.triggerEvidence || []).map(e => e.summary || e.type || '').join(' ');
      const hay = `${t.id} ${type} ${t.dm} ${t.desc} ${t.method || ''} ${taskMethodLabel(t)} ${t.triggerType || ''} ${evidenceText} ${(t.assetIds || []).join(' ')} ${(t.componentTags || []).join(' ')} ${(t.conditionUnitIds || []).join(' ')} ${latestReturnSummaryText(t)}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const statuses = [
    { k: '全部', label: '全部', count: counts.total },
    { k: '超期', label: '超期', count: counts.overdue },
    { k: '待确认', label: '待确认', count: counts.pendingConfirm },
    { k: '在期', label: '待执行·在期', count: counts.inTime },
    { k: '已闭环', label: '已闭环', count: counts.closed },
    { k: '已驳回', label: '已驳回', count: counts.dismissed || 0 }
  ];

  const toolbar = `<div class="comp-toolbar">
    ${statuses.map(p => `<button type="button" class="comp-pill-btn${f === p.k ? ' active' : ''}" data-action="sched-filter" data-filter="${esc(p.k)}">${esc(p.label)}<span class="comp-pill-cnt">${p.count}</span></button>`).join('')}
    <span class="comp-sep"></span>
    <span class="comp-toolbar-label">类型</span>
    ${['全部类型', '测厚任务', '数据核实任务'].map(tp => `<button type="button" class="comp-pill-btn${typeFilter === tp ? ' active' : ''}" data-action="sched-type-filter" data-value="${esc(tp)}">${esc(tp)}</button>`).join('')}
    ${(f !== '全部' || typeFilter !== '全部类型' || Boolean(q)) ? '<button type="button" class="btn sm" data-action="sched-clear">清空筛选</button>' : ''}
    <div class="comp-spacer"></div>
    <span class="comp-result-hint">显示 ${rowsData.length} / ${counts.total} 条</span>
    <input id="sched-search-input" class="comp-search" type="search" placeholder="搜索任务编号、类型、机理、设备或部件…" value="${esc(ui.schedQuery || '')}">
  </div>`;

  if (!rowsData.length) {
    return `${toolbar}<div class="cmf-empty"><b>没有符合条件的检验计划</b></div>`;
  }

  const rows = rowsData.map(t => {
    const isDV = isDataVerificationTask(t);
    const type = taskTypeOf(t);
    const lid = t.loopId || defaultLoop;
    const rowCls = t.status === '超期'
      ? 'cmf-row-high'
      : t.status === '待确认'
        ? 'cmf-row-warn'
        : t.status === '在期'
          ? 'cmf-row-ok'
          : '';
    const dt = t.status === '已闭环' ? (t.doneDate || t.dueDate) : t.dueDate;
    const assetsHtml = (t.assetIds || []).map(aid =>
      `<span class="lnk" data-action="go" data-hash="#/equipment/${esc(aid)}">${esc(aid)}</span>`
    ).join('、') || '—';
    const unitTags = Array.isArray(t.componentTags) && t.componentTags.length
      ? t.componentTags
      : (Array.isArray(t.conditionUnitIds) ? t.conditionUnitIds : []);
    const targetLabel = taskTargetLabel(t, equipmentList) || unitTags.join('、') || '—';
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

    const echCount = Array.isArray(t.returns) ? t.returns.length : 0;
    const echPill = !isDV && echCount > 0
      ? `<div class="sched-ech-action"><button type="button" class="sched-ech-pill" data-action="sched-ech-open" data-id="${esc(t.id)}">查看 ${echCount} 条 eCH →</button></div>`
      : '';

    const op = t.status === '待确认'
      ? `<div class="row-actions"><button type="button" class="btn sm primary" data-action="sched-confirm" data-id="${esc(t.id)}">确认任务</button><button type="button" class="btn sm danger" data-action="sched-dismiss" data-id="${esc(t.id)}" data-loop="${esc(lid)}">驳回（误报）</button><button type="button" class="btn sm" data-action="sched-due-date" data-id="${esc(t.id)}" data-loop="${esc(lid)}">${isDV ? '修改日期' : '调整计划'}</button></div>`
      : (t.status === '在期' || t.status === '超期')
        ? `<button type="button" class="btn sm ghost-blue" data-action="sched-close" data-id="${esc(t.id)}" data-loop="${esc(lid)}">${esc(taskActionLabel(t))}</button>`
        : t.status === '已驳回'
          ? '<span class="muted">已归档</span>'
          : isDV
            ? `<span class="small">${esc(summary || '已核实')}</span>`
            : (t.ech
              ? `<span class="lnk" data-action="go" data-hash="#/ech/${esc(t.ech)}">${esc(t.ech)}</span>`
              : (echCount > 0
                ? `<button type="button" class="btn sm ghost-blue" data-action="sched-ech-open" data-id="${esc(t.id)}">查看记录 (${echCount})</button>`
                : '已归档'));

    return `<tr data-task-id="${esc(t.id)}" data-task-type="${esc(type)}" class="${rowCls}">
      <td><b>${esc(t.id)}</b>${latestInfo && isDV && latestInfo.doneDate && t.status === '已闭环' ? `<div class="cell-sub">核实完成 ${esc(latestInfo.doneDate)}</div>` : ''}</td>
      <td><span class="chip ${taskTypeTone(t)}">${esc(type)}</span></td>
      <td><span class="lnk" data-action="go" data-hash="#/loop/${esc(lid)}">${esc(lid)}</span></td>
      <td><div class="cell-main">${assetsHtml}</div><div class="cell-sub" data-task-target-surface>${esc(targetLabel)}</div></td>
      <td><b>${esc(t.dm)}</b></td>
      <td>${triggerCellHTML(t)}</td>
      <td>${esc(t.desc || '—')}</td>
      <td>${esc(taskMethodLabel(t))}</td>
      <td><div class="comp-mono">${esc(dt || '—')}</div>${historyHtml}${latestHtml}${echPill}</td>
      <td>${statusChip(taskStatusLabel(t.status))}</td>
      <td class="actions sticky-col">${op}</td>
    </tr>`;
  }).join('');

  return `${toolbar}<div class="cmf-table-wrap">
    <table class="grid sched-table">
      <colgroup><col style="width:120px"><col style="width:108px"><col style="width:76px"><col style="width:162px"><col style="width:118px"><col style="width:248px"><col style="width:214px"><col style="width:128px"><col style="width:176px"><col style="width:116px"><col style="width:184px"></colgroup>
      <thead><tr>
        <th>任务编号</th><th>任务类型</th><th>所属回路</th><th>关联设备 / 部件</th><th>所属损伤机理</th><th>触发来源与依据</th>
        <th>检验任务说明</th><th>无损检测 / 核实目标</th><th>到期 / 完成日期</th><th>状态</th><th class="sticky-col">结果 / 操作</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>`;
}

function renderGapsTab(effGaps, backlog, defaultLoop) {
  const toolbar = `<div class="comp-toolbar">
    <span class="comp-toolbar-label">仅统计已人工裁定为「确定 / 疑似」且当前无在期任务覆盖的生效机理</span>
    <div class="comp-spacer"></div>
    <span class="comp-result-hint">共 ${effGaps.length} 项缺口</span>
  </div>`;

  if (!effGaps.length) {
    const jumpLabel = backlog.recPendingTotal > 0
      ? `去「部件」核认剩余待裁定机理 (${backlog.recPendingTotal} 项) →`
      : `去「部件」核认待排查项 (${backlog.total} 项) →`;
    return `${toolbar}<div class="cmf-empty">
      <b>当前范围内已人工裁定的生效机理均已挂接在期任务（0 项裸奔）</b>
      ${backlog.total > 0
        ? `<div class="cmf-empty-actions"><button type="button" class="btn sm ghost-blue" data-action="go" data-hash="#/components">${esc(jumpLabel)}</button></div>`
        : ''}
    </div>`;
  }

  const body = effGaps.map(g => {
    const isUncov = g.gapStatus === '未覆盖';
    const rowCls = isUncov ? 'cmf-row-high' : 'cmf-row-warn';
    const chipCls = isUncov ? 'red' : 'amber';
    return `<tr class="${rowCls}">
      <td><span class="chip ${chipCls}">${esc(g.gapStatus)}</span></td>
      <td><span class="lnk comp-mono" data-action="go" data-hash="#/equipment/${esc(encodeURIComponent(g.assetId))}">${esc(g.unitLabel)}</span></td>
      <td class="comp-mono">${g.loopId ? `<span class="lnk" data-action="go" data-hash="#/loop/${esc(encodeURIComponent(g.loopId))}">${esc(g.loopId)}</span>` : '—'}</td>
      <td>${g.code ? `<span class="chip blue sm comp-mono">${esc(g.code)}</span> ` : ''}<b>${esc(g.name || g.mechLabel)}</b></td>
      <td><span class="chip blue sm">${esc(g.adjudication)}</span></td>
      <td>${esc(g.ndt)}</td>
      <td><button type="button" class="btn sm primary" data-action="modal" data-modal="addTask" data-loop="${esc(g.loopId || defaultLoop)}">发起检验任务</button></td>
    </tr>`;
  }).join('');

  return `${toolbar}<div class="cmf-table-wrap">
    <table class="grid sched-table">
      <thead><tr>
        <th style="width:94px">缺口状态</th>
        <th style="width:190px">设备 / 部件</th>
        <th style="width:86px">所属回路</th>
        <th style="width:240px">GB/T 30579 机理</th>
        <th style="width:105px">人工裁定</th>
        <th>推荐检测手段</th>
        <th style="width:136px">操作</th>
      </tr></thead>
      <tbody>${body}</tbody>
    </table>
  </div>`;
}

function renderAuditTab(st, auditRows) {
  const af = st.auditFilter || '全部';
  const q = (st.auditQuery || '').trim().toLowerCase();
  const rows = auditRows.filter(a => {
    if (af === 'iow' && !isIowAuditSource(a.source)) return false;
    if (af === 'manual' && isIowAuditSource(a.source)) return false;
    if (q) {
      const hay = `${a.taskId} ${a.target} ${a.source} ${a.changedBy}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const toolbar = `<div class="comp-toolbar">
    <span class="comp-toolbar-label">来源</span>
    <button type="button" class="comp-pill-btn${af === '全部' ? ' active' : ''}" data-action="sched-audit-filter" data-value="全部">全部变更<span class="comp-pill-cnt">${auditRows.length}</span></button>
    <button type="button" class="comp-pill-btn${af === 'iow' ? ' active' : ''}" data-action="sched-audit-filter" data-value="iow">IOW 越界提前</button>
    <button type="button" class="comp-pill-btn${af === 'manual' ? ' active' : ''}" data-action="sched-audit-filter" data-value="manual">人工调整</button>
    ${(af !== '全部' || Boolean(q)) ? '<button type="button" class="btn sm" data-action="sched-audit-clear">清空筛选</button>' : ''}
    <div class="comp-spacer"></div>
    <span class="comp-result-hint">显示 ${rows.length} / ${auditRows.length} 条</span>
    <input id="sched-audit-search" class="comp-search" type="search" placeholder="搜索任务编号、对象或原因…" value="${esc(st.auditQuery || '')}">
  </div>`;

  if (!rows.length) {
    return `${toolbar}<div class="cmf-empty">
      <b>当前暂无任务改期或 IOW 提前期记录</b>
      <div class="cell-sub" style="margin-top:5px">对任务执行「调整计划 / 修改日期」或 IOW 越界触发提前后，将自动记入审计流水。</div>
    </div>`;
  }

  const body = rows.map(a => {
    const shiftChip = a.shiftDays != null
      ? (a.shiftDays < 0
        ? `<span class="chip red">提前 ${Math.abs(a.shiftDays)} 天</span>`
        : a.shiftDays > 0
          ? `<span class="chip blue">延后 ${a.shiftDays} 天</span>`
          : '<span class="chip grey">当日调整</span>')
      : '<span class="chip grey">—</span>';
    const meta = a.changedBy ? `${esc(a.changedBy)} · ${esc(a.at || '—')}` : esc(a.at || '—');
    return `<tr>
      <td class="comp-mono" style="font-weight:600;color:#1f3851">${esc(a.taskId)}</td>
      <td>${esc(a.target)}</td>
      <td>${esc(a.source)}</td>
      <td class="comp-mono">${esc(a.from)} → <b>${esc(a.to)}</b></td>
      <td>${shiftChip}</td>
      <td class="comp-mono muted">${meta}</td>
    </tr>`;
  }).join('');

  return `${toolbar}<div class="cmf-table-wrap">
    <table class="grid sched-table">
      <thead><tr>
        <th style="width:140px">任务编号</th>
        <th style="width:190px">回路 / 目标对象</th>
        <th>改期来源</th>
        <th style="width:215px">原到期日 → 变更后到期日</th>
        <th style="width:110px">日期变化</th>
        <th style="width:210px">操作人与时间</th>
      </tr></thead>
      <tbody>${body}</tbody>
    </table>
  </div>`;
}

function renderEchDrawer(st, task) {
  if (!task) return '';
  const allReturns = (Array.isArray(task.returns) ? task.returns : [])
    .slice()
    .sort((a, b) => String(b.doneDate || '').localeCompare(String(a.doneDate || '')) || String(b.ech || '').localeCompare(String(a.ech || '')));
  const srcFilter = st.echSource || '全部来源';
  const q = (st.echQuery || '').trim().toLowerCase();
  const filtered = allReturns.filter(r => {
    if (srcFilter !== '全部来源' && String(r.thicknessSource || '') !== srcFilter) return false;
    if (q) {
      const hay = `${r.ech || ''} ${r.doneDate || ''} ${r.thicknessSource || ''} ${r.conclusion || ''} ${r.cmlName || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const srcBtns = ['全部来源', ...ALERT_SOURCES.map(s => s.name)].map(name => {
    const cnt = name === '全部来源'
      ? allReturns.length
      : allReturns.filter(r => r.thicknessSource === name).length;
    const meta = ALERT_SOURCE_MAP.get(name);
    const dot = meta ? `<span class="cmf-src-dot" style="background:${meta.color}"></span>` : '';
    return `<button type="button" class="comp-pill-btn${srcFilter === name ? ' active' : ''}" data-action="sched-ech-src" data-value="${esc(name)}">${dot}${esc(name)}<span class="comp-pill-cnt">${cnt}</span></button>`;
  }).join('');

  const rowsHtml = filtered.length ? filtered.map((r, idx) => {
    const key = r.ech || r.returnId || String(idx);
    const meta = ALERT_SOURCE_MAP.get(r.thicknessSource);
    const srcCell = meta
      ? `<span class="cmf-src-pill ${meta.cls}"><span class="cmf-src-dot"></span>${esc(r.thicknessSource)}</span>`
      : (r.thicknessSource ? `<span class="chip grey sm">${esc(r.thicknessSource)}</span>` : '<span class="muted">未记录</span>');
    const thkText = r.measuredThickness != null && Number.isFinite(Number(r.measuredThickness))
      ? `<b>${Number(r.measuredThickness).toFixed(2)} mm</b>`
      : '<span class="muted">—</span>';
    const rateText = r.currentRate != null && Number.isFinite(Number(r.currentRate))
      ? `${Number(r.currentRate).toFixed(3)} mm/y`
      : '<span class="muted">基线</span>';
    const echCell = r.ech
      ? `<a class="lnk comp-mono" data-action="go" data-hash="#/ech/${esc(r.ech)}">${esc(r.ech)}</a>`
      : '<span class="muted">—</span>';
    const exp = st.expandedEchId === key;
    return `<tr class="sched-ech-row" data-action="sched-ech-expand" data-key="${esc(key)}">
        <td>${echCell}</td>
        <td class="comp-mono">${esc(r.doneDate || '—')}</td>
        <td>${srcCell}</td>
        <td class="comp-mono">${thkText}</td>
        <td class="comp-mono">${rateText}</td>
        <td class="comp-mono muted">${esc(r.cmlName || '—')}</td>
      </tr>
      ${exp ? `<tr class="sched-ech-detail-row"><td colspan="6"><b>回传说明：</b>${esc(r.conclusion || '无备注')}</td></tr>` : ''}`;
  }).join('') : '<tr><td colspan="6" class="cmf-empty">无匹配的 eCH 记录</td></tr>';

  const unitSub = (Array.isArray(task.conditionUnitIds) && task.conditionUnitIds.length
    ? task.conditionUnitIds
    : (Array.isArray(task.assetIds) ? task.assetIds : [])).join('、') || '—';
  const primaryAssetId = Array.isArray(task.assetIds) && task.assetIds[0] ? task.assetIds[0] : '';

  return `<div class="comp-backdrop" data-action="sched-ech-close"></div>
    <aside class="comp-drawer sched-drawer" role="dialog" aria-modal="true" aria-label="任务 eCH 测厚回传抽屉">
      <div class="comp-drawer-head">
        <div class="comp-drawer-head-top">
          <div class="comp-drawer-head-main">
            <h2 class="comp-drawer-title">
              <span class="comp-mono">${esc(task.id)}</span>
              <span class="chip blue sm">测厚任务</span>
              <span class="chip grey sm">共 ${allReturns.length} 条 eCH</span>
            </h2>
            <div class="comp-drawer-meta">${esc(unitSub)} · ${esc(task.dm || '—')} · ${esc(taskMethodLabel(task))}</div>
          </div>
          <button type="button" class="comp-drawer-close" data-action="sched-ech-close" title="关闭 (Esc)">×</button>
        </div>
      </div>
      <div class="comp-drawer-body sched-drawer-body">
        <div class="comp-toolbar">
          ${srcBtns}
          <div class="comp-spacer"></div>
          <input id="sched-ech-search" class="comp-search" style="width:170px" type="search" placeholder="搜索 eCH / 日期…" value="${esc(st.echQuery || '')}">
        </div>
        <div class="cmf-table-wrap">
          <table class="grid sched-table">
            <thead><tr>
              <th style="width:126px">eCH 编号</th>
              <th style="width:105px">回传日期</th>
              <th style="width:102px">测厚来源</th>
              <th style="width:102px">实测壁厚</th>
              <th style="width:106px">同源速率</th>
              <th>测点</th>
            </tr></thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      </div>
      <div class="comp-drawer-foot">
        ${primaryAssetId
          ? `<button type="button" class="btn" data-action="go" data-hash="#/equipment/${esc(encodeURIComponent(primaryAssetId))}?tab=thickness">前往设备详情查看四来源趋势 →</button>`
          : '<span></span>'}
        <button type="button" class="btn" data-action="sched-ech-close">关闭</button>
      </div>
    </aside>`;
}

function viewSchedulesPage() {
  const st = schedState();
  const { allLoops, loops, scope, isAll } = getScopedLoops(DB.loopDataMap, DB.loopLedger, st.scope);
  st.scope = scope;
  const defaultLoop = !isAll ? scope : (allLoops[0] && allLoops[0].id ? allLoops[0].id : 'C005');

  const allTaskList = allTasks();
  const scopedTasks = allTaskList.filter(t => isAll || String(t.loopId || '') === scope);
  const counts = computeTaskCounts(scopedTasks);
  const thkCount = scopedTasks.filter(t => !isDataVerificationTask(t)).length;
  const dvCount = scopedTasks.length - thkCount;

  const effGaps = buildEffectiveCoverageGaps({
    loops,
    equipment: Array.isArray(DB.equipment) ? DB.equipment : [],
    tasks: scopedTasks,
    catalog: Array.isArray(DB.mechanisms) ? DB.mechanisms : [],
    aliases: (DB.mechanismMeta && DB.mechanismMeta.aliases) || {},
    scope
  });
  const gapUncov = effGaps.filter(g => g.gapStatus === '未覆盖').length;
  const auditRows = buildIowAlertsAndAudit({ loops, tasks: scopedTasks, scope }).auditRows;
  const iowAuditCount = auditRows.filter(a => isIowAuditSource(a.source)).length;
  const backlog = buildReviewBacklog({
    loops,
    equipment: Array.isArray(DB.equipment) ? DB.equipment : [],
    scope
  });

  const activeTab = ['tasks', 'gaps', 'audit'].includes(st.activeTab) ? st.activeTab : 'tasks';
  st.activeTab = activeTab;

  const scopeOpts = `<option value="ALL"${scope === 'ALL' ? ' selected' : ''}>全部回路 (${allLoops.length})</option>`
    + allLoops.map(lp => `<option value="${esc(lp.id)}"${scope === lp.id ? ' selected' : ''}>${esc(lp.id)}${lp.name ? ` · ${esc(lp.name)}` : ''}</option>`).join('');

  const tabContent = activeTab === 'gaps'
    ? renderGapsTab(effGaps, backlog, defaultLoop)
    : activeTab === 'audit'
      ? renderAuditTab(st, auditRows)
      : renderTasksTab(st, scopedTasks, counts, defaultLoop);

  const drawerTask = st.drawerTaskId
    ? (scopedTasks.find(t => t.id === st.drawerTaskId) || allTaskList.find(t => t.id === st.drawerTaskId) || null)
    : null;

  return `<div class="dash-headbar">
      <h1 class="dash-title"><span class="dash-title-dot"></span>检验计划与排期审计</h1>
      <select id="sched-scope-select" class="dash-scope-select" aria-label="回路范围">${scopeOpts}</select>
      <div class="comp-spacer"></div>
      <button type="button" class="btn primary sm" data-action="modal" data-modal="addTask" data-loop="${esc(defaultLoop)}">＋ 新建检验任务</button>
      <button type="button" class="btn sm" data-action="sched-refresh">⟳ 刷新</button>
    </div>
    <div class="comp-wrap">
      ${renderKpiStrip(st, counts, effGaps, auditRows, thkCount, dvCount)}
      <section class="cmf-panel">
        <div class="cmf-tabs" role="tablist">
          <button type="button" class="cmf-tab-btn${activeTab === 'tasks' ? ' active' : ''}" data-action="sched-tab" data-tab="tasks" role="tab" aria-selected="${activeTab === 'tasks'}">
            检验任务排期<span class="tab-count tab-count-blue">${counts.total}</span>
          </button>
          <button type="button" class="cmf-tab-btn${activeTab === 'gaps' ? ' active' : ''}" data-action="sched-tab" data-tab="gaps" role="tab" aria-selected="${activeTab === 'gaps'}">
            生效机理覆盖缺口<span class="tab-count ${gapUncov > 0 ? 'red' : 'tab-count-green'}">${effGaps.length}</span>
          </button>
          <button type="button" class="cmf-tab-btn${activeTab === 'audit' ? ' active' : ''}" data-action="sched-tab" data-tab="audit" role="tab" aria-selected="${activeTab === 'audit'}">
            改期与提前期审计<span class="tab-count ${iowAuditCount > 0 ? 'amber' : ''}">${auditRows.length}</span>
          </button>
        </div>
        ${tabContent}
      </section>
    </div>
    ${renderEchDrawer(st, drawerTask)}`;
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const a = el.dataset.action;
    const st = schedState();
    if (a === 'sched-filter') {
      ui.schedFilter = el.dataset.filter;
      render();
    } else if (a === 'sched-type-filter') {
      st.typeFilter = el.dataset.value || '全部类型';
      render();
    } else if (a === 'sched-tab') {
      st.activeTab = el.dataset.tab || 'tasks';
      render();
    } else if (a === 'sched-kpi') {
      const k = el.dataset.kpi;
      if (k === 'urgent') {
        st.activeTab = 'tasks';
        const { scope, isAll } = getScopedLoops(DB.loopDataMap, DB.loopLedger, st.scope);
        const scopedTasks = allTasks().filter(t => isAll || String(t.loopId || '') === scope);
        const c = computeTaskCounts(scopedTasks);
        ui.schedFilter = c.overdue > 0 ? '超期' : (c.pendingConfirm > 0 ? '待确认' : '全部');
      } else if (k === 'intime') {
        st.activeTab = 'tasks';
        ui.schedFilter = '在期';
      } else if (k === 'gaps') {
        st.activeTab = 'gaps';
      } else if (k === 'audit') {
        st.activeTab = 'audit';
      }
      render();
    } else if (a === 'sched-audit-filter') {
      st.auditFilter = el.dataset.value || '全部';
      render();
    } else if (a === 'sched-clear') {
      ui.schedFilter = '全部';
      st.typeFilter = '全部类型';
      ui.schedQuery = '';
      render();
    } else if (a === 'sched-audit-clear') {
      st.auditFilter = '全部';
      st.auditQuery = '';
      render();
    } else if (a === 'sched-ech-open') {
      st.drawerTaskId = el.dataset.id || null;
      st.echSource = '全部来源';
      st.echQuery = '';
      st.expandedEchId = null;
      render();
    } else if (a === 'sched-ech-close') {
      st.drawerTaskId = null;
      st.expandedEchId = null;
      render();
    } else if (a === 'sched-ech-src') {
      st.echSource = el.dataset.value || '全部来源';
      render();
    } else if (a === 'sched-ech-expand') {
      const key = el.dataset.key || null;
      st.expandedEchId = st.expandedEchId === key ? null : key;
      render();
    } else if (a === 'sched-refresh') {
      hydrateWorkspace(true)
        .then(() => toast('已刷新最新检验计划数据'))
        .catch(() => toast('刷新失败，请检查服务连接', 'warn'));
    } else if (a === 'sched-confirm') {
      confirmTask(el.dataset.id);
    } else if (a === 'sched-close') {
      closeTask(el.dataset.id, el.dataset.loop);
    } else if (a === 'sched-due-date') {
      editTaskDueDate(el.dataset.id, el.dataset.loop);
    } else if (a === 'sched-dismiss') {
      dismissTask(el.dataset.id, el.dataset.loop);
    }
  });

  document.addEventListener('change', e => {
    if (e.target && e.target.id === 'sched-scope-select') {
      const st = schedState();
      st.scope = e.target.value || 'ALL';
      st.drawerTaskId = null;
      st.expandedEchId = null;
      render();
    }
  });

  document.addEventListener('input', e => {
    const id = e.target && e.target.id;
    if (id === 'sched-search-input' || id === 'sched-audit-search' || id === 'sched-ech-search') {
      const pos = e.target.selectionStart;
      const st = schedState();
      if (id === 'sched-search-input') ui.schedQuery = e.target.value;
      else if (id === 'sched-audit-search') st.auditQuery = e.target.value;
      else st.echQuery = e.target.value;
      render();
      const next = document.getElementById(id);
      if (next) {
        next.focus();
        try { next.setSelectionRange(pos, pos); } catch (_) { /* ignore */ }
      }
    }
  });

  document.addEventListener('keydown', e => {
    const st = schedState();
    if (e.key === 'Escape' && st.drawerTaskId) {
      st.drawerTaskId = null;
      st.expandedEchId = null;
      render();
    }
  });
}

registerRoutes({
  schedules: () => viewSchedulesPage()
});

export { viewSchedulesPage };
