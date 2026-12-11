/* loop —— 从 app.js 拆出的视图域 */
import DB from '../data/db.js';
import { state } from '../core/store.js';
import { esc, statusChip, crumbs, pageHead, tabsHTML, section, grid } from '../core/ui.js';
import { defRows, corrosionMiniTable, dmMiniTable, iowMiniTable } from './shared.js';
import { registerRoutes } from '../core/router.js';
import { viewLedgerLoop } from './loop-ledger.js';

function viewLoopList() {
  const rows = DB.loops.map(l => `<tr>
    <td><span class="chk"></span></td>
    <td><span class="lnk" data-action="go" data-hash="#/loop/${l.id}">${l.id}</span></td>
    <td>${esc(l.name)}</td><td>${esc(l.parent)}</td><td>${l.area}</td>
    <td>${l.active ? '☑' : '☐'}</td><td class="num">${l.dms == null ? '—' : l.dms}</td><td class="num">${l.barriers == null ? '—' : l.barriers}</td>
    <td>${statusChip(l.status)}</td><td>${esc(l.modified)}</td></tr>`).join('');
  return `${crumbs('腐蚀回路清单', DB.orgPath)}
  ${pageHead('腐蚀回路清单', { close: false, extra: `<button class="btn primary" data-action="modal" data-modal="newLoop">＋ 新建腐蚀回路</button>` })}
  <div class="pad"><div class="gridtools">
    ${['新增', '删除', '复制', '筛选', '上传', '下载'].map((n, i) => `<span class="ti" data-action="toast" data-msg="原型未启用「${n}」">${['＋', '－', '⧉', '▤', '⇪', '⇩'][i]}</span>`).join('')}
    <span class="tsep"></span><span class="gsearch"><input placeholder="输入关键字" data-filter="loops"><span class="mag">⌕</span></span>
  </div>
  <div class="gridwrap"><table class="grid" id="loops">
    <thead><tr><th style="width:30px"></th><th>腐蚀回路编号</th><th>腐蚀回路名称</th><th>父单元</th><th>区域</th><th>启用</th><th class="num">降级机制</th><th class="num">屏障</th><th>状态</th><th>最后修改</th></tr></thead>
    <tbody>${rows}</tbody>
  </table><div class="gridfoot"><span>共 ${DB.loops.length} 条记录 — 全局库上限 1,000 条</span><span class="pager"><b>25</b> ▾</span></div></div></div>`;
}

function viewLoop(id) {
  const l = DB.loops.find(x => x.id === id) || DB.loops[0];
  if (l.ledger) return viewLedgerLoop(l);
  const key = 'loop:' + id;
  const active = state.tab[key] || '详情';
  const items = ['详情', '回路描述', '工艺描述', '腐蚀描述', '运行历史', '降级历史', '潜在降级机制', '操作窗口', '降级管理', '部件/风险评估', '建议', '附件'];
  let body = '';
  if (active === '详情') body = loopDetails(l);
  else if (active === '回路描述') body = `<div class="pad">${section('回路描述', `<p style="max-width:110ch;line-height:1.75;color:#3c4753">${esc(DB.loopDetail.description)}</p>`)}</div>`;
  else if (active === '工艺描述') body = `<div class="pad">${section('工艺描述', `<p style="max-width:110ch;line-height:1.75;color:#3c4753">${esc(DB.loopDetail.process)}</p><div class="mt10"><button class="btn sm">展开更多</button></div>`)}</div>`;
  else if (active === '腐蚀描述') body = loopCorrosion();
  else if (active === '操作窗口') body = loopIow();
  else if (active === '降级管理') body = loopDm();
  else if (active === '部件/风险评估') body = loopComponents();
  else body = `<div class="pad"><div class="empty">「<b>${esc(active)}</b>」暂无记录。</div></div>`;

  return `${crumbs('腐蚀回路清单', [...DB.orgPath, l.id])}
    ${pageHead(`腐蚀回路详情：${l.id}`, { edit: true, print: true, extra: `<button class="btn ghost-blue" data-action="toast" data-msg="复制腐蚀管理框架到其它回路（模拟）">复制腐蚀管理框架到其它回路</button>` })}
    ${tabsHTML(items, active, key)}
    <div style="padding:0 12px 16px">${body}</div>`;
}

