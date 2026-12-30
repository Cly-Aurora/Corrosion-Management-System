/* loop-ledger —— 腐蚀回路详情（6 业务页签：概况与描述 / 操作窗口 IOW / 机理与覆盖 / 回路成员 / 检验任务 / 附件） */
import DB from '../data/db.js';
import { state, ui } from '../core/store.js';
import { render } from '../core/router.js';
import { esc, statusChip, section, toast } from '../core/ui.js';
import { defRows, triggerCellHTML } from './shared.js';
import { deriveCoverageStatus, computeTaskCounts, confirmTask, closeTask, editTaskDueDate, dismissTask, syncLoopStatusFromTasks } from '../core/tasks.js';
import { sameMechanism, resolveMechanism } from '../core/mechanisms.js';
import {
  assetsForLoopScope,
  buildIowAlertsAndAudit,
  renderIowMonthlyCellHTML
} from '../core/corrosion-alerts.js';
import {
  activeConditionUnitsForAsset,
  memberConditionUnitViews
} from '../core/contact-surfaces.js';
import {
  isConditionConfirmed,
  validRecognitionOf,
  candidateItemsFromRecognition
} from '../core/condition-review.js';
import {
  isDataVerificationTask,
  taskTypeOf,
  taskTypeTone,
  taskActionLabel,
  taskMethodLabel,
  latestReturnSummaryText,
  taskTargetLabel
} from '../core/task-state.js';
import { formatTemperatureDisplay } from '../core/temperature-display.js';

const DETAIL_TABS = ['概况与描述', '操作窗口 (IOW)', '机理与覆盖', '回路成员', '检验任务', '附件'];
const TAB_ALIASES = {
  '详情': '概况与描述',
  '降级管理': '机理与覆盖',
  '部件/风险评估': '回路成员'
};

function loopsViewState() {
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

function getLoopRecord(id) {
  if (id === 'C005') return DB.loopLedger;
  if (DB.loopDataMap && DB.loopDataMap[id]) return DB.loopDataMap[id];
  return DB.loopLedger;
}

function apiCall(url, options) {
  return fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  }).then(r => (r.ok ? r.json() : null)).catch(() => null);
}

let c005Synced = false;
function ensureC005Sync() {
  if (c005Synced) return;
  c005Synced = true;
  apiCall('/api/loops/C005').then(data => {
    if (!data) return;
    if (data.description) DB.loopLedger.description = data.description;
    if (data.processDesc) DB.loopLedger.processDesc = data.processDesc;
    if (data.corrosion) DB.loopLedger.corrosion = data.corrosion;
    if (Array.isArray(data.iows)) DB.loopLedger.iows = data.iows;
    if (Array.isArray(data.tasks)) {
      DB.loopLedger.tasks = data.tasks;
      syncLoopStatusFromTasks();
    }
    if (typeof location !== 'undefined' && (location.hash.startsWith('#/loop/C005') || location.hash.startsWith('#/schedules'))) {
      render();
    }
  });
}

function editableNarrative(d, fieldKey, title, placeholder) {
  const prop = fieldKey === 'process' && d.id === 'C005'
    ? (d.processDesc !== undefined ? 'processDesc' : 'process')
    : (fieldKey === 'process' ? 'processDesc' : fieldKey);
  const text = (d[prop] || '').trim();
  const isEditing = ui.loopEdit && ui.loopEdit.id === d.id && ui.loopEdit.field === prop;
  const editTool = !isEditing && text
    ? `<button type="button" class="btn sm" data-action="loop-edit" data-loop="${esc(d.id)}" data-field="${esc(prop)}">✎ 编辑</button>`
    : '';

  if (isEditing) {
    return `<div class="loop-sec-card">
      <div class="loop-sec-head"><h3><span class="head-bar"></span>${esc(title)}</h3></div>
      <div class="loop-sec-body">
        <textarea id="loop-editor-${esc(prop)}" class="loop-editor" rows="5" placeholder="${esc(placeholder)}">${esc(d[prop] || '')}</textarea>
        <div style="display:flex;gap:8px;margin-top:8px">
          <button type="button" class="btn primary sm" data-action="loop-save" data-loop="${esc(d.id)}" data-field="${esc(prop)}" data-api-field="${esc(fieldKey)}">保存</button>
          <button type="button" class="btn sm" data-action="loop-cancel">取消</button>
        </div>
      </div>
    </div>`;
  }

  return `<div class="loop-sec-card">
    <div class="loop-sec-head">
      <h3><span class="head-bar"></span>${esc(title)}</h3>
      ${editTool ? `<div class="right">${editTool}</div>` : ''}
    </div>
    <div class="loop-sec-body">
      ${text
        ? `<p class="loop-narrative-txt">${esc(text)}</p>`
        : `<div class="loop-narrative-empty"><span>暂无${esc(title)}</span><button type="button" class="btn sm" data-action="loop-edit" data-loop="${esc(d.id)}" data-field="${esc(prop)}">✎ 编辑${esc(title)}</button></div>`}
    </div>
  </div>`;
}

