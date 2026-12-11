/* equipment —— 从 app.js 拆出的视图域 */
import DB from '../data/db.js';
import { state } from '../core/store.js';
import { esc, statusChip, crumbs, pageHead, tabsHTML, section, grid } from '../core/ui.js';
import { defRows, scheduleTable } from './shared.js';
import { registerRoutes } from '../core/router.js';

function viewEquipmentList() {
  const rows = DB.equipment.map(e => `<tr data-search="${esc(e.id + ' ' + e.short + ' ' + e.group + ' ' + e.status)}">
      <td><span class="chk"></span></td>
      <td><span class="lnk" data-action="go" data-hash="#/equipment/${e.id}">${e.id}</span></td>
      <td>${esc(e.short)}</td>
      <td>${e.group}</td>
      <td>${e.sapType}</td>
      <td>${statusChip(e.status)}</td>
      <td>${esc(e.critical)}</td>
      <td>${esc(e.start)}</td>
      <td>${esc(e.lastModified)}<span class="pen" style="float:right">✎</span></td>
    </tr>`).join('');
  return `
  ${crumbs('设备清单', [...DB.orgPath])}
  ${pageHead('设备清单', { close: false, extra: `<button class="btn primary" data-action="toast" data-msg="原型未包含新建设备">＋ 新建设备</button>` })}
  <div class="pad">
    <div class="gridtools">
      ${['新增', '删除', '复制', '筛选', '上传', '下载'].map(n => `<span class="ti" data-action="toast" data-msg="原型未启用「${n}」">${['＋', '－', '⧉', '▤', '⇪', '⇩'][['新增', '删除', '复制', '筛选', '上传', '下载'].indexOf(n)]}</span>`).join('')}
      <span class="tsep"></span>
      <span class="gsearch"><input placeholder="输入关键字" data-filter="eq"><span class="mag">⌕</span></span>
    </div>
    <div class="gridwrap">
      <table class="grid" id="eq">
        <thead><tr>
          <th style="width:30px"></th><th>设备编号</th><th>简短描述</th><th>设备类别</th>
          <th>SAP 类型</th><th>状态</th><th>关键度</th><th>投用日期</th><th>最后修改</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <div class="gridfoot"><span>每页条数</span><span class="pager"><b>25</b> ▾</span></div>
    </div>
  </div>`;
}

/* ---------------- 设备详情 ---------------- */

function equipmentTabs(active, id) {
  const items = ['详情', '检验计划', '条件历史', '层级', '风险评估', '设备策略', '技术规格', '附件', '描述', '建议'];
  return tabsHTML(items, active, 'eq:' + id);
}

function viewEquipmentDetail(id) {
  const e = DB.equipment.find(x => x.id === id) || DB.equipment[0];
  const key = 'eq:' + id;
  const active = state.tab[key] || '详情';
  const head = `${crumbs('设备清单', [...DB.orgPath, e.id])}
    ${pageHead(`设备详情：${e.id}`, { edit: true, print: true, extra: `<button class="btn ghost-blue" data-action="modal" data-modal="newEch">＋ 条件历史</button>` })}
    ${equipmentTabs(active, id)}`;
  let body = '';
  if (active === '详情') body = eqDetails(e);
  else if (active === '检验计划') body = eqSchedule(e);
  else if (active === '条件历史') body = eqCondition(e);
  else if (active === '层级') body = eqHierarchy(e);
  else if (active === '风险评估') body = eqRbi(e);
  else if (active === '技术规格') body = eqSpecs(e);
  else body = `<div class="pad"><div class="empty">该设备的「<b>${esc(active)}</b>」暂无记录。</div></div>`;
  return head + body;
}