function loopDetails(l) {
  return `
  <div style="display:flex;justify-content:flex-end;gap:6px;margin:6px 0">
    <span class="chip amber">● ${esc(l.status)}</span>
  </div>
  ${section('详情', defRows([
    { k: '产品 ID / 项目', v: l.product }, { k: '腐蚀回路编号', v: `<span class="tag-y">${l.id}</span>` },
    { k: '层级', v: `<span class="link">${esc(l.hierarchy)}</span>` }, { k: '腐蚀回路名称', v: `<span class="tag-y">${l.name}</span>` },
    { k: '启用', v: l.active ? '☑' : '☐' }, { k: '生效日期', v: l.effective },
    { k: '区域', v: l.area }, { k: '回路颜色', v: `<span class="sq" style="background:${l.color};width:14px;height:14px"></span>` },
    { k: '关联回路', v: esc(l.connected) }, { k: '回路材质', v: esc(l.material) }
  ]), { meta: `最后修改 <b>${esc(l.modified)}</b>`, tools: '<a class="title-link" data-action="toast" data-msg="原型未开放行内编辑">编辑</a>' })}
  ${section('回路描述', `<p style="max-width:110ch;line-height:1.7;color:#3c4753">${esc(DB.loopDetail.description)}</p><div class="mt10"><button class="btn sm" data-action="toast" data-msg="已展开完整描述（模拟）">展开更多</button></div>`, { meta: `最后修改 <b>${esc(l.modified)}</b>`, tools: '<a class="title-link" data-action="toast" data-msg="原型未开放行内编辑">编辑</a>', key: 'loop-desc' })}
  ${section('工艺描述', `<p style="max-width:110ch;line-height:1.7;color:#3c4753">${esc(DB.loopDetail.process)}</p><div class="mt10"><button class="btn sm" data-action="toast" data-msg="已展开完整描述（模拟）">展开更多</button></div>`, { meta: `最后修改 <b>${esc(l.modified)}</b>`, tools: '<a class="title-link" data-action="toast" data-msg="原型未开放行内编辑">编辑</a>', key: 'loop-proc' })}
  ${section('腐蚀描述', `<p style="color:#3c4753">${esc(DB.loopDetail.corrosion)}</p>${corrosionMiniTable()}`, { meta: `最后修改 <b>${esc(l.modified)}</b>`, tools: '<a class="title-link" data-action="toast" data-msg="原型未开放行内编辑">编辑</a>', key: 'loop-corr' })}
  ${section('运行历史', '', { collapsed: true })}
  ${section('降级历史', '', { collapsed: true })}
  ${section('潜在降级机制', dmMiniTable(), { meta: '3 个降级机制', tools: '<span class="tool">＋</span><span class="tool">▤</span>' })}
  ${section('完整性操作窗口', iowMiniTable(), { meta: '3 个窗口', tools: '<span class="tool">＋</span><span class="tool">⌗</span>' })}`;
}

function loopCorrosion() {
  return `<div class="pad">${section('腐蚀描述', `<p style="color:#3c4753">${esc(DB.loopDetail.corrosion)}</p>${corrosionMiniTable()}`)}</div>`;
}