function aggregateLoopMechanisms(d, equipment, tasks, catalog, aliases) {
  const assets = assetsForLoopScope(equipment, [d], false);
  const byCode = new Map();
  let confirmedUnits = 0;
  let totalUnits = 0;
  let totalEffCount = 0;
  let totalPendCount = 0;

  const ensureEntry = (code, name, ndt) => {
    const key = code || name;
    if (!byCode.has(key)) {
      const cat = resolveMechanism(code || name, catalog);
      byCode.set(key, {
        code: code || (cat ? cat.code : ''),
        name: name || (cat ? cat.name : code),
        ndt: ndt || (cat && cat.recommendedNdt) || '超声测厚 / 目视检测',
        effUnits: [],
        pendUnits: []
      });
    }
    return byCode.get(key);
  };

  assets.forEach(asset => {
    activeConditionUnitsForAsset(asset).forEach(unit => {
      totalUnits += 1;
      if (!isConditionConfirmed(unit)) return;
      confirmedUnits += 1;
      const valid = validRecognitionOf(unit);
      if (!valid || !Array.isArray(valid.mechanisms)) return;

      const uLabel = unit.isPart ? (unit.unitId || unit.name) : unit.assetId;
      valid.mechanisms.forEach(m => {
        if (!m || typeof m !== 'object') return;
        const code = String(m.code || '').trim();
        const name = String(m.name || '').trim();
        if (!code && !name) return;
        if (m.source === '人工' && (m.status === '确定' || m.status === '疑似')) {
          const entry = ensureEntry(code, name, m.recommendedNdt);
          if (!entry.effUnits.includes(uLabel)) entry.effUnits.push(uLabel);
          totalEffCount += 1;
        }
      });

      candidateItemsFromRecognition(valid).forEach(m => {
        if (!m || typeof m !== 'object') return;
        if (m.source === '推荐' && (m.status === '疑似' || m.status === '潜在')) {
          const code = String(m.code || '').trim();
          const name = String(m.name || '').trim();
          if (!code && !name) return;
          const entry = ensureEntry(code, name, m.recommendedNdt);
          if (!entry.pendUnits.includes(uLabel)) entry.pendUnits.push(uLabel);
          totalPendCount += 1;
        }
      });
    });
  });

  const rows = Array.from(byCode.values()).map(item => {
    const dmTasks = (tasks || []).filter(t =>
      t && t.status !== '已驳回'
      && (sameMechanism(t.dm, item.name, catalog, aliases) || (item.code && sameMechanism(t.dm, item.code, catalog, aliases)))
    );
    const covStatus = item.effUnits.length ? deriveCoverageStatus(dmTasks) : '待人工核认';
    return { ...item, dmTasks, covStatus };
  });

  rows.sort((a, b) => {
    if (b.effUnits.length !== a.effUnits.length) return b.effUnits.length - a.effUnits.length;
    if (b.pendUnits.length !== a.pendUnits.length) return b.pendUnits.length - a.pendUnits.length;
    return String(a.code || a.name).localeCompare(String(b.code || b.name));
  });

  return { rows, confirmedUnits, totalUnits, totalEffCount, totalPendCount };
}

function memberConditionStatus(member, equipmentMap) {
  const asset = equipmentMap.get(String(member.assetId || member.tag || '').trim());
  if (!asset) return { condLabel: '待确定', condTone: 'amber', mechHtml: '<span class="muted">—</span>', isConfirmed: false };
  const units = memberConditionUnitViews(member, asset);
  if (!units.length) return { condLabel: '待确定', condTone: 'amber', mechHtml: '<span class="muted">—</span>', isConfirmed: false };

  let confirmed = 0;
  let eff = 0;
  let pend = 0;
  units.forEach(u => {
    if (!isConditionConfirmed(u)) return;
    confirmed += 1;
    const valid = validRecognitionOf(u);
    if (!valid || !Array.isArray(valid.mechanisms)) return;
    eff += valid.mechanisms.filter(m =>
      m && m.source === '人工' && (m.status === '确定' || m.status === '疑似')
    ).length;
    pend += candidateItemsFromRecognition(valid).filter(m =>
      m && m.source === '推荐' && (m.status === '疑似' || m.status === '潜在')
    ).length;
  });

  const condLabel = confirmed === units.length
    ? '已确认'
    : confirmed > 0
      ? `部分确认 ${confirmed}/${units.length}`
      : '待确定';
  const condTone = confirmed === units.length ? 'green' : 'amber';
  const mechParts = [];
  if (eff > 0) mechParts.push(`<span class="chip blue">生效 ${eff}</span>`);
  if (pend > 0) mechParts.push(`<span class="chip amber">待裁 ${pend}</span>`);
  const mechHtml = mechParts.length
    ? mechParts.join(' ')
    : confirmed > 0
      ? '<span class="muted">无待裁</span>'
      : '<span class="muted">待核认工况</span>';

  return { condLabel, condTone, mechHtml, isConfirmed: confirmed === units.length };
}