function eqDetails(e) {
  const photo = `<svg viewBox="0 0 420 210" width="100%" height="100%">
    <defs><linearGradient id="mtl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e7ebee"/><stop offset=".45" stop-color="#c9d1d7"/><stop offset="1" stop-color="#a7b2ba"/></linearGradient></defs>
    <rect x="0" y="0" width="420" height="210" fill="#f4f6f7"/>
    <ellipse cx="210" cy="190" rx="150" ry="10" fill="#dfe4e8"/>
    <rect x="58" y="58" width="290" height="104" rx="52" fill="url(#mtl)" stroke="#93a0ab"/>
    <rect x="120" y="58" width="8" height="104" fill="#b3bec6"/><rect x="276" y="58" width="8" height="104" fill="#b3bec6"/>
    <rect x="150" y="58" width="4" height="104" fill="#bfc9d0"/><rect x="200" y="58" width="4" height="104" fill="#bfc9d0"/><rect x="250" y="58" width="4" height="104" fill="#bfc9d0"/>
    <rect x="40" y="92" width="24" height="36" rx="4" fill="#9aa8b2"/>
    <rect x="342" y="92" width="24" height="36" rx="4" fill="#9aa8b2"/>
    <rect x="176" y="36" width="46" height="26" rx="4" fill="#b6c1c9" stroke="#93a0ab"/>
    <text x="210" y="196" font-size="9" fill="#8b96a1" text-anchor="middle">E000199 · 煤油冷却器</text>
  </svg>`;
  return `
  ${section('详情',
    `<div class="banner" style="margin-top:0"><span>ⓘ</span><span>标黄字段为必填项。最后修改：<b>${esc(e.lastModified)}</b>，修改人 古罗塔。</span>
      <span class="right"><a class="title-link" data-action="toast" data-msg="原型未开放行内编辑">编辑</a></span></div>
     <div style="display:grid;grid-template-columns:1fr 300px;gap:16px">
      <div>
        ${defRows([
          { k: '物理 ID', v: e.id }, { k: '制造商 / 供应商', v: e.manufacturer },
          { k: '简短描述', v: e.short }, { k: '制造商', v: e.mfr || '—' },
          { k: '层级', v: `<span class="link">${esc(e.hierarchy)}</span>` }, { k: '制造商零件号', v: e.partNo },
          { k: '描述', v: e.description }, { k: '序列号', v: e.serial },
          { k: 'SAP 设备编号', v: e.sap }, { k: '供应商', v: e.supplier || '—' },
          { k: '设备类别', v: e.group }, { k: '采购日期', v: e.purchased || '—' },
          { k: 'SAP 类型', v: e.sapType }, { k: '法规 / 属地检验 / 管辖', v: e.jurisdiction || '—' },
          { k: '材质', v: e.material }, { k: '经度', v: e.longitude || '—' },
          { k: '投用日期', v: e.start }, { k: '纬度', v: e.latitude || '—' },
          { k: '启用', v: e.active ? '☑' : '☐' }, { k: '备用设备', v: e.spare ? '☑' : '☐' },
          { k: '设备状态', v: `<span class="chip green">${e.status}</span>` }, { k: '检验原因', v: e.reason },
          { k: '关键度代码', v: e.critical }, { k: 'HEMP（高危设备管理）', v: e.hemp ? '☑' : '☐' },
          { k: '执行风险评估', v: e.performRbi ? '☑' : '☐' }
        ])}
      </div>
      <div style="border:1px solid var(--line);height:210px;overflow:hidden">${photo}</div>
     </div>`)}

  ${section('检验计划', scheduleTable(), { meta: '5 条计划', tools: '<span class="tool">⇩</span><span class="tool">⌗</span><span class="tool">＋</span>' })}

  ${section('条件历史',
    grid({
      id: 'ech',
      columns: [{ label: '', w: '30px' }, { label: '条件历史编号' }, { label: '日期' }, { label: '事件' }, { label: '说明' }, { label: '范围' }, { label: '状态' }],
      rows: DB.conditionHistory.map(c => `<tr>
        <td><span class="pen">✎</span></td><td><span class="lnk" data-action="toast" data-msg="已打开条件历史 ${c.id}（原型）">${c.id}</span></td>
        <td>${c.date}</td><td>${c.event}</td><td>${c.desc}</td><td>${c.scope}</td><td>${statusChip(c.status)}</td>
      </tr>`),
      search: false
    }))}
  `;
}

function eqSchedule(e) {
  return `<div class="pad">${section('检验计划', scheduleTable(), { meta: '5 条计划' })}</div>`;
}