function loopIow() {
  const tab = UI.iowTab || 'iow';
  const cols = ['变量', '计量单位', 'PI 位号', 'PI 描述', 'PI 工程单位', 'PI 数值', '数值时间', '测量位置',
    '目标下限', '目标上限', '完整性下限', '完整性上限', '测量频率', '复核频率', 'RWC',
    '限值类型', '限值分级', '单次超限最长时间', '累计超限最长时间'];
  const head = cols.map(c => `<th style="white-space:nowrap">${c}</th>`).join('');
  const rows = DB.iows.map(i => `<tr>
    <td>${esc(i.variable)}</td><td>${esc(i.unit)}</td><td>${esc(i.tag)}</td><td>${esc(i.desc)}</td>
    <td>${esc(i.engUnit)}</td><td class="num y">${esc(i.value)}</td><td>${'02/11/2020 04:18 PM'}</td>
    <td>${esc(i.location || '—')}</td>
    <td class="num">${i.tMin || '—'}</td><td class="num">${i.tMax || '—'}</td>
    <td class="num">${i.iMin || '—'}</td><td class="num">${i.iMax || '—'}</td>
    <td>${esc(i.freq)}</td><td>${esc(i.excFreq || '—')}</td><td>${esc(i.rwc || '—')}</td>
    <td>${esc(i.limitType || '—')}</td><td>${esc(i.classification)}</td>
    <td>${esc(i.maxSingle || '—')}</td><td>${esc(i.maxCum || '—')}</td>
  </tr>`).join('');
  const ganttRows = DB.iows.map((i, idx) => {
    const bars = idx === 0
      ? [[8, 14, '#c0504d'], [26, 9, '#e8a33d'], [44, 6, '#e8d64a'], [64, 11, '#c0504d']]
      : idx === 1
        ? [[12, 8, '#e8d64a'], [40, 12, '#e8a33d'], [72, 7, '#e8d64a']]
        : [[18, 10, '#c0504d'], [52, 8, '#e8a33d']];
    return `<div class="grow">
      <div class="glab">${esc(i.variable)}</div>
      <div class="gtrack">${bars.map(([l, w, c]) => `<span style="left:${l}%;width:${w}%;background:${c}"></span>`).join('')}</div>
      <div class="gnum">${bars.length} 次</div>
    </div>`;
  }).join('');
  return `<div class="pad">
    <div class="subnav">
      <a class="${tab === 'iow' ? 'on' : ''}" data-action="iow-tab" data-tab="iow">完整性操作窗口（Integrity Operating Windows）</a>
      <a class="${tab === 'exc' ? 'on' : ''}" data-action="iow-tab" data-tab="exc">超限（Exceedances）</a>
      <span class="right">
        <button class="btn sm" data-action="toast" data-msg="已拉取 PI 实时值（模拟）">⟳ Get PI Values</button>
        <button class="btn sm" data-action="toast" data-msg="已复制 IOW 到其它回路（模拟）">Copy IOW</button>
      </span>
    </div>
    ${tab === 'iow' ? `
      <div class="msg warn" style="margin:8px 0"><span class="ic">⚠</span><span>根据所选屏障类型，系统推荐了可用的 IOW 变量：点 <b>＋</b> 查看并按屏障分组勾选。</span></div>
      <div class="flexline" style="margin:6px 0">
        <button class="btn sm primary" data-action="toast" data-msg="已打开「建议变量」弹窗（原型）：Temperature - centigrade / pH / Conductivity / Calcium Ca2+ / Oxygen O2">＋ 完整性操作窗口</button>
        <span class="small">字段完整、已接入 PI 且已关联屏障的位号显示为绿色；未关联屏障显示为琥珀色。</span>
      </div>
      ${section('完整性操作窗口', `
        <div class="gridwrap"><div class="grid-scroll"><table class="grid" style="min-width:1600px">
          <thead><tr>${head}</tr></thead><tbody>${rows}</tbody>
        </table></div><div class="gridfoot"><span>每页 25 条 · 共 ${DB.iows.length} 条</span><span class="pager"><b>1</b></span></div></div>`,
    { key: 'iow-table' })}` : `
      <div class="flexline" style="margin:8px 0">
        <span class="small">从</span><input type="text" value="2025-11-15" style="height:24px;border:1px solid #cfd8e0;border-radius:2px;padding:0 6px">
        <span class="small">到</span><input type="text" value="2025-12-10" style="height:24px;border:1px solid #cfd8e0;border-radius:2px;padding:0 6px">
        <button class="btn sm" data-action="toast" data-msg="已按所选区间重新筛选超限（模拟）">show</button>
        <span class="right"><button class="btn sm primary" data-action="toast" data-msg="已重算超限（模拟）">⟳ Recalculate exceedances</button></span>
      </div>
      ${section('超限甘特（Exceedances）', `
        <div class="gantt">${ganttRows}</div>
        <div class="legend" style="margin-top:6px"><span><i style="background:#c0504d"></i>超出完整性限值</span><span><i style="background:#e8a33d"></i>超出目标限值</span><span><i style="background:#e8d64a"></i>接近限值</span></div>`,
    { meta: '所选区间 2025-11-15 → 2025-12-10' })}
      ${section('超限记录', `<div class="gridwrap"><table class="grid">
        <thead><tr><th>PI 位号</th><th>变量</th><th>开始</th><th>结束</th><th>持续</th><th>限值</th><th>最大值</th><th>异常代码</th></tr></thead>
        <tbody>
          <tr><td>PI-2041A</td><td>pH 值</td><td>2025-11-02 03:10</td><td>2025-11-02 06:40</td><td>3 小时 30 分</td><td>完整性下限 5.0</td><td class="num">4.62</td><td><span class="chip red">EXC-02</span></td></tr>
          <tr><td>AI-2050</td><td>氯离子</td><td>2025-10-18 21:05</td><td>2025-10-19 04:05</td><td>7 小时 00 分</td><td>完整性上限 35</td><td class="num">41.2</td><td><span class="chip amber">EXC-01</span></td></tr>
        </tbody></table></div>`, { meta: '2 次超限', key: 'exc-tab' })}`}
  </div>`;
}

