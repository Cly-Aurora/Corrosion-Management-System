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
      <td><span class="lnk" data-action="toast" data-msg="已打开计划 ${s.id}（原型）">${s.id}</span></td>
      <td>${s.type}</td><td>${s.next}</td><td>${esc(s.desc)}</td><td>${s.circuit}</td>
      <td>${statusChip(s.pending)}</td><td>${s.category}</td><td>${s.last}</td>
      <td>${statusChip(s.status)}</td><td class="num">${s.diff}</td><td class="num">${s.interval}</td>
      ${bars}
      <td>RBI-冗余</td>
    </tr>`;
  }).join('');
  return `<div class="gridwrap">
    <div class="gridtools">${['新增', '删除', '复制', '筛选', '上传', '下载', '模板'].map((n, i) => `<span class="ti" data-action="toast" data-msg="原型未启用「${n}」">${['＋', '－', '⧉', '▤', '⇪', '⇩', '⌗'][i]}</span>`).join('')}
      <span class="tsep"></span><span class="gsearch"><input placeholder="输入关键字"><span class="mag">⌕</span></span></div>
    <div class="grid-scroll">
      <table class="grid" style="min-width:1180px">
        <thead><tr>
          <th style="width:30px"></th><th>计划号</th><th>计划类型</th><th>下次检验日期</th><th>说明</th>
          <th>回路</th><th>待处理</th><th>类别</th><th>上次检验日期</th><th>状态</th><th>差值</th><th>剩余间隔</th>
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
  const cols = [
    { label: '', w: '26px' }, { label: '监测点', w: '60px' }, { label: '描述' }, { label: '类型', w: '52px' },
    { label: '更新厚度', w: '78px' }, { label: '要求检验方法', w: '96px' },
    { label: '实测值 (mm)', w: '92px' }, { label: '特征壁厚', w: '78px' },
    { label: '位置', w: '62px' }, { label: '最大腐蚀速率', w: '92px' },
    { label: '上次测量日期', w: '100px' }, { label: '上次测量值 (mm)', w: '108px' },
    { label: '图号', w: '88px' }, { label: 'EVA 行', w: '58px' }, { label: 'EVA 列', w: '58px' }
  ];
  const rows = DB.cmls.map(c => `<tr>
    <td><span class="pen">✎</span></td>
    <td><span class="lnk" data-action="toast" data-msg="已打开监测点 ${c.name}（原型）">${c.name}</span></td>
    <td>${c.desc}</td><td>${c.type}</td>
    <td class="num">${c.renewal.toFixed(2)}</td><td>${c.method}</td>
    <td class="num">${c.measuredJit || '2.4'}</td><td class="num">${c.charTk.toFixed(2)}</td>
    <td>${c.position}</td><td class="num">${c.maxCr.toFixed(2)}</td>
    <td>${c.lastDate}</td><td class="num"><span class="tag-y">${c.lastValue.toFixed(3)}</span></td>
    <td>${c.drawing}</td><td class="num">${c.evaRow}</td><td class="num">${c.evaCol}</td>
  </tr>`).join('');
  return `<div class="gridwrap">
    <div class="gridtools">${['新增', '删除', '复制', '筛选', '上传', '下载', '模板', '图表'].map((n, i) => `<span class="ti" data-action="toast" data-msg="原型未启用「${n}」">${['＋', '－', '⧉', '▤', '⇪', '⇩', '⌗', '◫'][i]}</span>`).join('')}
      <span class="tsep"></span><span class="gsearch"><input placeholder="输入关键字" data-filter="cml"><span class="mag">⌕</span></span></div>
    <div class="grid-scroll"><table class="grid" id="cml" style="min-width:1120px">
      <thead><tr>${cols.map(c => `<th style="width:${c.w || 'auto'}">${c.label}</th>`).join('')}</tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <div class="gridfoot"><span>每页条数</span><span class="pager"><b>25</b> ▾</span></div>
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

function corrosionMiniTable() {
  return `<table class="plain" style="max-width:560px;margin-top:8px;font-size:10.5px">
    <tr><th style="width:200px">内部 / 外部</th><th>数值</th></tr>
    <tr><td>内部</td><td>碳钢 + 内衬金属复合层</td></tr>
    <tr><td>外部</td><td>碳钢</td></tr>
    <tr><td>典型操作温度</td><td>最低 -0.5 / 最高 160</td></tr>
  </table>`;
}

function dmMiniTable() {
  return `<div class="gridwrap"><table class="grid">
    <thead><tr><th style="width:26px"></th><th>降级机制</th><th>代码</th><th>类别</th><th class="num">缓解后速率</th><th class="num">未缓解速率</th><th class="num">屏障</th><th>状态</th></tr></thead>
    <tbody>${DB.dms.map(d => `<tr>
      <td><span class="pen">✎</span></td>
      <td><span class="lnk" data-action="go" data-hash="#/loop/INPEXS4-CEMD"><b>${esc(d.name)}</b></span></td>
      <td>${d.code}</td><td>${d.category}</td><td class="num">${d.mitigated.toFixed(2)}</td><td class="num">${d.unmitigated.toFixed(2)}</td>
      <td class="num">${d.barriers}</td><td>${statusChip(d.status === 'green' ? '绿色' : d.status === 'amber' ? '琥珀色' : '黄色')}</td>
    </tr>`).join('')}</tbody></table>
    <div class="gridfoot"><span>每页条数</span><span class="pager"><b>25</b> ▾</span></div></div>`;
}

function iowMiniTable() {
  return `<div class="gridwrap"><table class="grid">
    <thead><tr><th style="width:26px"></th><th>变量</th><th>PI 位号</th><th>PI 描述</th><th>PI 数值</th><th>完整性下限</th><th>完整性上限</th><th>测量频率</th><th>分级</th><th>状态</th></tr></thead>
    <tbody>${DB.iows.map(i => `<tr>
      <td><span class="pen">✎</span></td><td>${i.variable}</td><td>${i.tag}</td><td>${esc(i.desc)}</td><td class="num">${i.value}</td>
      <td class="num">${i.iMin || '—'}</td><td class="num">${i.iMax || '—'}</td><td>${i.freq}</td><td>${i.classification}</td>
      <td>${statusChip(i.status === 'green' ? '已连接' : i.status === 'amber' ? '未关联' : '超限')}</td>
    </tr>`).join('')}</tbody></table>
    <div class="gridfoot"><span>每页条数</span><span class="pager"><b>25</b> ▾</span></div></div>`;
}

function dashMenuHTML(cur) {
  return `<div class="dashmenu">
    <div class="dmsearch"><input placeholder="搜索视图" data-filter="dashitems" autofocus><span class="mag">⌕</span></div>
    <div class="dmlist" id="dashitems">
      ${DASH_VIEWS.map(v => `<div class="dmitem ${v.id === cur.id ? 'active' : ''}" data-search="${esc(v.label)}" data-action="dash-pick" data-dash="${v.id}">
        <span class="dmi"></span>${esc(v.label)}${v.id === cur.id ? '<span class="dchk">✓</span>' : ''}
      </div>`).join('')}
    </div>
  </div>`;
}

function emptyDashboard(v) {
  return `<div style="padding:40px 12px;text-align:center">
    <div style="font-size:13px;color:#4a5560;margin-bottom:6px">「${esc(v.label)}」视图尚未配置组件</div>
    <div class="small">真实系统中该视图由用户自行搭建，可从「新建演示视图」开始。</div>
    <div style="margin-top:14px"><button class="btn" data-action="toast" data-msg="视图编辑器未包含在本原型中">配置此视图</button></div>
  </div>`;
}

/* ---------------- 巡检视图（Inspector） ---------------- */

export { defRows, hxDiagram, scheduleTable, cmlGrid, measurementSetGrid, circuitSpecsInner, corrosionMiniTable, dmMiniTable, iowMiniTable, dashMenuHTML, emptyDashboard };
