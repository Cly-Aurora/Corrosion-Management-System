/* shared —— 从 app.js 拆出的视图域 */
import DB from '../data/db.js';
import { esc, statusChip, grid } from '../core/ui.js';

function defRows(pairs, cols = 2) {
  const cells = [];
  pairs.forEach(p => {
    if (p.full) { cells.push(`<div class="k">${p.k}</div><div class="v" style="grid-column:span ${cols * 2 - 1}">${p.v}</div>`); return; }
    cells.push(`<div class="k">${p.k}</div><div class="v">${p.v}</div>`);
  });
  return `<div class="deflist">${cells.join('')}</div>`;
}

function triggerCellHTML(t) {
  const type = t.triggerType || '人工创建';
  const cls = {
    'IOW越界': 'red',
    '腐蚀速率超阈值': 'amber',
    '腐蚀速率突增': 'red',
    '单次壁厚骤降': 'amber',
    '半寿命预警': 'amber',
    '未覆盖机理': 'blue',
    '人工创建': 'grey'
  }[type] || 'grey';
  const evidence = Array.isArray(t.triggerEvidence) ? t.triggerEvidence : [];
  const items = evidence.slice().reverse().map(ev => {
    const summary = ev.summary || ev.message || ev.type || '触发记录';
    return `<li title="${esc(ev.detectedAt || '')}">${esc(summary)}</li>`;
  }).join('');
  const dismissed = t.status === '已驳回'
    ? `<div class="cell-sub">已归档：${esc(t.dismissReason || '误报驳回')}</div>`
    : '';
  const empty = type === '人工创建' ? '工程师手工创建任务' : (type === '未覆盖机理' ? '识别到未覆盖的损伤机理' : '暂无补充快照');
  return `<div class="trigger-cell"><span class="trigger-badge ${cls}">${esc(type)}</span>${dismissed}${items ? `<ul class="trigger-evidence">${items}</ul>` : `<div class="cell-sub">${esc(empty)}</div>`}</div>`;
}

function hxDiagram(highlight = []) {
  let tubes = '';
  for (let r = 1; r <= 4; r++) {
    let row = `<span class="rlab">${r} 行</span>`;
    for (let c = 1; c <= 5; c++) {
      const i = (r - 1) * 5 + c;
      row += `<span class="hx-tube ${highlight.includes(i) ? 'hl' : ''}" title="第 ${r} 行第 ${c} 列"></span>`;
    }
    tubes += `<div class="hxrow">${row}</div>`;
  }
  return `<div class="hxpanel">
    <div class="hxhead">管板总览 <span class="tools"><span>⤢</span><span>⛶</span><span>⚙</span></span></div>
    <div class="hxgrid">${tubes}<div class="hxlabel">管板 — 4 行 × 5 列</div></div>
  </div>`;
}

function scheduleTable() {
  const years = [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026];
  const rows = DB.schedules.map(s => {
    const start = years.indexOf(2019 + (s.id.length % 3));
    const len = 2;
    const bars = years.map((y, i) => i === start ? `<td colspan="${len}" class="tlcell"><div class="tlbar">${esc(s.desc.slice(0, 4))}</div></td>` : (i > start && i < start + len ? '' : '<td style="width:44px"></td>')).join('');
    return `<tr>
      <td><span class="chk"></span></td>
      <td>${esc(s.id)}</td>
      <td>${s.type}</td><td>${s.next}</td><td>${esc(s.desc)}</td><td>${s.circuit}</td>
      <td>${statusChip(s.pending)}</td><td>${s.category}</td><td>${s.last}</td>
      <td>${statusChip(s.status)}</td><td class="num">${s.diff}</td><td class="num">${s.interval}</td>
      ${bars}
      <td>RBI-冗余</td>
    </tr>`;
  }).join('');
  return `<div class="gridwrap">
    <div class="gridtools"><span class="gsearch"><input placeholder="输入关键字"><span class="mag">⌕</span></span></div>
    <div class="grid-scroll">
      <table class="grid" style="min-width:1180px">
        <thead><tr>
          <th style="width:30px"></th><th>计划号</th><th>计划类型</th><th>下次检验日期</th><th>说明</th>
          <th>回路</th><th>待处理</th><th>类别</th><th>上次检验日期</th><th>状态</th><th class="num">差值</th><th class="num">剩余间隔</th>
          ${years.map(y => `<th style="width:44px;text-align:center">${y}</th>`).join('')}
          <th>计划驱动因素</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <div class="gridfoot"><span>每页条数</span><span class="pager"><b>25</b> ▾</span></div>
  </div>`;
}

