/* circuit —— 从 app.js 拆出的视图域 */
import DB from '../data/db.js';
import { state } from '../core/store.js';
import { use } from '../core/registry.js';
import { esc, statusChip, crumbs, pageHead, tabsHTML, section, grid } from '../core/ui.js';
import { defRows, hxDiagram, scheduleTable, cmlGrid, measurementSetGrid, circuitSpecsInner } from './shared.js';
import { registerRoutes } from '../core/router.js';

function circuitMeasureSets(c) {
  return `<div class="pad">${section('测量集', measurementSetGrid(), { meta: '3 个测量集' })}</div>`;
}

function viewCircuitList() {
  const rows = DB.circuits.map(c => `<tr>
    <td><span class="chk"></span></td>
    <td><span class="lnk" data-action="go" data-hash="#/circuit/${c.id}">${c.id}</span></td>
    <td>${esc(c.name)}</td>
    <td><span class="lnk" data-action="go" data-hash="#/equipment/${c.equipment}">${c.equipment}</span></td>
    <td class="num">${c.cmls}</td><td>${c.material}</td><td>${c.strategy}</td>
    <td>${c.eva ? '<span class="chip green">已启用 EVA</span>' : '<span class="chip grey">未启用 EVA</span>'}</td>
    <td>${statusChip(c.status)}</td>
    <td>${esc(c.lastModified)}</td></tr>`).join('');
  return `${crumbs('回路清单', DB.orgPath)}
  ${pageHead('回路清单', { close: false })}
  <div class="pad"><div class="gridtools">
    ${['新增', '删除', '复制', '筛选', '上传', '下载'].map((n, i) => `<span class="ti" data-action="toast" data-msg="原型未启用「${n}」">${['＋', '－', '⧉', '▤', '⇪', '⇩'][i]}</span>`).join('')}
    <span class="tsep"></span><span class="gsearch"><input placeholder="输入关键字" data-filter="circ"><span class="mag">⌕</span></span>
  </div>
  <div class="gridwrap"><table class="grid" id="circ">
    <thead><tr><th style="width:30px"></th><th>回路编号</th><th>名称</th><th>设备</th><th>监测点</th><th>材质</th><th>策略</th><th>EVA</th><th>状态</th><th>最后修改</th></tr></thead>
    <tbody>${rows}</tbody>
  </table><div class="gridfoot"><span>每页条数</span><span class="pager"><b>25</b> ▾</span></div></div></div>`;
}

function viewCircuit(id) {
  const c = DB.circuits.find(x => x.id === id) || DB.circuits[0];
  const key = 'circ:' + id;
  const active = state.tab[key] || '详情';
  const items = ['详情', '检验计划', '层级', '汇总/消息', '监测点测量历史', '测量集', '规格', '附件'];
  let body = '';
  if (active === '详情') body = circuitDetails(c);
  else if (active === '层级') body = circuitHierarchy(c);
  else if (active === '汇总/消息') body = circuitSummary(c);
  else if (active === '测量集') body = circuitMeasureSets(c);
  else if (active === '规格') body = `<div class="pad">${section('规格', circuitSpecsInner())}</div>`;
  else if (active === '监测点测量历史') body = circuitMeasurementHistory(c);
  else body = `<div class="pad">${section('检验计划', scheduleTable(), { meta: '5 条计划' })}</div>`;
  return `${crumbs('回路清单', [...DB.orgPath, c.id])}
    ${pageHead(`回路详情：${c.id}`, { edit: true, close: true, extra: `<button class="btn ghost-blue" data-action="go" data-hash="#/eva/${c.id}">极值分析</button>` })}
    ${tabsHTML(items, active, key)}
    <div style="padding:0 12px 12px">
      ${body}
    </div>`;
}