function eqCondition(e) {
  return `<div class="pad">
    <div class="flexline" style="margin-bottom:8px">
      <button class="btn primary" data-action="modal" data-modal="newEch">＋ 新建条件历史</button>
      <span class="small">移动端创建的条件历史会在设备重新联网后自动同步。</span>
    </div>
    ${grid({
      id: 'ech2',
      columns: [{ label: '', w: '30px' }, { label: '条件历史编号' }, { label: '日期' }, { label: '事件' }, { label: '说明' }, { label: '范围' }, { label: '状态' }, { label: '创建人' }],
      rows: DB.conditionHistory.map(c => `<tr>
        <td><span class="pen">✎</span></td><td><span class="lnk">${c.id}</span></td><td>${c.date}</td><td>${c.event}</td>
        <td>${c.desc}</td><td>${c.scope}</td><td>${statusChip(c.status)}</td><td>${c.by}</td>
      </tr>`)
    })}
  </div>`;
}

function eqHierarchy(e) {
  const circuits = DB.circuits.filter(c => c.equipment === e.id);
  const nodes = circuits.length ? circuits.map(c => `<div class="node" style="padding-left:18px"><span class="tw">▾</span><span class="nm link" data-action="go" data-hash="#/circuit/${c.id}">${c.id}</span><span class="meta">${c.cmls} 个监测点</span></div>`).join('')
    : `<div class="node" style="padding-left:18px"><span class="tw"></span><span class="nm">未关联回路</span></div>`;
  return `<div class="pad">${section('层级',
    `<div class="tree">
      <div class="node"><span class="tw">▾</span><span class="nm">${esc(DB.unit)}</span><span class="meta">装置</span></div>
      <div class="node" style="padding-left:18px"><span class="tw">▾</span><span class="nm link">${e.id} — ${esc(e.short)}</span><span class="meta">${e.group}</span></div>
      ${nodes}
      <div class="node" style="padding-left:36px"><span class="tw">▾</span><span class="nm">部件</span><span class="meta">${DB.rbi.length}</span></div>
      ${DB.rbi.map(r => `<div class="node" style="padding-left:54px"><span class="tw"></span><span class="nm">${esc(r.component)}</span><span class="meta">${r.fm}</span></div>`).join('')}
    </div>`)}</div>`;
}

function eqRbi(e) {
  return `<div class="pad">${section('风险评估',
    grid({
      id: 'rbi',
      columns: [{ label: '', w: '30px' }, { label: '部件' }, { label: '腐蚀回路' }, { label: '失效模式' }, { label: '状态' }, { label: '评估编号' }, { label: '间隔' }, { label: '' }],
      rows: DB.rbi.map(r => `<tr>
        <td><span class="pen">✎</span></td><td>${esc(r.component)}</td>
        <td><span class="lnk" data-action="go" data-hash="#/loop/INPEXS4-CEMD">${r.loop}</span></td>
        <td>${r.fm}</td><td>${statusChip(r.status)}</td><td>${r.assessment}</td><td>${r.interval}</td>
        <td><button class="btn sm" data-action="modal" data-modal="addScope" data-rbi="${r.assessment}">加入范围</button>
          ${r.schedule ? `<span class="chip green">${esc(r.schedule)}</span>` : ''}</td>
      </tr>`)
    }))}</div>`;
}

function eqSpecs(e) {
  const specs = [
    ['设计', '设计压力', '', 'bar(g)', '18.5'],
    ['设计', '设计温度', '', '°C', '160'],
    ['腐蚀', '腐蚀裕量', '', 'mm', '3.00'],
    ['腐蚀', '材质', '', '', e.material]
  ];
  return `<div class="pad">${section('技术规格',
    grid({
      id: 'specs',
      columns: [{ label: '类别' }, { label: '名称' }, { label: '限定' }, { label: '单位' }, { label: '数值' }, { label: '' }],
      rows: specs.map(s => `<tr><td>${s[0]}</td><td>${s[1]}</td><td>${s[2] || '—'}</td><td>${s[3] || '—'}</td><td>${s[4]}</td><td><span class="pen">✎</span></td></tr>`)
    }))}</div>`;
}

/* ---------------- 回路 ---------------- */

registerRoutes({
  equipment: p => (p[1] ? viewEquipmentDetail(p[1]) : viewEquipmentList())
});