function iowStatusChip(st) {
  if (st === '越界') return '<span class="chip red">越界</span>';
  if (st === '偏离') return '<span class="chip amber">偏离</span>';
  if (st === '正常') return '<span class="chip green">正常</span>';
  return '<span class="chip grey">未接 PI</span>';
}

function viewLedgerLoop(l) {
  if (l.id === 'C005') ensureC005Sync();
  const d = getLoopRecord(l.id) || {};
  const loopId = d.id || l.id;
  const key = 'loop:' + loopId;
  const rawTab = state.tab[key];
  const mappedTab = TAB_ALIASES[rawTab] || rawTab;
  const active = DETAIL_TABS.includes(mappedTab) ? mappedTab : '概况与描述';
  const lv = loopsViewState();

  const equipment = Array.isArray(DB.equipment) ? DB.equipment : [];
  const tasks = Array.isArray(d.tasks) ? d.tasks : [];
  const members = Array.isArray(d.members) ? d.members : [];
  const catalog = Array.isArray(DB.mechanisms) ? DB.mechanisms : [];
  const aliases = (DB.mechanismMeta && DB.mechanismMeta.aliases) || {};

  const iowData = buildIowAlertsAndAudit({ loops: [d], tasks, scope: loopId });
  const mechAgg = aggregateLoopMechanisms(d, equipment, tasks, catalog, aliases);
  const taskCounts = computeTaskCounts(tasks);
  const pipeCount = members.filter(m => m.memberKind === 'pipe').length;
  const partCount = members.length - pipeCount;
  const pct = mechAgg.totalUnits ? Math.round((mechAgg.confirmedUnits / mechAgg.totalUnits) * 100) : 0;
  const pendingCond = Math.max(0, mechAgg.totalUnits - mechAgg.confirmedUnits);

  const head = `
    <div class="dash-headbar">
      <button type="button" class="head-back" data-action="go" data-hash="#/loops">← 腐蚀回路清单</button>
      <span class="head-sep">/</span>
      <h1 class="dash-title cmf-mono">${esc(loopId)}</h1>
      <span class="head-sub">${esc(d.name || l.name || '')}</span>
      <span class="head-badges">${statusChip(l.status || deriveCoverageStatus(tasks))}${l.ledger ? statusChip('台账导入') : ''}</span>
      <div class="cmf-spacer"></div>
      <button type="button" class="btn sm" data-action="print">🖨 打印</button>
    </div>`;

  const kpiStrip = `
    <section class="loop-kpi-strip" aria-label="回路健康快照">
      <div class="cmf-kpi${active === '回路成员' ? ' is-active' : ''}" data-action="loop-kpi-tab" data-key="${esc(key)}" data-tab="回路成员">
        <div class="cmf-kpi-lab"><span class="dot blue"></span>范围成员</div>
        <div class="cmf-kpi-val-row"><span class="cmf-kpi-val">${members.length}</span><span class="cmf-kpi-unit">项</span></div>
        <div class="cmf-kpi-foot"><span class="cmf-kpi-sub">设备部件 ${partCount} · 管道 ${pipeCount}</span></div>
      </div>
      <div class="cmf-kpi${pendingCond > 0 ? ' tone-amber' : ' tone-green'}" data-action="loop-kpi-tab" data-key="${esc(key)}" data-tab="回路成员" data-member-filter="${pendingCond > 0 ? '待确定' : '全部'}">
        <div class="cmf-kpi-lab"><span class="dot ${pendingCond > 0 ? 'amber' : 'green'}"></span>工况核认进度</div>
        <div class="cmf-kpi-val-row"><span class="cmf-kpi-val">${mechAgg.confirmedUnits} / ${mechAgg.totalUnits}</span><span class="cmf-kpi-unit">${pct}%</span></div>
        <div class="cmf-kpi-foot"><span class="cmf-kpi-sub">${pendingCond > 0 ? `待核认 ${pendingCond} 单元` : '全部已确认'}</span></div>
      </div>
      <div class="cmf-kpi${active === '机理与覆盖' ? ' is-active' : ''}" data-action="loop-kpi-tab" data-key="${esc(key)}" data-tab="机理与覆盖">
        <div class="cmf-kpi-lab"><span class="dot blue"></span>损伤机理</div>
        <div class="cmf-kpi-val-row"><span class="cmf-kpi-val">${mechAgg.totalEffCount}</span><span class="cmf-kpi-unit">生效</span></div>
        <div class="cmf-kpi-foot"><span class="cmf-kpi-sub">待人工裁定 ${mechAgg.totalPendCount} 项</span></div>
      </div>
      <div class="cmf-kpi${iowData.counts.exceed ? ' tone-red' : iowData.counts.deviate ? ' tone-amber' : ''}${active === '操作窗口 (IOW)' ? ' is-active' : ''}" data-action="loop-kpi-tab" data-key="${esc(key)}" data-tab="操作窗口 (IOW)">
        <div class="cmf-kpi-lab"><span class="dot ${iowData.counts.exceed ? 'red' : iowData.counts.deviate ? 'amber' : 'grey'}"></span>操作窗口 IOW</div>
        <div class="cmf-kpi-val-row"><span class="cmf-kpi-val">${iowData.counts.total}</span><span class="cmf-kpi-unit">项</span></div>
        <div class="cmf-kpi-foot"><span class="cmf-kpi-sub">越界 ${iowData.counts.exceed} · 偏离 ${iowData.counts.deviate} · 未接 PI ${iowData.counts.unknown}</span></div>
      </div>
      <div class="cmf-kpi${taskCounts.overdue ? ' tone-red' : ' tone-green'}${active === '检验任务' ? ' is-active' : ''}" data-action="loop-kpi-tab" data-key="${esc(key)}" data-tab="检验任务">
        <div class="cmf-kpi-lab"><span class="dot ${taskCounts.overdue ? 'red' : 'green'}"></span>检验任务</div>
        <div class="cmf-kpi-val-row"><span class="cmf-kpi-val">${taskCounts.total}</span><span class="cmf-kpi-unit">条</span></div>
        <div class="cmf-kpi-foot"><span class="cmf-kpi-sub">在期 ${taskCounts.inTime} · 已闭环 ${taskCounts.closed} · 超期 ${taskCounts.overdue}</span></div>
      </div>
    </section>`;

  const tabCounts = {
    '操作窗口 (IOW)': { n: iowData.counts.total, cls: iowData.counts.exceed ? 'red' : iowData.counts.deviate ? 'amber' : '' },
    '机理与覆盖': { n: mechAgg.rows.length, cls: '' },
    '回路成员': { n: members.length, cls: '' },
    '检验任务': { n: tasks.length, cls: taskCounts.overdue ? 'red' : '' }
  };

  const tabBar = `<div class="cmf-tabs" role="tablist">
    ${DETAIL_TABS.map(t => {
      const cnt = tabCounts[t];
      return `<button type="button" class="cmf-tab-btn${active === t ? ' active' : ''}" data-action="tab" data-key="${esc(key)}" data-tab="${esc(t)}" role="tab" aria-selected="${active === t}">${esc(t)}${cnt ? `<span class="cmf-tab-count ${cnt.cls}">${cnt.n}</span>` : ''}</button>`;
    }).join('')}
  </div>`;

  let body = '';

  if (active === '概况与描述') {
    const sourceText = d.source || '—';
    body = `
      <div class="loop-sec-card">
        <div class="loop-sec-head"><h3><span class="head-bar"></span>基本信息</h3></div>
        ${defRows([
          { k: '腐蚀回路编号', v: `<b class="cmf-mono">${esc(loopId)}</b>` },
          { k: '台账 / 框架编号', v: `<span class="cmf-mono">${esc(d.seq || loopId)}</span>` },
          { k: '腐蚀回路名称', v: esc(d.name || '—') },
          { k: '装置 / 工序', v: esc([d.plant, d.process].filter(Boolean).join(' / ') || '—') },
          { k: '回路成员', v: `${members.length} 条部件/管道范围成员` },
          { k: '数据来源', v: esc(sourceText) }
        ])}
      </div>
      ${editableNarrative(d, 'description', '回路描述', '请输入回路范围、起止边界、主要流程等说明…')}
      ${editableNarrative(d, 'process', '工艺描述', '请输入正常/异常工艺工况、介质特性、温度压力控制逻辑等说明…')}
      ${editableNarrative(d, 'corrosion', '腐蚀描述', '请输入腐蚀减薄特征、预期壁厚损失现象等说明…')}`;
  } else if (active === '操作窗口 (IOW)') {
    const rows = iowData.iows.length ? iowData.iows.map(x => {
      const valHtml = x.value === ''
        ? '<span class="muted">待接入</span>'
        : `<b class="cmf-mono ${x.status === '越界' ? 'cmf-val-danger' : x.status === '偏离' ? 'cmf-val-warn' : 'cmf-val-ok'}">${esc(x.value)} ${esc(x.unit)}</b>`;
      return `<tr class="${x.status === '越界' ? 'cmf-row-high' : x.status === '偏离' ? 'cmf-row-warn' : ''}">
        <td>${iowStatusChip(x.status)}</td>
        <td><div class="cmf-cell-main">${esc(x.variable)}</div><div class="cmf-cell-sub">${esc(x.id)}${x.tag ? ` · ${esc(x.tag)}` : ''}</div></td>
        <td>${valHtml}</td>
        <td>${esc(x.limitText)}</td>
        <td>${esc(x.linkedDmsText)}</td>
        <td>${renderIowMonthlyCellHTML(x.weeklyEval, esc)}</td>
        <td><button type="button" class="btn sm ghost-blue" data-action="modal" data-modal="evalIow" data-loop="${esc(loopId)}" data-iow-id="${esc(x.id)}" data-variable="${esc(x.variable)}" data-tag="${esc(x.tag)}" data-unit="${esc(x.unit)}" data-value="${esc(x.value)}">录入 PI 值</button></td>
      </tr>`;
    }).join('') : `<tr><td colspan="7" class="cmf-empty">暂无操作窗口数据，可点击右上角「＋ 新增 IOW」添加</td></tr>`;

    body = `
      <div class="cmf-toolbar">
        <span class="cmf-toolbar-lab">当前回路共 ${iowData.iows.length} 项工艺操作窗口</span>
        <div class="cmf-spacer"></div>
        <button type="button" class="btn primary sm" data-action="modal" data-modal="addIow" data-loop="${esc(loopId)}">＋ 新增 IOW</button>
      </div>
      <div class="cmf-table-wrap">
        <table class="grid">
          <thead>
            <tr>
              <th style="width:86px">状态</th>
              <th style="width:225px">IOW 编号与参数</th>
              <th style="width:120px">当前实时值</th>
              <th style="width:220px">完整性 / 目标限值</th>
              <th style="width:190px">关联损伤机理</th>
              <th style="width:190px">近 4 周判定（月报）</th>
              <th style="width:105px">操作</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  } else if (active === '机理与覆盖') {
    const ledgerRef = Array.isArray(d.mechanisms) ? d.mechanisms.filter(Boolean) : [];
    const refStrip = ledgerRef.length
      ? `<div class="loop-ref-strip"><span>台账初始参考：</span>${ledgerRef.map(r => `<span class="chip grey">${esc(r)}</span>`).join('')}</div>`
      : '';

    const rows = mechAgg.rows.length ? mechAgg.rows.map(m => {
      const codeCell = m.code
        ? `<button type="button" class="loop-code-chip" data-action="loop-kb-jump" data-code="${esc(m.code)}">${esc(m.code)}</button>`
        : '<span class="muted">—</span>';
      const effCell = m.effUnits.length
        ? `<span class="chip blue">${m.effUnits.length} 单元</span> <span class="muted cmf-mono" style="font-size:12px">${esc(m.effUnits.join('、'))}</span>`
        : '<span class="muted">0</span>';
      const pendCell = m.pendUnits.length
        ? `<span class="chip amber">${m.pendUnits.length} 单元</span>`
        : '<span class="muted">0</span>';
      const covChip = m.covStatus === '待人工核认'
        ? '<span class="chip amber">待人工核认</span>'
        : statusChip(m.covStatus);
      const opCell = m.dmTasks.length
        ? `<button type="button" class="btn sm ghost-blue" data-action="loop-mech-tasks" data-key="${esc(key)}" data-dm="${esc(m.code || m.name)}">查看任务 →</button>`
        : '<span class="muted">—</span>';
      return `<tr>
        <td>${codeCell}</td>
        <td><b>${esc(m.name)}</b></td>
        <td>${effCell}</td>
        <td>${pendCell}</td>
        <td class="cmf-mono">${m.dmTasks.length} 条</td>
        <td>${covChip}</td>
        <td>${esc(m.ndt)}</td>
        <td>${opCell}</td>
      </tr>`;
    }).join('') : `<tr><td colspan="8" class="cmf-empty">当前回路尚无已确认工况且完成识别的部件单元</td></tr>`;

    body = `
      ${refStrip}
      <div class="cmf-table-wrap">
        <table class="grid">
          <thead>
            <tr>
              <th style="width:74px">条款</th>
              <th style="width:230px">GB/T 30579-2022 腐蚀减薄机理</th>
              <th style="width:195px">人工生效单元</th>
              <th style="width:116px">待人工裁定</th>
              <th style="width:94px">关联任务</th>
              <th style="width:112px">覆盖状态</th>
              <th>推荐检测手段</th>
              <th style="width:110px">操作</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  } else if (active === '回路成员') {
    const equipMap = new Map(equipment.map(eq => [String(eq.id || '').trim(), eq]));
    const sideLabel = m => {
      if (m.scopeSide === 'tube') return '管程';
      if (m.scopeSide === 'shell') return '壳程';
      if (m.scopeStatus === 'side_not_declared') return '侧别未声明';
      if (m.scopeStatus === 'manual_unscoped') return '人工未定范围';
      return '-';
    };
    const q = String(lv.memberQuery || '').trim().toLowerCase();
    const mf = lv.memberFilter || '全部';

    const enriched = members.map((m, i) => ({
      m,
      idx: i + 1,
      statusInfo: memberConditionStatus(m, equipMap)
    })).filter(({ m, statusInfo }) => {
      const isPipe = m.memberKind === 'pipe';
      if (mf === '已确认' && !statusInfo.isConfirmed) return false;
      if (mf === '待确定' && statusInfo.isConfirmed) return false;
      if (mf === '设备部件' && isPipe) return false;
      if (mf === '管道' && !isPipe) return false;
      if (q) {
        const hay = `${m.assetId || ''} ${m.tag || ''} ${m.partName || ''} ${m.name || ''} ${m.material || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const filterPills = [
      { k: '全部', label: '全部' },
      { k: '已确认', label: '工况已确认' },
      { k: '待确定', label: '工况待核认' },
      { k: '设备部件', label: '设备部件' },
      { k: '管道', label: '管道' }
    ].map(p => `<button type="button" class="cmf-pill${mf === p.k ? ' active' : ''}" data-action="loop-member-filter" data-value="${esc(p.k)}">${esc(p.label)}</button>`).join('');

    const rows = enriched.length ? enriched.map(({ m, idx, statusInfo }) => {
      const isPipe = m.memberKind === 'pipe';
      const isSurface = m.memberKind === 'surface';
      const isPart = !isSurface && (m.memberKind === 'part' || Boolean(m.partId));
      const isPrimarySurface = isPart && m.scopeStatus === 'primary_surface';
      const isLegacy = !m.memberKind && !m.partId;
      const allSurfaces = m.scopeStatus === 'all_surfaces';
      const owner = String(m.assetId || m.tag || '').trim();
      const ownerHtml = owner
        ? `<span class="lnk cmf-mono" data-action="go" data-hash="#/equipment/${esc(owner)}">${esc(owner)}</span>`
        : '—';
      const partCell = isSurface
        ? `${esc(m.partName || m.partId || '—')} · 第二接触面`
        : isPipe
          ? `${esc(m.name || '管道范围')} <span class="chip blue">管道</span>`
          : isPrimarySurface
            ? `${esc(m.partName || m.partId || '—')} · 主接触面`
            : isPart
              ? `${esc(m.partName || m.partId || '—')}${allSurfaces ? ' · 全部接触面' : ''}`
              : m.memberKind === 'asset' && allSurfaces
                ? '整台设备（全部部件）'
                : isLegacy ? '旧设备级兼容成员' : '资产级兼容成员';
      const rawRange = (isSurface || isPrimarySurface) ? (m.scopeLabel || sideLabel(m))
        : isPipe ? '-'
          : (isPart && allSurfaces) ? '全部接触面'
            : m.memberKind === 'asset' && allSurfaces ? '全部接触面'
              : isPart || isLegacy ? sideLabel(m) : '-';
      const range = (!rawRange || rawRange === '不适用') ? '-' : rawRange;

      return `<tr data-member-tag="${esc(m.tag || '')}">
        <td class="cmf-mono muted">${idx}</td>
        <td><b>${ownerHtml}</b>${m.ledgerTag && m.ledgerTag !== owner ? `<div class="cmf-cell-sub">台账行：${esc(m.ledgerTag)}</div>` : ''}</td>
        <td>${partCell}</td>
        <td>${esc(range)}</td>
        <td class="small">${esc(m.material) || '—'}</td>
        <td>${esc(formatTemperatureDisplay(m.temp)) || '—'}</td>
        <td><span class="chip ${statusInfo.condTone}">${esc(statusInfo.condLabel)}</span></td>
        <td>${statusInfo.mechHtml}</td>
      </tr>`;
    }).join('') : `<tr><td colspan="8" class="cmf-empty">没有符合筛选条件的回路成员</td></tr>`;

    body = `
      <div class="cmf-toolbar">
        ${filterPills}
        <div class="cmf-spacer"></div>
        <input id="loop-member-search" class="cmf-search" type="search" placeholder="筛选位号 / 部件 / 材质" value="${esc(lv.memberQuery || '')}">
        <button type="button" class="btn primary sm" data-action="modal" data-modal="addMember" data-loop="${esc(loopId)}">＋ 新增回路成员</button>
      </div>
      <div class="cmf-table-wrap">
        <table class="grid" id="loop-members-${esc(loopId)}" style="min-width:980px">
          <thead>
            <tr>
              <th style="width:42px">#</th>
              <th>所属设备 / 管道</th>
              <th>部件 / 范围成员</th>
              <th>侧别 / 范围</th>
              <th>材质</th>
              <th>工况（操作温度）</th>
              <th style="width:108px">工况核认</th>
              <th style="width:155px">机理状态</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  } else if (active === '检验任务') {
    const tf = lv.taskStatus || '全部';
    const dmFilter = String(lv.taskMechFilter || '').trim();
    const targetEquipment = equipment;
    const filtered = tasks.filter(t => {
      if (tf !== '全部' && t.status !== tf) return false;
      if (dmFilter && !sameMechanism(t.dm, dmFilter, catalog, aliases)) return false;
      return true;
    });

    const statusPills = ['全部', '在期', '超期', '待确认', '已闭环'].map(s =>
      `<button type="button" class="cmf-pill${tf === s ? ' active' : ''}" data-action="loop-task-status" data-value="${esc(s)}">${esc(s)}</button>`
    ).join('');
    const dmChip = dmFilter
      ? `<span class="loop-active-filter">机理 ${esc(dmFilter)} <button type="button" data-action="loop-task-clear-dm">×</button></span>`
      : '';

    const rows = filtered.length ? filtered.map(t => {
      const dt = t.status === '已闭环' ? (t.doneDate || t.dueDate) : t.dueDate;
      const isDV = isDataVerificationTask(t);
      const latest = latestReturnSummaryText(t);
      const op = t.status === '待确认'
        ? `<div class="row-actions"><button class="btn sm primary" data-action="loop-confirm-task" data-loop="${esc(loopId)}" data-id="${esc(t.id)}">确认任务</button><button class="btn sm danger" data-action="loop-dismiss-task" data-loop="${esc(loopId)}" data-id="${esc(t.id)}">驳回（误报）</button><button class="btn sm" data-action="loop-due-date" data-loop="${esc(loopId)}" data-id="${esc(t.id)}">${isDV ? '修改日期' : '调整计划'}</button></div>`
        : (t.status === '在期' || t.status === '超期')
          ? `<button class="btn sm" data-action="loop-close-task" data-loop="${esc(loopId)}" data-id="${esc(t.id)}">${esc(taskActionLabel(t))}</button>`
          : t.status === '已驳回'
            ? '<span class="muted">已归档</span>'
            : isDV
              ? `<span class="small">${esc(latest || '已核实')}</span>`
              : (t.ech ? `<span class="lnk" data-action="go" data-hash="#/ech/${esc(t.ech)}">${esc(t.ech)}</span>` : '已归档');
      return `<tr>
        <td><b>${esc(t.id)}</b><div class="cell-sub"><span class="chip ${taskTypeTone(t)}">${esc(taskTypeOf(t))}</span></div></td>
        <td data-task-target-surface>${esc(taskTargetLabel(t, targetEquipment) || '—')}</td>
        <td>${esc(t.dm)}</td>
        <td>${triggerCellHTML(t)}</td>
        <td>${esc(t.desc)}</td>
        <td>${esc(taskMethodLabel(t))}</td>
        <td>${esc(dt)}${latest && !isDV ? `<div class="cell-sub">最近回传 ${esc(latest)}</div>` : ''}</td>
        <td>${statusChip(t.status === '在期' || t.status === '超期' ? `待执行（${t.status}）` : t.status)}</td>
        <td class="actions sticky-col">${op}</td>
      </tr>`;
    }).join('') : `<tr><td colspan="9" class="cmf-empty">当前筛选条件下无检验任务</td></tr>`;

    body = `
      <div class="cmf-toolbar">
        ${statusPills}${dmChip}
        <div class="cmf-spacer"></div>
        <button type="button" class="btn primary sm" data-action="modal" data-modal="addTask" data-loop="${esc(loopId)}">＋ 新建检验任务</button>
      </div>
      <div style="padding:8px 12px 2px;font-size:12.5px;color:var(--teal);font-weight:600">检验任务（挂载于损伤机理下）</div>
      <div class="grid-scroll">
        <table class="grid task-ledger-grid">
          <colgroup><col style="width:108px"><col style="width:180px"><col style="width:118px"><col style="width:280px"><col style="width:270px"><col style="width:150px"><col style="width:108px"><col style="width:114px"><col style="width:174px"></colgroup>
          <thead><tr><th>任务编号</th><th>目标接触面</th><th>所属损伤机理</th><th>触发来源与依据</th><th>检验任务说明</th><th>无损检测方法</th><th>到期 / 完成日期</th><th>状态</th><th class="sticky-col">结果 / 操作</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  } else {
    body = section('附件', `
      <div class="cmf-empty">暂无附件记录</div>`, { collapsible: false });
  }

  return `${head}
    <div class="cmf-wrap">
      ${kpiStrip}
      <section class="cmf-panel">
        ${tabBar}
        ${body}
      </section>
    </div>`;
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const action = el.dataset.action;

    if (action === 'loop-edit') {
      e.stopPropagation();
      ui.loopEdit = { id: el.dataset.loop, field: el.dataset.field };
      render();
      const ta = document.getElementById(`loop-editor-${el.dataset.field}`);
      if (ta) ta.focus();
    } else if (action === 'loop-save') {
      const loopId = el.dataset.loop;
      const prop = el.dataset.field;
      const apiField = el.dataset.apiField || prop;
      const rec = getLoopRecord(loopId);
      const ta = document.getElementById(`loop-editor-${prop}`);
      const value = ta ? ta.value : '';
      rec[prop] = value;
      ui.loopEdit = null;
      apiCall(`/api/loops/${encodeURIComponent(loopId)}/narrative`, {
        method: 'PATCH',
        body: JSON.stringify({ field: apiField, value })
      });
      toast('已保存');
      render();
    } else if (action === 'loop-cancel') {
      ui.loopEdit = null;
      render();
    } else if (action === 'loop-confirm-task') {
      confirmTask(el.dataset.id, el.dataset.loop);
    } else if (action === 'loop-close-task') {
      closeTask(el.dataset.id, el.dataset.loop);
    } else if (action === 'loop-due-date') {
      editTaskDueDate(el.dataset.id, el.dataset.loop);
    } else if (action === 'loop-dismiss-task') {
      dismissTask(el.dataset.id, el.dataset.loop);
    } else if (action === 'loop-kpi-tab') {
      const key = el.dataset.key;
      const tab = el.dataset.tab;
      if (key && tab) {
        state.tab[key] = tab;
        if (el.dataset.memberFilter) loopsViewState().memberFilter = el.dataset.memberFilter;
        render();
      }
    } else if (action === 'loop-kb-jump') {
      const code = el.dataset.code;
      if (code) {
        ui.kbCategory = '全部';
        ui.kbQuery = '';
        ui.kbCode = code;
        location.hash = '#/kb';
      }
    } else if (action === 'loop-mech-tasks') {
      const key = el.dataset.key;
      const dm = el.dataset.dm || '';
      if (key) {
        loopsViewState().taskMechFilter = dm;
        loopsViewState().taskStatus = '全部';
        state.tab[key] = '检验任务';
        render();
      }
    } else if (action === 'loop-member-filter') {
      loopsViewState().memberFilter = el.dataset.value || '全部';
      render();
    } else if (action === 'loop-task-status') {
      loopsViewState().taskStatus = el.dataset.value || '全部';
      render();
    } else if (action === 'loop-task-clear-dm') {
      loopsViewState().taskMechFilter = '';
      render();
    }
  });

  document.addEventListener('input', e => {
    if (e.target && e.target.id === 'loop-member-search') {
      const pos = e.target.selectionStart;
      loopsViewState().memberQuery = e.target.value;
      render();
      const next = document.getElementById('loop-member-search');
      if (next) {
        next.focus();
        try { next.setSelectionRange(pos, pos); } catch (_) { /* ignore */ }
      }
    }
  });
}

export { viewLedgerLoop };