function circuitDetails(c) {
  return `
  ${section('详情', `<div style="display:grid;grid-template-columns:1fr 260px;gap:14px">
    <div>
      ${defRows([
        { k: '回路编号', v: c.id }, { k: '材质', v: c.material },
        { k: '回路名称', v: c.name }, { k: '策略', v: c.strategy },
        { k: '设备', v: `<span class="link" data-action="go" data-hash="#/equipment/${c.equipment}">${c.equipment}</span>` },
        { k: '间隔系数', v: c.intervalFactor.toFixed(1) },
        { k: '检验原因', v: '2 类' }, { k: '建议腐蚀速率', v: c.suggestedCr.toFixed(2) + ' mm/年' },
        { k: '启用 EVA', v: c.eva ? '☑' : '☐' }, { k: '管子总数', v: c.tubes || '—' },
        { k: '状态', v: statusChip(c.status) }, { k: '最后修改', v: esc(c.lastModified) }
      ])}
    </div>
    ${hxDiagram([1, 2, 3, 4, 5, 6])}
  </div>`, { meta: esc(c.lastModified), tools: '<span class="tool">✎</span>' })}
  ${use('rbiLinkCard')(c)}
  ${section('条件历史（eCH）', `
    <div class="gridwrap"><table class="grid">
      <thead><tr><th>条件历史</th><th>条件日期</th><th>事件</th><th>说明</th><th>状态</th></tr></thead>
      <tbody>${DB.echs.filter(x => x.equipment === c.equipment).map(x => `<tr>
        <td><span class="lnk" data-action="go" data-hash="#/ech/${x.id}">${x.id}</span></td>
        <td>${x.conditionDate}</td><td>${esc(x.event)}</td><td>${esc(x.description)}</td><td>${statusChip(x.status)}</td>
      </tr>`).join('') || '<tr><td colspan="5" class="empty">该设备暂无条件历史</td></tr>'}</tbody>
    </table></div>
    <div class="flexline" style="margin-top:8px"><button class="btn sm" data-action="go" data-hash="#/ech/ECH-0001285">打开最新 eCH（检验录入）</button></div>`, { key: 'circ-ech' })}
  ${section('汇总/消息', `
    <div class="msg warn"><span class="ic">⚠</span><span>未发现分层剥离，壁厚均高于更新厚度。有 1 个监测点接近更新厚度下限，请复核检验计划。</span></div>
    <div class="msg info"><span class="ic">ⓘ</span><span>20 个监测点中有 2 个从未测量。<a href="javascript:void 0" data-action="toast" data-msg="已打开测量集（原型）">打开测量集</a></span></div>`, { key: 'circ-sum' })}
  ${section('监测点清单', cmlGrid(), { meta: '20 个监测点', tools: '<span class="tool">＋</span><span class="tool">⇪</span><span class="tool">⇩</span><span class="tool">⌗</span>' })}
  ${section('测量集', measurementSetGrid(), { meta: '3 个测量集', tools: '<span class="tool">＋</span><span class="tool">⇪</span><span class="tool">⇩</span>' })}
  ${section('规格', circuitSpecsInner(), { key: 'circ-specs' })}`;
}

function circuitHierarchy(c) {
  return `<div class="pad">${section('层级',
    `<div class="flexline" style="margin-bottom:6px"><button class="btn sm">＋ 新建回路</button><button class="btn sm">＋ 新建部件</button></div>
    <div class="gridwrap"><table class="grid">
      <thead><tr><th style="width:26px"></th><th>设备</th><th>回路</th><th>部件</th><th>名称</th><th>类型</th><th>材质</th><th>启用</th><th class="num">监测点数</th></tr></thead>
      <tbody>
        <tr class="yellowrow"><td><span class="pen">✎</span></td><td>${c.equipment}</td><td>${c.id}</td><td></td><td>${esc(c.name)}</td><td>回路</td><td>${c.material}</td><td>☑</td><td class="num">${c.cmls}</td></tr>
        ${DB.rbi.map(r => `<tr><td><span class="pen">✎</span></td><td>${c.equipment}</td><td>${c.id}</td><td>${esc(r.component)}</td><td>${esc(r.component)}</td><td>部件</td><td>${c.material}</td><td>☑</td><td class="num">—</td></tr>`).join('')}
      </tbody></table><div class="gridfoot"><span>每页条数</span><span class="pager"><b>25</b> ▾</span></div></div>`)}</div>`;
}

function circuitSummary(c) {
  return `<div class="pad">
    <div class="msg warn"><span class="ic">⚠</span><span>1 条消息 — 监测点 118 的剩余寿命不足 2 年。</span></div>
    <div class="msg info"><span class="ic">ⓘ</span><span>上次计算：2020-01-22 09:10:42 · 下次检验日期 2025-08-21（由 EVA 驱动）。</span></div>
    ${section('计算汇总', `<div class="gridwrap"><table class="grid">
      <thead><tr><th>方法</th><th>腐蚀速率（mm/年）</th><th>剩余寿命（年）</th><th>间隔系数</th><th>下次检验</th><th>驱动项</th></tr></thead>
      <tbody>
        <tr><td>IMS 标准法</td><td class="num">0.12</td><td class="num">2.4</td><td class="num">1.00</td><td>2025-08-21</td><td>—</td></tr>
        <tr class="selected"><td>EVA — 分层 1</td><td class="num">0.124</td><td class="num">2.1</td><td class="num">1.00</td><td>2025-02-14</td><td><span class="chip green">驱动</span></td></tr>
        <tr><td>风险评估 — 间隔系数</td><td class="num">0.12</td><td class="num">2.4</td><td class="num">0.90</td><td>2025-06-30</td><td>—</td></tr>
      </tbody></table></div>`)}
  </div>`;
}

function circuitMeasurementHistory(c) {
  return `<div class="pad">${section('监测点测量历史',
    grid({
      id: 'mh',
      columns: [{ label: '监测点' }, { label: '测量日期' }, { label: '数值 (mm)' }, { label: '方法' }, { label: '技术员' }, { label: '测量集' }, { label: '状态' }],
      rows: DB.cmls.slice(0, 10).map((c2, i) => `<tr>
        <td>${c2.name}</td><td>${i % 2 ? '2019-11-18' : '2020-01-26'}</td><td class="num">${c2.lastValue.toFixed(3)}</td>
        <td>超声测厚</td><td>维尔梅尔</td><td>SE1198M15739</td><td>${statusChip('已计算')}</td>
      </tr>`)
    }))}</div>`;
}

registerRoutes({
  circuits: () => viewCircuitList(),
  circuit: p => viewCircuit(p[1])
});