function cmlGrid() {
  const ledgerText = value => {
    const text = String(value == null ? '' : value).trim();
    return text ? esc(text) : '—';
  };
  const ledgerNumber = (value, digits) => {
    if (value == null || value === '') return '—';
    const number = Number(value);
    return Number.isFinite(number) ? number.toFixed(digits) : '—';
  };
  const cols = [
    { label: '', w: '26px' }, { label: '监测点', w: '60px' }, { label: '描述' }, { label: '类型', w: '52px' },
    { label: '更新厚度', w: '78px', num: true }, { label: '要求检验方法', w: '96px' },
    { label: '台账参考值 (mm)', w: '108px', num: true }, { label: '特征壁厚', w: '78px', num: true },
    { label: '位置', w: '62px' }, { label: '台账参考速率', w: '92px', num: true },
    { label: '台账参考日期', w: '100px' }, { label: '台账参考值 (mm)', w: '108px', num: true },
    { label: '图号', w: '88px' }, { label: 'EVA 行', w: '58px', num: true }, { label: 'EVA 列', w: '58px', num: true }
  ];
  const cmls = Array.isArray(DB.cmls) ? DB.cmls : [];
  const rows = cmls.map(c => `<tr data-cml-name="${esc(c && c.name != null ? c.name : '')}">
    <td><span class="pen">✎</span></td>
    <td>${esc(c && c.name != null ? c.name : '')}</td>
    <td>${ledgerText(c && c.desc)}</td><td>${ledgerText(c && c.type)}</td>
    <td class="num">${ledgerNumber(c && c.renewal, 2)}</td><td>${ledgerText(c && c.method)}</td>
    <td class="num">${ledgerNumber(c && c.lastValue, 3)}</td><td class="num">${ledgerNumber(c && c.charTk, 2)}</td>
    <td>${ledgerText(c && c.position)}</td><td class="num">${ledgerNumber(c && c.maxCr, 2)}</td>
    <td>${ledgerText(c && c.lastDate)}</td><td class="num"><span class="tag-y">${ledgerNumber(c && c.lastValue, 3)}</span></td>
    <td>${ledgerText(c && c.drawing)}</td><td class="num">${ledgerNumber(c && c.evaRow, 0)}</td><td class="num">${ledgerNumber(c && c.evaCol, 0)}</td>
  </tr>`).join('');
  return `<div class="gridwrap">
    <div class="gridtools"><span class="gsearch"><input placeholder="输入关键字" data-filter="cml"><span class="mag">⌕</span></span></div>
    <div class="grid-scroll"><table class="grid" id="cml" style="min-width:1120px">
      <thead><tr>${cols.map(c => `<th${c.num ? ' class="num"' : ''} style="width:${c.w || 'auto'}">${c.label}</th>`).join('')}</tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <div class="gridfoot"><span>每页条数</span><span class="pager"><b>25</b> ▾</span></div>
    <div class="gridfoot" data-cml-ledger-note><span>台账字段仅历史参考，不参与四来源实测/速率；来源化测厚见设备详情→测厚点位及趋势。</span></div>
  </div>`;
}

function measurementSetGrid() {
  return grid({
    id: 'mset',
    columns: [{ label: '', w: '26px' }, { label: '测量集' }, { label: '说明' }, { label: '状态' }, { label: '创建时间' }, { label: '创建人' }, { label: '导入日期' }, { label: '技术员' }, { label: '更新人' }],
    rows: DB.measurementSets.map(m => `<tr>
      <td><span class="pen">✎</span></td><td><span class="lnk">${m.id}</span></td><td>${m.desc}</td><td>${statusChip(m.status)}</td>
      <td>${m.created}</td><td>${m.by}</td><td>${m.imported}</td><td>${m.technician}</td><td>${m.updatedBy}</td>
    </tr>`),
    tools: false
  });
}

function circuitSpecsInner() {
  const specs = [['腐蚀', '腐蚀裕量', '', 'mm', '3.00'], ['腐蚀', '材质', '', '', '碳钢'], ['设计', '设计压力', '', 'bar(g)', '18.5'], ['设计', '设计温度', '', '°C', '160']];
  return `<div class="gridwrap"><table class="grid">
    <thead><tr><th style="width:26px"></th><th>类别</th><th>名称</th><th>限定</th><th>单位</th><th>数值</th></tr></thead>
    <tbody>${specs.map(s => `<tr><td><span class="pen">✎</span></td><td>${s[0]}</td><td>${s[1]}</td><td>${s[2] || '—'}</td><td>${s[3] || '—'}</td><td>${s[4]}</td></tr>`).join('')}
    <tr><td><span class="pen">✎</span></td><td>部件</td><td>化学成分</td><td></td><td></td><td><span class="chip grey">＋</span></td></tr></tbody>
  </table><div class="gridfoot"><span>每页条数</span><span class="pager"><b>25</b> ▾</span></div></div>`;
}

export { defRows, triggerCellHTML, hxDiagram, scheduleTable, cmlGrid, measurementSetGrid, circuitSpecsInner };