function loopDm() {
  const view = UI.dmLoopView || 'board';
  const dmCard = (d) => `<div class="dmcard">
    <div class="dmh"><b>${esc(d.code)}</b><span class="small">${esc(d.name)}</span>
      <span class="right"><span class="lnk" data-action="go" data-hash="#/barriers?dm=${esc(d.code)}" title="查看该降级机制下的屏障">屏障 ${d.barriers} ›</span><span class="ic" data-action="toast" data-msg="已复制降级机制（模拟）">⧉</span><span class="ic" data-action="toast" data-msg="删除需权限（原型）">✕</span></span></div>
    <div class="dmb">
      <div class="kv2"><span>Type</span><b>${d.category === '老化相关' ? 'Age Related' : d.category === '内部' ? 'Non Age Related' : 'Strategy Based'}</b></div>
      <div class="kv2"><span>Group</span><b>${d.category === '外部' ? 'EXTERNAL CORROSION' : d.category === '老化相关' ? 'STRESS CORROSION CRACKING' : 'THINNING: CORROSION, EROSION, ETC.'}</b></div>
      <div class="grp">Corrosion rates</div>
      <div class="kv2"><span>Mitigated CR</span><b>${d.mitigated.toFixed(2)} <i>mm/yr</i></b></div>
      <div class="kv2"><span>Unmitigated CR</span><b>${d.unmitigated.toFixed(2)} <i>mm/yr</i></b></div>
      <div class="kv2"><span>Worst SCR</span><b>0.20 <i>mm/yr</i></b></div>
      <div class="kv2"><span>Actual CR</span><b>${(d.actualCr || 0.12).toFixed(3)} <i>mm/yr</i></b>
        <span class="chip blue">${esc(d.circuit || 'C-000199-A')}</span></div>
      <div class="grp">NID</div>
      <div class="kv2"><span>MII</span><b>${d.mii || '5'} <i>yrs</i></b></div>
      <div class="grp">Strategy</div>
      <div class="kv2"><span>Driving CCAM</span><b>None</b></div>
      <div class="kv2"><span>Worst RBI</span><b>IS-4 (M)</b> <span class="chip blue">${esc(d.circuit || 'C-000199-A')}</span></div>
      <div class="grp">Common barrier types</div>
      <label class="chkline"><input type="checkbox" ${d.status === 'green' ? 'checked' : ''}> D-01 - coating or painting</label>
      <label class="chkline"><input type="checkbox"> M-02 - resistant material</label>
      <label class="chkline"><input type="checkbox"> C-05 - pH control</label>
      <div class="dmf"><span class="lnk" data-action="modal" data-modal="addBarrier">✚ Add new Barrier</span>
        <span class="right small">${d.barriers} 个屏障</span></div>
    </div>
  </div>`;
  return `<div class="pad">
    <div class="subnav">
      <a class="${view === 'board' ? 'on' : ''}" data-action="dm-view" data-view="board">Board</a>
      <a class="${view === 'grid' ? 'on' : ''}" data-action="dm-view" data-view="grid">Grid</a>
      <span class="right small">指标最近计算：2020-11-22 · <span class="lnk" data-action="toast" data-msg="已重算指标（模拟）">⟳ 重算</span></span>
    </div>
    <div class="flexline" style="margin:8px 0">
      <button class="btn primary sm" data-action="modal" data-modal="addDm">＋ 降级机制</button>
      <button class="btn sm" data-action="modal" data-modal="addBarrier">＋ 添加屏障</button>
      <button class="btn sm" data-action="toast" data-msg="已复制降级机制（模拟）">Copy DM</button>
      <span class="right small">屏障状态由配置的指标自动计算。</span>
    </div>
    ${view === 'board'
      ? `<div class="dmgrid">${DB.dms.map(dmCard).join('')}</div>
         <div class="small" style="margin-top:8px">左侧为降级机制卡片；点击 Add new Barrier 可继续添加屏障。切到 Grid 可看表格视图。</div>`
      : section('降级管理（Grid）', `
          <div class="gridwrap"><table class="grid">
            <thead><tr><th>Corr. L. Number</th><th>名称</th><th>工厂</th><th>屏障风险</th><th>降级机制</th><th class="num">M. Corr mm/yr</th><th class="num">U. Corr mm/yr</th><th>状态</th><th>屏障</th><th>材质</th></tr></thead>
            <tbody>${DB.dms.map((d, i) => `<tr>
              <td><span class="lnk" data-action="go" data-hash="#/loop/INPEXS4-CEMD">INPEXS4-CEMD</span></td>
              <td>CMF0000${2790 + i}</td><td>培训装置</td>
              <td><span class="chip blue">${['B3', 'A4', 'B2'][i] || 'B3'}</span></td>
              <td>${esc(d.code)}</td><td class="num">${d.mitigated.toFixed(2)}</td><td class="num">${d.unmitigated.toFixed(2)}</td>
              <td>${statusChip(d.status === 'green' ? '绿色' : d.status === 'amber' ? '琥珀色' : '黄色')}</td>
              <td>${['D-01: coating or painting', 'M-02: resistant material', 'C-05: pH control'][i] || '—'}</td>
              <td>碳钢</td></tr>`).join('')}</tbody>
          </table></div>`, { meta: '3 个降级机制' })}`;
}

function loopComponents() {
  return `<div class="pad">${section('部件/风险评估',
    grid({
      id: 'looprbi',
      columns: [{ label: '部件' }, { label: '回路' }, { label: '失效模式' }, { label: '最差关键度' }, { label: '评估编号' }, { label: '状态' }],
      rows: DB.components.map(c => `<tr><td>${esc(c.name)}</td><td>${c.loop}</td><td>${c.fm}</td><td>${c.critical}</td><td>${c.rbi}</td><td>${statusChip(c.rbi)}</td></tr>`)
    }))}</div>`;
}

/* ---------------- 腐蚀管理看板 ---------------- */

registerRoutes({
  loops: () => viewLoopList(),
  loop: p => viewLoop(p[1])
});
