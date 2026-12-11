import DB from '../data/db.js';
import Charts from '../lib/charts.js';
import { state, ui as UI } from '../core/store.js';
import { esc, statusChip, toast, crumbs, pageHead, section, grid, modalHTML } from '../core/ui.js';
import { render, registerRoutes } from '../core/router.js';
import { define } from '../core/registry.js';

/* ============================================================
   IMS PEI 原型 —— 工作流视图（Episode 1 / 2 / 3 复现）
   - 条件历史 eCH：检验范围 → 检验数据（三段式）→ 图纸标注 → CARE → 叙述 → 审批
   - 测量集构建器：选回路 → 筛选条件 → 选监测点（PERF）→ 保存/导出
   - 测量集录入：黄色必填、锁定列、保存并计算
   - RBI 关联：回路间隔系数继承 + 风险评估加入检验范围
   ============================================================ */

/* ---------------- 工具 ---------------- */
function nowStamp() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function addYears(iso, n) {
  const d = new Date(iso + 'T00:00:00');
  d.setFullYear(d.getFullYear() + n);
  const p = x => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function echById(id) { return DB.echs.find(e => e.id === id); }
function msetById(id) { return DB.measurementSets.find(m => m.id === id); }
function nextCareId() { return 'CARE-' + String(DB.careSeq++).padStart(6, '0'); }

/* ============================================================
   条件历史 eCH —— Episode 1 复现
   结构对齐原系统：左侧子导航 + 三段式检验数据 + CAIR/Narrative + 审批
   ============================================================ */
function nowStamp2() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function addYears2(iso, n) {
  const d = new Date(iso + 'T00:00:00');
  d.setFullYear(d.getFullYear() + n);
  const p = x => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function nextCareId2() { return 'CARE-' + String(DB.careSeq++).padStart(6, '0'); }

const ECH_TABS = ['Details', 'Schedules Credited', 'Inspection data and codes', 'Drawings and Documents', 'Created Schedules', 'Comment', 'Attachments'];

function viewEch(id) {
  const e = echById(id) || DB.echs[0];
  const qtab = new URLSearchParams((location.hash.split('?')[1]) || '').get('tab');
  if (qtab) { UI.echTab = qtab; UI.echSec = null; }
  const tab = UI.echTab || 'Inspection data and codes';
  const body = UI.echSec ? echEditSection(e, UI.echSec)
    : tab === 'Details' ? echDetailsTab(e)
    : tab === 'Schedules Credited' ? echSchedulesTab(e)
      : tab === 'Inspection data and codes' ? echInspectTab(e)
        : tab === 'Drawings and Documents' ? echDrawingsTab(e)
          : tab === 'Created Schedules' ? echCreatedTab(e)
            : tab === 'Comment' ? echCommentTab(e)
              : echAttachTab(e);
  const nav = ECH_TABS.map(t => {
    const n = t === 'Inspection data and codes' ? echRowCount(e) : (t === 'Schedules Credited' ? (e.scope ? 1 : 0) : (t === 'Created Schedules' ? e.cares.length : ''));
    return `<a class="${t === tab ? 'on' : ''}" data-action="ech-tab" data-tab="${esc(t)}">${esc(t)}${n !== '' ? `<span class="s">${n}</span>` : ''}</a>`;
  }).join('');
  return `${crumbs('条件历史', [...DB.orgPath, e.equipment, e.id])}
  ${pageHead(`条件历史：${e.id}`, {
    print: true,
    extra: `<button class="btn ghost-blue" data-action="go" data-hash="#/equipment/${e.equipment}">设备</button>`
  })}
  <div class="ech-head">
    <span class="id">${esc(e.id)}</span>${statusChip(e.status)}
    <span class="kv">设备</span><span class="lnk" data-action="go" data-hash="#/equipment/${e.equipment}">${esc(e.equipment)}</span>
    <span class="kv">条件日期</span><span>${esc(e.conditionDate)}</span>
    <span class="kv">责任人</span><span>${esc(DB.user)}</span>
    <span class="kv">当前事件</span><span>${esc(e.event)}</span>
    <span class="right">
      <button class="btn sm" data-action="ech-save">保存</button>
      <button class="btn sm primary" data-action="ech-approve">批准</button>
    </span>
  </div>
  <div class="echlayout">
    <aside class="echside">${nav}</aside>
    <div style="min-width:0">${body}</div>
  </div>
  ${echApproveDialog(e)}`;
}

function echRowCount(e) {
  const r = e.rows || {};
  return ((r.done || []).length + (r.found || []).length + (r.planned || []).length) || '';
}

/* ---------- Details ---------- */
function echDetailsTab(e) {
  const eq = DB.equipment.find(x => x.id === e.equipment) || {};
  const row = (k, v, cls = '') => `<div class="kvrow ${cls}"><span class="k">${k}</span><span class="v">${v}</span></div>`;
  return `${section('常规（GENERAL）', `
    <div class="kvtable">
      ${row('名称（NAME）', `<b>${esc(e.id)}</b>`)}
      ${row('设备（EQUIPMENT ID）', `<span class="lnk" data-action="go" data-hash="#/equipment/${e.equipment}">${esc(e.equipment)}</span>`)}
      ${row('设备描述', esc(eq.short || '—'))}
      ${row('位置（LOCATION ID）', esc(eq.hierarchy || '—'))}
      ${row('条件日期（CONDITION DATE）', esc(e.conditionDate))}
      ${row('责任人（RESPONSIBLE INSPECTOR）', esc(DB.user))}
      ${row('当前事件（CURRENT EVENT）', `<select id="echEvent"><option ${e.event === '检验' ? 'selected' : ''}>检验</option><option ${e.event === '修复' ? 'selected' : ''}>修复</option><option ${e.event === '事件' ? 'selected' : ''}>事件</option></select>`)}
      ${row('描述（DESCRIPTION）', `<input type="text" class="y" id="echDesc" value="${esc(e.description)}">`, 'yrow')}
    </div>`, { meta: '标识字段为只读' })}
  ${section('见证（WITNESSING）', `
    <div class="kvtable">
      <div class="kvrow"><span class="k">监督（SUPERVISION）</span><span class="v"><input type="checkbox"></span></div>
      <div class="kvrow"><span class="k">权威（AUTHORITY）</span><span class="v"><input type="checkbox"></span></div>
    </div>`, { key: 'ech-wit', collapsed: true })}
  ${section('审批', `
    <div class="flexline">
      <span class="kv">Approval</span>
      <button class="btn primary sm" data-action="ech-approve">Approve condition history</button>
      <span class="small">或</span>
      <input type="text" value="${esc(e.approvedAt || '')}" placeholder="批准日期" style="height:24px;border:1px solid #cfd8e0;border-radius:2px;padding:0 6px">
      ${e.status === '已批准' ? '<span class="chip green">已批准</span>' : '<span class="chip amber">待批准</span>'}
    </div>`, { meta: e.status })}`;
}

/* ---------- Schedules Credited ---------- */
function echSchedulesTab(e) {
  const cand = DB.schedules.filter(s => s.pending !== '已取消');
  const card = (s) => `<div class="scard ${e.scope === s.id ? 'cred' : ''}">
    <div class="scard-h">🗓 <b>${esc(s.id)}</b></div>
    <div class="scard-b">
      <div>${esc(s.desc)}</div>
      <div class="small">${esc(s.next)}</div>
      <div class="small">${esc(s.type)} — ${esc(s.category || '检验')}</div>
      <div style="margin-top:6px"><span class="chip grey">GENERAL</span></div>
    </div>
    <div class="scard-f">
      ${e.scope === s.id
      ? `<span class="chip green">已挂靠（Credited）</span>`
      : `<button class="btn sm" data-action="ech-credit" data-sid="${s.id}">CREDIT</button>`}
    </div>
  </div>`;
  return `${section('已挂靠的计划（Schedules Credited）', `
    <div class="msg info"><span class="ic">ⓘ</span><span>把检验计划挂靠到本条件历史，才可以在「Inspection data and codes」里录入检验数据；审批时这些计划会一并批准。</span></div>
    <div class="scards">
      <div class="scard event">
        <div class="scard-h">EVENT OR OPPORTUNITY DRIVEN</div>
        <div class="scard-b small">Create a condition history without crediting a schedule to record any significant event in the lifetime of the equipment.</div>
        <div class="scard-f"><button class="btn sm" data-action="toast" data-msg="已按「事件驱动」创建（无需挂靠计划）">SELECT</button></div>
      </div>
      ${cand.map(card).join('')}
    </div>`, { meta: e.scope ? '已挂靠 ' + e.scope : '未挂靠' })}`;
}

/* ---------- Inspection data and codes ---------- */
const CODE_LIB = {
  done: ['VISUAL', 'CALIPER', 'PIT GAUGE', 'RADIOGRAPH', 'THERMOGRAPHY', 'ULTRASONIC'],
  found: ['CRACKING', 'DETERIORATED COATING', 'EXTERNAL CORROSION', 'VIBRATION', 'THINNING'],
  planned: ['NEW COATING', 'REPAIR', 'REPLACE', 'REPLACE COATING', 'VISUAL', 'MONITOR']
};
const PART_LIB = ['ALL', 'CONNECTION', 'CORROSIVE DEADLEG', 'CORROSIVE INJECTION POINT', 'CORROSIVE MIXING POINT', 'DEADLEG', 'DISSIMILAR METAL WELD', 'FILTERS/STRAINERS', 'FITTING', 'GASKET', 'HEADER', 'HOSE', 'INSULATION', 'NOZZLE', 'PIPE', 'PIPE UG', 'SHELL', 'SUPPORTS/HANGERS', 'TUBE'];
const UOM_LIB = { done: ['YES', 'NO', 'N/A'], found: ['5-20%', '20-50%', '>50%', 'LOW', 'MEDIUM', 'HIGH'], planned: ['YES', 'NO'] };

function echInspectTab(e) {
  e.rows = e.rows || { done: [], found: [], planned: [] };
  const col = (sec, title, uomLab) => {
    const rows = (e.rows[sec] || []).map((r, i) => `<tr>
      <td class="codecell"><select data-field="code" data-sec="${sec}" data-idx="${i}">
        ${CODE_LIB[sec].concat([r.code]).filter((v, k, a) => a.indexOf(v) === k).map(c => `<option ${c === r.code ? 'selected' : ''}>${esc(c)}</option>`).join('')}
      </select>${r.chk ? '<span class="chkflag">CHK</span>' : ''}</td>
      <td class="num"><select data-field="value" data-sec="${sec}" data-idx="${i}">
        ${UOM_LIB[sec].concat([r.value]).filter((v, k, a) => a.indexOf(v) === k).map(v => `<option ${v === r.value ? 'selected' : ''}>${esc(v)}</option>`).join('')}
      </select></td>
      <td><select data-field="part" data-sec="${sec}" data-idx="${i}">
        ${PART_LIB.concat([r.part]).filter((v, k, a) => a.indexOf(v) === k).map(p => `<option ${p === r.part ? 'selected' : ''}>${esc(p)}</option>`).join('')}
      </select></td>
      <td class="tiny">
        ${r.ob ? `<span class="ob">${esc(r.ob)}</span>` : ''}
        <span class="ic" data-action="ech-row-ob" data-sec="${sec}" data-idx="${i}" title="标记位置/观测点">📍</span>
        <span class="ic" data-action="ech-row-del" data-sec="${sec}" data-idx="${i}" title="删除行">✕</span>
      </td>
    </tr>`).join('');
    return `<div class="icol">
      <div class="ih"><span>${title}</span><span class="right small">UOM VALUE · PARTS</span></div>
      <table class="inspect">
        <thead><tr><th>${title}</th><th class="num">UOM VALUE</th><th>PARTS</th><th style="width:56px"></th></tr></thead>
        <tbody>${rows || '<tr><td colspan="4" class="empty" style="padding:10px">尚无数据</td></tr>'}</tbody>
      </table>
      <button class="addrow" data-action="ech-add-row" data-sec="${sec}">＋ 添加一行</button>
      <button class="bar3" data-action="ech-edit-sec" data-sec="${sec}">
        ${sec === 'done' ? 'What was done and where?' : sec === 'found' ? 'What was found?' : 'What we want to do?'} <span>▸</span>
      </button>
    </div>`;
  };
  return `${section('检验数据与代码', `
    <div class="codehead">
      <b>INSP01934103 — External Inspection</b>
      <span class="codechip">EXTERNAL INSPECTION ▾</span>
      <span class="small">模板：${esc(e.template)}</span>
    </div>
    <div class="inspect3wide">
      ${col('done', 'ACTIONS PERFORMED')}
      ${col('found', 'CONDITIONS FOUND')}
      ${col('planned', 'REPAIRS PLANNED')}
    </div>
    <div class="flexline" style="margin-top:10px">
      <button class="btn sm" data-action="ech-cair">＋ ADD CAIR（从「REPAIRS PLANNED」生成）</button>
      <span class="small right">观测点（OB）会在 CONDITIONS FOUND 栏生成缩略图，可在图纸上定位。</span>
    </div>`, { meta: echRowCount(e) + ' 行' })}
  ${section('观测点（Observations）', `
    <div class="oblist">
      ${(e.rows.found || []).filter(r => r.ob).map(r => `<div class="obcard">
        <div class="obh"><span class="ob">${esc(r.ob)}</span><b>${esc(r.code)}: ${esc(r.value)}</b>
          <span class="right"><span class="small">${esc(r.part)}</span></span></div>
        <div class="obb">${hxDrawing('')}</div>
        <div class="obf"><span class="ic">📎 Add files and drawings</span><span class="ic">📷 Take a photo</span><span class="ic" data-action="toast" data-msg="已打开图纸，可放置位置标注">📍 Mark this location</span></div>
      </div>`).join('') || '<div class="empty">还没有观测点：在三段式里点 📍 生成</div>'}
    </div>`, { key: 'ech-obs', collapsed: false })}`;
}

/* ---------- 三段式全屏编辑 ---------- */
function echEditSection(e, sec) {
  const title = sec === 'done' ? 'WHAT WAS DONE AND WHERE' : sec === 'found' ? 'WHAT WAS FOUND' : 'WHAT WE WANT TO DO';
  const rows = (e.rows[sec] || []).map((r, i) => `<tr>
    <td class="codecell"><select data-field="code" data-sec="${sec}" data-idx="${i}">
      ${CODE_LIB[sec].concat([r.code]).filter((v, k, a) => a.indexOf(v) === k).map(c => `<option ${c === r.code ? 'selected' : ''}>${esc(c)}</option>`).join('')}
    </select>${r.chk ? '<span class="chkflag">CHK</span>' : ''}</td>
    <td class="num"><select data-field="value" data-sec="${sec}" data-idx="${i}">
      ${UOM_LIB[sec].concat([r.value]).filter((v, k, a) => a.indexOf(v) === k).map(v => `<option ${v === r.value ? 'selected' : ''}>${esc(v)}</option>`).join('')}
    </select></td>
    <td><select data-field="part" data-sec="${sec}" data-idx="${i}">
      ${PART_LIB.concat([r.part]).filter((v, k, a) => a.indexOf(v) === k).map(p => `<option ${p === r.part ? 'selected' : ''}>${esc(p)}</option>`).join('')}
    </select></td>
    <td class="tiny">${r.ob ? `<span class="ob">${esc(r.ob)}</span>` : ''}
      <span class="ic" data-action="ech-row-ob" data-sec="${sec}" data-idx="${i}">📍</span>
      <span class="ic" data-action="ech-row-del" data-sec="${sec}" data-idx="${i}">✕</span></td>
  </tr>`).join('');
  const dots = ['done', 'found', 'planned'].map((s, i) => `<span class="dot3 ${s === sec ? 'on' : ''}" data-action="ech-edit-sec" data-sec="${s}"></span>`).join('');
  return `${section(title, `
    <div class="stephead">
      <button class="btn sm" data-action="ech-edit-back">‹ INSPECTION DATA</button>
      <span class="right small">INSP01934103 — External Inspection</span>
    </div>
    <div class="gridwrap"><table class="inspect big">
      <thead><tr><th>${title}</th><th class="num">UOM VALUE</th><th>PARTS</th><th style="width:70px"></th></tr></thead>
      <tbody>${rows || '<tr><td colspan="4" class="empty">尚无数据，点下方「添加一行」</td></tr>'}</tbody>
    </table></div>
    <div class="flexline" style="margin-top:8px">
      <button class="btn sm" data-action="ech-add-row" data-sec="${sec}">＋ 添加一行</button>
      <span class="right">${dots}</span>
      <button class="btn sm primary" data-action="ech-edit-next" data-sec="${sec}">Next ▸</button>
    </div>`, { meta: (e.rows[sec] || []).length + ' 行' })}`;
}

/* ---------- Drawings ---------- */
function echDrawingsTab(e) {
  const annos = (e.annotations || []).map((a, i) => `<div class="anno ${UI.annoSel === i ? 'sel' : ''}" style="left:${a.x}%;top:${a.y}%" data-action="anno-pick" data-idx="${i}">${esc(a.label)}</div>`).join('');
  return `${section('ISO 图纸', `
    <div class="small" style="margin-bottom:6px">ISO Drawings: <a href="javascript:void 0" data-action="toast" data-msg="已打开图纸搜索（原型）">SEARCH FOR DRAWINGS ›</a></div>
    <div class="drawpad" data-action="anno-place">${hxDrawing(annos)}</div>
    <div class="flexline" style="margin-top:6px">
      <button class="btn sm ${UI.annoMode ? 'primary' : ''}" data-action="anno-mode">${UI.annoMode ? '点击图面放置标注…' : '＋ 添加标注'}</button>
      <span class="small">图号 DWG-199-01 · 版本 C</span>
    </div>`, { meta: (e.annotations || []).length + ' 个标注' })}
  ${section('3D 图纸', `<div class="msg warn" style="margin:0"><span class="ic">ⓘ</span><span>No data found.</span></div>`, { key: 'ech-3d', collapsed: true })}
  ${UI.annoSel !== null && e.annotations[UI.annoSel] ? section('标注属性', `
    <div class="field"><label>标注文字</label><input type="text" id="annoLabel" value="${esc(e.annotations[UI.annoSel].label)}"></div>
    <div class="field"><label>关联到</label><select id="annoLink">
      <option>— 不关联 —</option>
      <option ${e.annotations[UI.annoSel].link === 'What was done' ? 'selected' : ''}>What was done</option>
      <option ${e.annotations[UI.annoSel].link === 'What was found' ? 'selected' : ''}>What was found</option>
      <option ${e.annotations[UI.annoSel].link === 'What we want to do' ? 'selected' : ''}>What we want to do</option>
      <option ${e.annotations[UI.annoSel].link === 'General observation' ? 'selected' : ''}>General observation</option>
    </select></div>
    <div class="flexline"><button class="btn primary sm" data-action="anno-save">保存</button>
      <button class="btn sm" data-action="anno-del">删除</button></div>`, { key: 'ech-anno-edit' }) : ''}`;
}

/* ---------- Created Schedules / Comment / Attachments ---------- */
function echCreatedTab(e) {
  const cares = (e.cares || []).map(id => DB.cares.find(c => c.id === id)).filter(Boolean);
  return `${section('已创建的计划（Created Schedules）', `
    <div class="scards">${cares.map(c => `<div class="scard cred">
      <div class="scard-h">🗓 <b><span class="lnk" data-action="go" data-hash="#/cair/${esc(c.id)}">${esc(c.id)}</span></b> <span class="chip yellow">CAIR</span></div>
      <div class="scard-b"><div>${esc(c.desc)}</div><div class="small">计划代码 ${esc(c.planCode)}</div>
        <div class="small">创建 ${esc(c.created)} · ${esc(c.by)}</div></div>
      <div class="scard-f">${statusChip(c.status)}</div>
    </div>`).join('') || '<div class="empty">尚未创建纠正措施（CAIR/CARE）</div>'}</div>`, { meta: cares.length + ' 条' })}`;
}
function echCommentTab(e) {
  return `${section('评论（Comment）', `
    <div class="field"><textarea id="echComment" style="width:100%;min-height:110px" placeholder="记录补充说明…">${esc(e.comment || '')}</textarea></div>
    <div class="flexline"><button class="btn primary sm" data-action="ech-comment-save">保存评论</button></div>`, { meta: e.comment ? '已填写' : '空' })}`;
}
function echAttachTab(e) {
  return `${section('附件（Attachments）', `
    <div class="gridwrap"><table class="grid">
      <thead><tr><th>文件</th><th>类型</th><th>大小</th><th>上传人</th><th>时间</th></tr></thead>
      <tbody>
        <tr><td>IMG_20200126_101533.jpg</td><td>照片</td><td>2.4 MB</td><td>${esc(DB.user)}</td><td>2020-01-26 10:15</td></tr>
        <tr><td>IMG_20200126_101610.jpg</td><td>照片</td><td>2.1 MB</td><td>${esc(DB.user)}</td><td>2020-01-26 10:16</td></tr>
      </tbody></table></div>
    <div class="flexline" style="margin-top:8px"><button class="btn sm" data-action="toast" data-msg="已打开上传对话框（原型）">上传文件</button></div>`, { meta: '2 个文件' })}`;
}

/* ---------- 审批 ---------- */
function echApproveDialog(e) {
  if (!UI.echConfirm) return '';
  return `<div class="modal-mask"><div class="modal" style="max-width:520px">
    <div class="modal-body" style="font-size:12px;line-height:1.65">
      本条件历史中已挂靠或已创建的检验计划将<b>一并被批准</b>。是否继续？
      <div class="small" style="margin-top:8px">Credited or Created inspection schedules that are part of this Condition History will also be approved. Do you want to continue?</div>
    </div>
    <div class="modal-foot" style="flex-direction:column;gap:0;padding:0">
      <button class="btn primary" style="width:100%;border-radius:0" data-action="ech-approve-ok">确定（OK）</button>
      <button class="btn" style="width:100%;border-radius:0;border-top:1px solid var(--line)" data-action="ech-approve-cancel">取消（Cancel）</button>
    </div>
  </div></div>`;
}
function approveEch(e) {
  if (e.status !== '已批准') {
    e.status = '已批准';
    e.approvedAt = nowStamp2();
    e.approvedBy = DB.user;
    DB.cares
      .filter(c => (e.cares || []).indexOf(c.id) >= 0 || c.ech === e.id)
      .forEach(c => { c.status = '已批准'; c.approvedBy = '自动批准'; });
    const sc = DB.schedules.find(s => s.id === e.scope);
    if (sc) { sc.last = e.conditionDate; sc.next = addYears2(e.conditionDate, 5); sc.status = '最终批准'; }
  }
  UI.echConfirm = false;
  toast('eCH ' + e.id + ' 已批准 — 关联计划已一并批准');
  render();
}

/* ============================================================
   2. 测量集构建器
   ============================================================ */
function circuitCmlNames(cid) {
  if (cid === 'C-000199-A') return DB.cmls.map(c => c.name);
  const c = DB.circuits.find(x => x.id === cid);
  const n = c ? Math.min(c.cmls, 12) : 6;
  return Array.from({ length: n }, (_, i) => String(101 + i));
}
function msetPool() {
  const out = [];
  UI.msetCircuits.forEach(cid => {
    circuitCmlNames(cid).forEach(name => {
      const cml = DB.cmls.find(c => c.name === name) || {};
      out.push({ circuit: cid, name, desc: cml.desc || ('管 ' + name), due: '2025-02-14', rate: cml.maxCr != null ? cml.maxCr : 0.12, last: cml.lastDate || '—' });
    });
  });
  return out;
}
function msetFiltered() {
  const k = DB.msetCriteria;
  return msetPool().filter(p => {
    if (k.useRate && p.rate < Number(k.minRate)) return false;
    if (k.useDue && k.dueWithinYears && p.due > addYears('2026-12-10', Number(k.dueWithinYears))) return false;
    return true;
  });
}
function viewMsetNew() {
  const qs = new URLSearchParams((location.hash.split('?')[1]) || '');
  if (qs.get('circuits')) UI.msetCircuits = qs.get('circuits').split(',');
  if (qs.get('step')) UI.msetStep = Number(qs.get('step'));
  if (qs.get('all') && UI.msetStep === 3 && !UI.msetPick.length) UI.msetPick = msetFiltered().map(p => p.name);
  const step = UI.msetStep;
  const nav = [['1', '选择回路'], ['2', '筛选条件'], ['3', '选择监测点'], ['4', '确认与导出']]
    .map(([n, t], i) => `<a class="${i + 1 === step ? 'on' : ''}" data-action="mset-step" data-step="${i + 1}">${n}. ${t}<span class="s">${i + 1 === step ? '进行中' : ''}</span></a>`).join('');
  let body = '';
  if (step === 1) body = msetStep1();
  else if (step === 2) body = msetStep2();
  else if (step === 3) body = msetStep3();
  else body = msetStep4();
  return `${crumbs('测量集', [...DB.orgPath, '测量集配置'])}
  ${pageHead('测量集配置器', { close: true, extra: `<button class="btn" data-action="toast" data-msg="已从设备快捷方式创建（原型）">快捷创建（预填全部监测点）</button>` })}
  <div class="pad">
    <div class="ech-head">
      <span class="id">新测量集</span><span class="kv">状态</span><span class="chip amber">配置中</span>
      <span class="kv">已选回路</span><span>${UI.msetCircuits.length}</span>
      <span class="kv">已选监测点</span><span>${UI.msetPick.length}</span>
      <span class="right"><button class="btn primary sm" data-action="mset-save">保存测量集</button></span>
    </div>
    <div style="display:grid;grid-template-columns:1.15fr 1fr;gap:12px;margin-top:10px">
      <div class="gridwrap" style="padding:8px">
        <div class="small" style="margin-bottom:4px">测量集（Measurement Set）</div>
        <table class="grid"><thead><tr><th>测量集</th><th>说明</th><th>状态</th><th>创建</th></tr></thead>
          <tbody>${DB.measurementSets.slice(0, 5).map(m => `<tr><td>${esc(m.id)}</td><td class="clip">${esc(m.desc)}</td><td>${statusChip(m.status)}</td><td>${esc(m.created)}</td></tr>`).join('')}</tbody></table>
      </div>
      <div class="gridwrap" style="padding:8px">
        <div class="small" style="margin-bottom:4px">回路（Circuit）</div>
        <table class="grid"><thead><tr><th>回路</th><th>下次检验（NID）</th><th>测量集</th><th>状态</th></tr></thead>
          <tbody>${DB.circuits.slice(0, 5).map(c => `<tr><td>${esc(c.id)}</td><td>2025-02-14</td><td>${UI.msetCircuits.includes(c.id) ? '本次配置' : '—'}</td><td>${statusChip('Draft')}</td></tr>`).join('')}</tbody></table>
      </div>
    </div>
    <div class="wiz" style="margin-top:10px">
      <div class="wiznav">${nav}</div>
      <div>${body}</div>
    </div>
  </div>`;
}
function msetStep1() {
  const eqGroups = {};
  DB.circuits.forEach(c => { (eqGroups[c.equipment] = eqGroups[c.equipment] || []).push(c); });
  return `${section('选择回路', `
    <div class="msg info"><span class="ic">ⓘ</span><span>一个测量集只能包含<b>同一台设备</b>的回路；可多选。选中回路后，其监测点将进入第 3 步的候选池。</span></div>
    ${Object.keys(eqGroups).map(eq => `
      <div style="margin-top:12px">
        <div class="small" style="margin-bottom:4px">设备 ${eq} · ${esc((DB.equipment.find(x => x.id === eq) || {}).short || '')}</div>
        <div class="picklist">${eqGroups[eq].map(c => `
          <div class="pi">
            <input type="checkbox" ${UI.msetCircuits.includes(c.id) ? 'checked' : ''} data-action="mset-circuit" data-cid="${c.id}">
            <span>${c.id}</span><span class="small">${esc(c.name)}</span>
            <span class="num">${c.cmls} 个监测点 · 间隔系数 ${c.intervalFactor.toFixed(2)}</span>
          </div>`).join('')}</div>
      </div>`).join('')}
    <div class="flexline" style="margin-top:12px;justify-content:flex-end">
      <button class="btn primary" data-action="mset-step" data-step="2" ${UI.msetCircuits.length ? '' : 'disabled'}>下一步：筛选条件 →</button>
    </div>`, { meta: UI.msetCircuits.length + ' 个回路' })}`;
}
function msetStep2() {
  const k = DB.msetCriteria;
  const pool = msetPool().length;
  const line = (name, body, count) => `<div class="critline"><label>${name}</label>${body}<span class="right small">${count} 个监测点在范围内</span></div>`;
  return `${section('筛选条件（Criteria）', `
    ${line('CML 下次检验日期', `<input type="text" id="critFrom" value="2026-12-10" style="width:96px"> 至 <input type="text" id="critYears" value="${addYears('2026-12-10', Number(k.dueWithinYears))}" style="width:96px">`, msetFiltered().length)}
    ${line('最小腐蚀速率（Governing CR）', `<input type="text" id="critRate" value="${k.minRate}" style="width:70px"> mm/年（≈ 5 mils = 0.127）`, msetFiltered().filter(p => p.rate >= Number(k.minRate)).length)}
    ${line('CML 类型', `<select><option>全部</option><option>MINIMUM</option><option>AVERAGE</option></select>`, pool)}
    ${line('上次检验日期', `<input type="text" value="—" style="width:96px"> 至 <input type="text" value="—" style="width:96px">`, pool)}
    <div class="flexline" style="margin-top:10px">
      <label class="small"><input type="checkbox" ${k.useDue ? 'checked' : ''} data-action="mset-toggle" data-key="useDue"> 启用下次检验日期条件</label>
      <label class="small"><input type="checkbox" ${k.useRate ? 'checked' : ''} data-action="mset-toggle" data-key="useRate"> 启用腐蚀速率条件</label>
      <label class="small"><input type="checkbox" ${k.useNeverMeasured ? 'checked' : ''} data-action="mset-toggle" data-key="useNeverMeasured"> 仅未测量过的监测点</label>
      <label class="small">每回路最低比例（PERF 目标）<input type="text" id="critPerf" value="${k.perfTarget}" style="width:52px"> %</label>
    </div>
    <div class="totline">条件命中 <b>${msetFiltered().length}</b> 个监测点（候选池 ${pool} 个）· 单位与停工日期：KERO TREATERS / 2022-10-01</div>
    <div class="flexline" style="margin-top:10px;justify-content:space-between">
      <button class="btn" data-action="mset-step" data-step="1">‹ 上一步</button>
      <span>
        <button class="btn" data-action="mset-apply">应用条件</button>
        <button class="btn primary" data-action="mset-step" data-step="3">保存并继续（Save and move to next »）</button>
      </span>
    </div>`, { meta: 'Criteria' })}
  ${section('Trendplot & ISO / Assign Insp Method', `
    <div class="msg info" style="margin:0"><span class="ic">ⓘ</span><span>这两个标签页在原系统中用于选择等轴测图与批量指定检验方法；本原型保留入口，内容从略。</span></div>`, { key: 'mset-tabs2', collapsed: true })}`;
}
function msetStep3() {
  const pool = msetFiltered();
  const perfCard = (cid) => {
    const total = circuitCmlNames(cid).length;
    const picked = UI.msetPick.filter(n => circuitCmlNames(cid).includes(n)).length;
    const target = Math.ceil(total * Number(DB.msetCriteria.perfTarget) / 100);
    const toSelect = Math.max(0, target - picked);
    const perf = Math.min(1, picked / (target || 1));
    const pct = Math.round(perf * 100);
    return `<div class="perfcard">
      <div class="ph"><b>${cid}</b><span class="right small">NID 2020-01-21</span></div>
      <div class="pb">
        <div class="pl"><span>Selected</span><b>${picked} / ${total}</b></div>
        <div class="pl"><span>PERF</span><b>${Math.min(picked, total)} / ${total}</b></div>
        <div class="pl"><span>To select</span><b>${toSelect}</b></div>
        <div class="pbar"><span style="width:${pct}%;background:${toSelect === 0 ? '#7cb342' : '#c0504d'}"></span><i>PERF ${(perf).toFixed(2)}</i></div>
      </div>
    </div>`;
  };
  return `${section('CML 测量点选择（CML Measurement Set Selection）', `
    <div class="msg ${UI.msetPick.length ? 'info' : 'warn'}"><span class="ic">ⓘ</span><span>每个回路需选够目标比例，PERF 才会到 1.00；勾选行后「To select」会实时减少。</span></div>
    <div class="perfcards">${UI.msetCircuits.map(perfCard).join('') || '<div class="empty">未选择回路</div>'}</div>
    <div class="flexline" style="margin:10px 0 6px">
      <button class="btn sm" data-action="mset-select-all">全选候选</button>
      <button class="btn sm" data-action="mset-select-none">清空</button>
      <span class="right small">候选 ${pool.length} · 已选 ${UI.msetPick.length}</span>
    </div>
    <div class="gridwrap"><div class="grid-scroll"><table class="grid">
      <thead><tr><th style="width:28px"></th><th>Sub Circuit</th><th>CML</th><th>Pre Def MP</th><th>Must Get</th><th>Min NID</th><th class="num">SCR mm/yr</th><th class="num">CalcCR</th><th>Circuit</th></tr></thead>
      <tbody>${pool.map((p, i) => `<tr class="${UI.msetPick.includes(p.name) ? 'selected' : ''}">
        <td><input type="checkbox" ${UI.msetPick.includes(p.name) ? 'checked' : ''} data-action="mset-pick" data-name="${p.name}"></td>
        <td>${String((i % 9) + 1).padStart(2, '0')}</td>
        <td>${p.name}</td><td class="small">${esc(p.desc)}</td>
        <td>${i % 3 === 0 ? '☑' : '☐'}</td>
        <td class="${UI.msetPick.includes(p.name) ? 'y' : ''}">${p.due}</td>
        <td class="num">${Number(p.rate).toFixed(3)}</td><td class="num">0</td><td>${p.circuit}</td>
      </tr>`).join('') || '<tr><td colspan="9" class="empty">条件无命中，请回到上一步放宽条件</td></tr>'}</tbody>
    </table></div></div>
    <div class="flexline" style="margin-top:10px;justify-content:space-between">
      <button class="btn" data-action="mset-step" data-step="2">‹ 上一步</button>
      <button class="btn primary" data-action="mset-step" data-step="4">保存并继续（Save and move to next »）</button>
    </div>`, { meta: 'PERF 检查' })}`;
}

/* 测量集录入界面 */
function viewMset(id) {
  const m = msetById(id);
  if (!m) return `${crumbs('测量集', DB.orgPath)}<div class="pad"><div class="empty">未找到测量集 ${esc(id)}</div></div>`;
  const rows = (m.cmls || DB.cmls.slice(0, 12).map(c => c.name)).map((name, i) => {
    const c = DB.cmls.find(x => x.name === name) || {};
    const val = c.lastValue != null ? c.lastValue.toFixed(3) : '';
    return `<tr>
      <td>${name}</td><td class="small">${esc(c.desc || '')}</td>
      <td class="y" contenteditable="true">${esc(m.entry && m.entry[name] ? m.entry[name].date : '2020-01-22')}</td>
      <td class="y" contenteditable="true" data-th="${name}">${esc(m.entry && m.entry[name] ? m.entry[name].value : val)}</td>
      <td class="y" contenteditable="true">${esc(m.entry && m.entry[name] ? m.entry[name].temp : '118')}</td>
      <td>超声测厚</td><td>维尔梅尔</td>
      <td>${c.lock ? '<span class="chip green">已锁定</span>' : '<span class="chip grey">—</span>'}</td>
    </tr>`;
  }).join('');
  return `${crumbs('测量集', [...DB.orgPath, id])}
  ${pageHead(`测量集：${m.id}`, { print: true, extra: `<button class="btn ghost-blue" data-action="go" data-hash="#/circuit/C-000199-A">查看回路</button>` })}
  <div class="pad">
    <div class="ech-head">
      <span class="id">${esc(m.id)}</span>${statusChip(m.status)}
      <span class="kv">说明</span><span>${esc(m.desc)}</span>
      <span class="kv">技术员</span><span>${esc(m.technician)}</span>
      <span class="kv">创建</span><span>${esc(m.created)}</span>
      <span class="right">
        <button class="btn sm" data-action="mset-lock">${m.locked ? '解锁列' : '锁定列'}</button>
        <button class="btn sm primary" data-action="mset-calc" data-id="${m.id}">保存并计算</button>
      </span>
    </div>
    <div class="msg info" style="margin-top:10px"><span class="ic">ⓘ</span><span>黄色单元格为必填；第一行填完后，其余行只需填壁厚，日期/温度/方法/技术员自动复制。</span></div>
    <div class="gridwrap" style="margin-top:10px"><div class="grid-scroll"><table class="grid" id="msetGrid" style="min-width:820px">
      <thead><tr><th>监测点</th><th>描述</th><th>测量日期</th><th>壁厚 (mm)</th><th>温度 (°C)</th><th>方法</th><th>技术员</th><th>锁定</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div></div>
    <div class="flexline" style="margin-top:10px">
      <button class="btn" data-action="toast" data-msg="已生成导入模板（原型）">下载导入模板</button>
      <button class="btn" data-action="toast" data-msg="已切换到离线队列（原型）">离线保存</button>
    </div>
  </div>
  ${UI.msetCalcConfirm ? `<div class="modal-mask"><div class="modal" style="max-width:460px">
    <div class="modal-head"><h3>Calculate Measurement Set</h3><span class="x" data-action="mset-calc-cancel">✕</span></div>
    <div class="modal-body" style="font-size:12px">
      <label class="chkline"><input type="checkbox" checked> Circuit: A — All data verified</label>
      <label class="chkline"><input type="checkbox" checked> Circuit: B — All data verified</label>
      <div class="small" style="margin-top:8px">计算将更新腐蚀速率、剩余寿命与下次检验日期。</div>
    </div>
    <div class="modal-foot"><button class="btn" data-action="mset-calc-cancel">Cancel</button>
      <button class="btn primary" data-action="mset-calc-ok" data-id="${m.id}">Calculate</button></div>
  </div></div>` : ''}`;
}

/* ============================================================
   3. RBI 关联（Episode 3）
   ============================================================ */
function rbiLinkCard(c) {
  const link = c.rbiLink;
  return `<div style="border:1px solid var(--line);padding:10px;margin-top:10px">
    <div class="small" style="margin-bottom:6px">间隔系数（Interval factor）</div>
    ${link ? `<div class="deflist" style="margin:0">
        <div class="row"><span class="k">继承自</span><span class="v">${esc(link.assessment)} · ${esc(link.component)}</span></div>
        <div class="row"><span class="k">间隔系数</span><span class="v">${c.intervalFactor.toFixed(2)}</span></div>
        <div class="row"><span class="k">生效</span><span class="v">RBI 复评后自动沿用</span></div>
      </div>
      <div class="flexline" style="margin-top:6px"><button class="btn sm" data-action="link-rbi" data-cid="${c.id}">重新选择</button>
      <button class="btn sm" data-action="unlink-rbi" data-cid="${c.id}">取消继承</button></div>`
      : `<div class="msg info" style="margin:0"><span class="ic">ⓘ</span><span>尚未关联风险评估。关联后，腐蚀计算将使用 RBI 的间隔因子，并采用驱动 CML 的实际腐蚀速率与腐蚀裕量。</span></div>
      <div class="flexline" style="margin-top:6px"><button class="btn sm primary" data-action="link-rbi" data-cid="${c.id}">选择风险评估…</button></div>`}
  </div>`;
}

/* ============================================================
   工作流事件
   ============================================================ */
function curEch() {
  const id = UI.echId || (DB.echs[0] && DB.echs[0].id);
  return echById(id) || DB.echs[0];
}
function openFlowModal(name, ctx) {
  state.modal = name;
  state.modalCtx = ctx || {};
  const host = document.createElement('div');
  host.id = 'modal-host';
  host.innerHTML = modalHTML(name);
  document.body.appendChild(host);
}
function readVal(id, fallback) {
  const el = document.getElementById(id);
  return el ? el.value : (fallback == null ? '' : fallback);
}
function nextOb(e) {
  const used = (e.rows.found || []).filter(r => r.ob).map(r => parseInt(String(r.ob).replace(/\D/g, ''), 10) || 0);
  return 'OB' + ((used.length ? Math.max.apply(null, used) : 0) + 1);
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;

  /* ---------- eCH：子导航与计划挂靠 ---------- */
  if (a === 'ech-tab') {
    UI.echTab = el.dataset.tab;
    UI.echSec = null;
    UI.annoSel = null;
    render();
    return;
  }
  if (a === 'ech-credit') {
    const t = curEch();
    t.scope = el.dataset.sid;
    const sc = DB.schedules.find(s => s.id === t.scope);
    t.scopeDesc = sc ? sc.desc + ' — ' + sc.next : '';
    toast('计划 ' + t.scope + ' 已挂靠到 ' + t.id);
    render();
    return;
  }
  /* ---------- 三段式编辑 ---------- */
  if (a === 'ech-add-row') {
    const t = curEch();
    const sec = el.dataset.sec;
    t.rows = t.rows || { done: [], found: [], planned: [] };
    t.rows[sec] = t.rows[sec] || [];
    t.rows[sec].push({ code: CODE_LIB[sec][0], value: UOM_LIB[sec][0], part: 'PIPE' });
    toast('已添加一行，可直接在下拉框里选择代码（原型）');
    render();
    return;
  }
  if (a === 'ech-row-del') {
    const t = curEch();
    t.rows[el.dataset.sec].splice(Number(el.dataset.idx), 1);
    render();
    return;
  }
  if (a === 'ech-row-ob') {
    const t = curEch();
    const r = t.rows[el.dataset.sec][Number(el.dataset.idx)];
    r.ob = r.ob || nextOb(t);
    toast('已生成观测点 ' + r.ob + '，可在「Drawings and Documents」里定位');
    render();
    return;
  }
  if (a === 'ech-edit-sec') { UI.echSec = el.dataset.sec; render(); return; }
  if (a === 'ech-edit-back') { UI.echSec = null; render(); return; }
  if (a === 'ech-edit-next') {
    const order = ['done', 'found', 'planned'];
    const i = order.indexOf(el.dataset.sec);
    UI.echSec = i >= 0 && i < order.length - 1 ? order[i + 1] : null;
    render();
    return;
  }
  if (a === 'ech-cair') {
    const t = curEch();
    const planned = (t.rows.planned || []);
    if (!planned.length && !(t.sections && t.sections.action)) { toast('请先在「REPAIRS PLANNED」里添加行', 'warn'); return; }
    const desc = planned.length ? planned.map(r => r.code + ' (' + r.part + ')').join('; ') : t.sections.action.action;
    const sc = DB.schedules.find(s => s.id === t.scope);
    const care = {
      id: nextCareId(), equipment: t.equipment, ech: t.id,
      planCode: (sc && (sc.planCode || sc.id)) || 'BOPE790175',
      desc, status: '草稿', created: nowStamp(), by: DB.user, approvedBy: null
    };
    DB.cares.unshift(care);
    t.cares = t.cares || [];
    t.cares.push(care.id);
    toast('已创建计划 ' + care.id + '（CAIR）— 计划代码 ' + care.planCode + '，随 eCH 自动批准');
    UI.echTab = 'Created Schedules';
    render();
    return;
  }
  if (a === 'ech-comment-save') {
    const t = curEch();
    t.comment = readVal('echComment', '');
    toast('评论已保存');
    render();
    return;
  }
  if (a === 'ech-save') {
    const t = curEch();
    const ev = document.getElementById('echEvent');
    const de = document.getElementById('echDesc');
    if (ev) t.event = ev.value;
    if (de) t.description = de.value;
    toast('已保存');
    render();
    return;
  }
  if (a === 'ech-approve') { UI.echConfirm = true; render(); return; }
  if (a === 'ech-approve-ok') { approveEch(curEch()); return; }
  if (a === 'ech-approve-cancel') { UI.echConfirm = false; render(); return; }

  /* ---------- 图纸标注 ---------- */
  if (a === 'anno-mode') { UI.annoMode = !UI.annoMode; render(); return; }
  if (a === 'anno-place') {
    if (e.target.closest('.anno')) return;
    if (!UI.annoMode) return;
    const pad = el.getBoundingClientRect();
    const x = Math.round((e.clientX - pad.left) / pad.width * 1000) / 10;
    const y = Math.round((e.clientY - pad.top) / pad.height * 1000) / 10;
    const t = curEch();
    t.annotations = t.annotations || [];
    t.annotations.push({ x, y, label: '观察 ' + (t.annotations.length + 1), link: 'What was found' });
    UI.annoMode = false;
    UI.annoSel = t.annotations.length - 1;
    toast('已放置标注');
    render();
    return;
  }
  if (a === 'anno-pick') { UI.annoSel = Number(el.dataset.idx); render(); return; }
  if (a === 'anno-save') {
    const t = curEch();
    if (UI.annoSel != null && t.annotations[UI.annoSel]) {
      t.annotations[UI.annoSel].label = readVal('annoLabel', t.annotations[UI.annoSel].label) || '标注';
      const l = readVal('annoLink', '');
      t.annotations[UI.annoSel].link = l.indexOf('不关联') >= 0 ? '' : l;
      toast('标注已更新');
    }
    render();
    return;
  }
  if (a === 'anno-del') {
    const t = curEch();
    if (UI.annoSel != null) t.annotations.splice(UI.annoSel, 1);
    UI.annoSel = null;
    toast('标注已删除');
    render();
    return;
  }

  /* ---------- 测量集构建器 ---------- */
  if (a === 'mset-step') { UI.msetStep = Number(el.dataset.step) || 1; render(); return; }
  if (a === 'mset-circuit') {
    const cid = el.dataset.cid;
    const i = UI.msetCircuits.indexOf(cid);
    if (i >= 0) {
      UI.msetCircuits.splice(i, 1);
      UI.msetPick = UI.msetPick.filter(n => circuitCmlNames(cid).indexOf(n) < 0);
    } else {
      const eq = (DB.circuits.find(c => c.id === cid) || {}).equipment;
      const mixed = UI.msetCircuits.some(c2 => (DB.circuits.find(c => c.id === c2) || {}).equipment !== eq);
      if (mixed) { toast('一个测量集只能包含同一台设备的回路', 'warn'); return; }
      UI.msetCircuits.push(cid);
    }
    render();
    return;
  }
  if (a === 'mset-toggle') { DB.msetCriteria[el.dataset.key] = !DB.msetCriteria[el.dataset.key]; render(); return; }
  if (a === 'mset-apply') {
    const c = DB.msetCriteria;
    c.dueWithinYears = Number(readVal('critYears', c.dueWithinYears)) || c.dueWithinYears;
    c.minRate = Number(readVal('critRate', c.minRate));
    c.perfTarget = Number(readVal('critPerf', c.perfTarget)) || c.perfTarget;
    toast('筛选条件已应用 — 命中 ' + msetFiltered().length + ' 个监测点');
    render();
    return;
  }
  if (a === 'mset-pick') {
    const n = el.dataset.name;
    const i = UI.msetPick.indexOf(n);
    if (i >= 0) UI.msetPick.splice(i, 1); else UI.msetPick.push(n);
    render();
    return;
  }
  if (a === 'mset-select-all') { UI.msetPick = msetFiltered().map(p => p.name); toast('已全选候选监测点'); render(); return; }
  if (a === 'mset-select-none') { UI.msetPick = []; render(); return; }
  if (a === 'mset-export') { toast(el.dataset.kind === 'print' ? '已生成打印版（仅必填字段，原型模拟）' : '已生成 Excel（全部字段，原型模拟）'); return; }
  if (a === 'mset-save') {
    if (!UI.msetPick.length) { toast('请至少选择一个监测点', 'warn'); return; }
    const id = 'SET' + String(Date.now()).slice(-6) + String(Math.floor(Math.random() * 90) + 10);
    const m = {
      id, desc: UI.msetCircuits.join('、') + ' — 新测量集', status: 'Draft',
      created: nowStamp(), by: DB.user, imported: '—', technician: '维尔梅尔', updatedBy: DB.user,
      cmls: UI.msetPick.slice(), entry: {}
    };
    DB.measurementSets.unshift(m);
    toast('测量集 ' + id + ' 已创建 — ' + m.cmls.length + ' 个监测点');
    location.hash = '#/mset/' + id;
    return;
  }
  if (a === 'mset-lock') { const m = msetById(UI.msetId); if (m) { m.locked = !m.locked; toast(m.locked ? '列已锁定' : '列已解锁'); } render(); return; }
  if (a === 'mset-calc') { UI.msetCalcConfirm = true; render(); return; }
  if (a === 'mset-calc-cancel') { UI.msetCalcConfirm = false; render(); return; }
  if (a === 'mset-calc-ok') { UI.msetCalcConfirm = false; msetCompute(el.dataset.id); return; }
  /* ---------- RBI 关联 ---------- */
  if (a === 'link-rbi') { openFlowModal('linkRbi', { cid: el.dataset.cid }); return; }
  if (a === 'unlink-rbi') {
    const c = DB.circuits.find(x => x.id === el.dataset.cid);
    if (c) { c.rbiLink = null; c.intervalFactor = 1.0; }
    toast('已取消 RBI 继承，间隔系数恢复 1.00');
    render();
    return;
  }
});

/* 行内下拉：改动即写回模型 */
document.addEventListener('change', e => {
  const el = e.target.closest('[data-field]');
  if (!el) return;
  const t = curEch();
  const sec = el.dataset.sec;
  const idx = Number(el.dataset.idx);
  if (!t.rows || !t.rows[sec] || !t.rows[sec][idx]) return;
  t.rows[sec][idx][el.dataset.field] = el.value;
  render();
});

/* 弹窗保存（被 app.js 的 modal-save 调用） */
function flowModalSave(name) {
  if (name === 'linkRbi') {
    const ctx = state.modalCtx || {};
    const c = DB.circuits.find(x => x.id === (ctx.cid || 'C-000199-A'));
    const pick = readVal('rbiPick', '');
    const r = DB.rbi.find(x => x.assessment === pick) || DB.rbi[0];
    if (c && r) {
      c.rbiLink = { assessment: r.assessment, component: r.component };
      c.intervalFactor = Number(readVal('rbiFactor', 0.9)) || 0.9;
      c.lastModified = nowStamp() + ' 由 ' + DB.user;
      r.linkedCircuit = c.id;
      toast('已继承 ' + r.assessment + ' 的间隔系数 ' + c.intervalFactor.toFixed(2));
    }
    render();
    return true;
  }
  if (name === 'addScope') {
    const ctx = state.modalCtx || {};
    const r = DB.rbi.find(x => x.assessment === ctx.rbi) || DB.rbi[0];
    const sched = readVal('scopeSchedule', '');
    if (r) {
      r.status = '已实施';
      r.schedule = sched.split(' ')[0];
      toast('风险评估 ' + r.assessment + ' 已加入 ' + r.schedule + ' 的范围 — 状态：已实施');
    }
    render();
    return true;
  }
  return false;
}

/* ============================================================
   仪表板：设备总览（Dashboards 视频第三段）
   ============================================================ */
function equipOverviewBody() {
  const groups = [
    { name: 'RELIEF VALVE', count: 11548, color: '#9dc3e6' },
    { name: 'RELIEF VENT', count: 2147, color: '#7cb342' },
    { name: 'FLARE', count: 1791, color: '#e8d64a' },
    { name: 'PIPING', count: 986, color: '#b7d3ea' },
    { name: 'VESSEL', count: 431, color: '#cfe2f0' },
    { name: 'EXCHANGER', count: 288, color: '#dbe9f4' }
  ];
  const total = groups.reduce((s, g) => s + g.count, 0);
  const trend = [140, 152, 168, 161, 176, 188, 197, 204, 212, 221, 233, 248];
  return `
  <div class="modhead">
    <h2>设备总览</h2>
    <div class="scope">
      <span class="s"><b>组织：</b>培训</span><span class="s"><b>装置：</b>常减压</span>
      <span class="s"><b>状态：</b>在役</span>
    </div>
    <div class="modtools">
      <span class="lnk" data-action="modal" data-modal="saveState">💾 保存看板状态</span>
      <span class="lnk" data-action="toast" data-msg="看板菜单：编辑与排列 / 重命名 / 新建看板 / 删除（原型）">⋯</span>
    </div>
  </div>
  <div style="padding:8px 12px;border-bottom:1px solid var(--line);font-size:12px;color:#3c4753">
    检查设备清单（Equipment overview） <span class="small">· Original state ▾</span>
    <span class="right small">＋ 分组 · ＋ 区块 · 关闭</span>
  </div>
  <div class="dashgrid">
    <div class="colstack">
      <div class="chartcard">
        <h4>设备数量（Equipment count）</h4><div class="sub">按设备类别 · 矩形树图</div>
        <div class="treemap">
          ${groups.map((g, i) => `<div class="tmcell" style="grid-column:span ${[6, 2, 2, 2, 6, 6][i] || 2};background:${g.color}"
            title="${g.name}: ${g.count}">
            <b>${esc(g.name)}</b><span>${g.count.toLocaleString('en-US')}</span></div>`).join('')}
        </div>
        <div class="legend"><span>共 ${total.toLocaleString('en-US')} 台/条</span><span>悬停查看分类数量</span></div>
      </div>
      <div class="chartcard">
        <h4>趋势（Trend）</h4><div class="sub">近 12 个月 · RELIEF VENT</div>
        ${Charts.area(trend, { width: 620, height: 180, min: 0, max: 260, color: '#7cb342', fill: 'rgba(124,179,66,.18)' })}
        <div class="legend"><span><i style="background:#7cb342"></i>RELIEF VENT</span><span><i style="background:#9dc3e6"></i>RELIEF VALVE</span><span><i style="background:#e8d64a"></i>FLARE</span></div>
      </div>
    </div>
    <div class="colstack">
      <div class="chartcard" style="padding:0">
        <div style="display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid var(--line)">
          <span style="font-size:12px">设备来源区块</span>
          <span class="chip yellow">在役</span>
          <span class="right small">⌕ 漏斗 ⋯</span>
        </div>
        <table class="grid">
          <thead><tr><th>设备类别</th><th class="num">数量</th><th>占比</th></tr></thead>
          <tbody>${groups.map(g => `<tr><td>${esc(g.name)}</td><td class="num">${g.count.toLocaleString('en-US')}</td>
            <td>${(g.count / total * 100).toFixed(1)}%</td></tr>`).join('')}
            <tr class="selected"><td><b>合计</b></td><td class="num"><b>${total.toLocaleString('en-US')}</b></td><td>100%</td></tr></tbody>
        </table>
        <div class="gridfoot"><span>每页 10 条</span><span class="pager"><b>1</b></span></div>
      </div>
      <div class="chartcard">
        <h4>按状态统计</h4>
        ${Charts.stackedBar(['在役', '闲置', '临时停用', '在建', '退役'], [
          { name: '设备', color: '#2b7cd3', values: [13555, 904, 47, 14, 0] }
        ], { width: 400, height: 150 })}
        <div class="legend"><span><i style="background:#2b7cd3"></i>设备</span></div>
      </div>
    </div>
  </div>`;
}
/* 图纸示意（eCH 图纸标注 / 观测点缩略图共用） */
function hxDrawing(annos) {
  return `<svg viewBox="0 0 640 300" preserveAspectRatio="xMidYMid meet">
    <rect x="0" y="0" width="640" height="300" fill="#f7f9fa"/>
    <g stroke="#8fa0ae" fill="#e8eef3" stroke-width="1.2">
      <rect x="150" y="86" width="340" height="128" rx="26"/>
      <rect x="110" y="120" width="40" height="60" rx="4"/>
      <rect x="490" y="120" width="40" height="60" rx="4"/>
      <path d="M150 118 H490 M150 182 H490" stroke-dasharray="4 3"/>
      <circle cx="300" cy="150" r="16" fill="#f2f6f9"/>
    </g>
    <g stroke="#b9c6d1" stroke-width="1">
      <path d="M170 96 V204 M200 96 V204 M230 96 V204 M260 96 V204 M290 96 V204 M320 96 V204 M350 96 V204 M380 96 V204 M410 96 V204 M440 96 V204 M470 96 V204"/>
      <path d="M188 100 V200 M218 100 V200 M248 100 V200 M278 100 V200 M308 100 V200 M338 100 V200 M368 100 V200 M398 100 V200 M428 100 V200 M458 100 V200" opacity=".7"/>
    </g>
    <text x="320" y="248" text-anchor="middle" font-size="11" fill="#77848f">E000199 · 煤油冷却器 · 管束 20 根（对应 20 个监测点）</text>
    <g font-size="9" fill="#9aa4ae">
      <text x="112" y="112">管程入口</text><text x="492" y="112">管程出口</text>
      <text x="150" y="80">壳程</text>
    </g>
    ${annos || ''}
  </svg>`;
}
/* 腐蚀回路：IOW 子页签 / 降级管理视图切换 */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  if (el.dataset.action === 'iow-tab') { UI.iowTab = el.dataset.tab; render(); }
  if (el.dataset.action === 'dm-view') { UI.dmLoopView = el.dataset.view; render(); }
});
/* ============================================================
   CAIR 详情（Episode 1 04:08–04:48）
   ============================================================ */
const CAIR_TABS = ['Details', 'Inspection Event', 'Scope and plan codes', 'Narrative', 'Narrative / Scope', 'Recurrence history', 'Tasks', 'Attachments'];

function cairById(id) { return DB.cares.find(c => c.id === id) || DB.cares[0]; }

function viewCair(id) {
  const c = cairById(id);
  const tab = UI.cairTab || 'Scope and plan codes';
  const nav = CAIR_TABS.map(t => `<a class="${t === tab ? 'on' : ''}" data-action="cair-tab" data-tab="${esc(t)}">${esc(t)}</a>`).join('');
  let body = '';
  if (tab === 'Scope and plan codes') body = cairScope(c);
  else if (tab === 'Narrative') body = cairNarrative(c);
  else if (tab === 'Details') body = cairDetails(c);
  else body = `<div class="pad"><div class="empty">「<b>${esc(tab)}</b>」在原系统中为独立页签，本原型保留入口。</div></div>`;
  return `${crumbs('计划', [...DB.orgPath, c.equipment, c.id])}
  ${pageHead(`计划：${c.id}`, { print: true, extra: `<button class="btn ghost-blue" data-action="go" data-hash="#/ech/${c.ech || 'ECH-0001271'}">来源 eCH</button>` })}
  <div class="ech-head">
    <span class="id">${esc(c.id)}</span>
    <span class="chip yellow">CAIR</span>
    <span class="chip green">CREATED SCHEDULE</span>
    <span class="kv">设备</span><span class="lnk" data-action="go" data-hash="#/equipment/${c.equipment}">${esc(c.equipment)}</span>
    <span class="kv">计划代码</span><span>${esc(c.planCode)}</span>
    <span class="right">${statusChip(c.status)}</span>
  </div>
  <div class="echlayout">
    <aside class="echside">${nav}</aside>
    <div style="min-width:0">${body}</div>
  </div>`;
}

function cairDetails(c) {
  return `${section('详情', `
    <div class="kvtable">
      <div class="kvrow"><span class="k">名称（NAME）</span><span class="v"><b>${esc(c.id)}</b></span></div>
      <div class="kvrow"><span class="k">设备（EQUIPMENT ID）</span><span class="v"><span class="lnk" data-action="go" data-hash="#/equipment/${c.equipment}">${esc(c.equipment)}</span></span></div>
      <div class="kvrow"><span class="k">计划代码（PLAN CODE）</span><span class="v">${esc(c.planCode)}</span></div>
      <div class="kvrow"><span class="k">说明（DESCRIPTION）</span><span class="v">${esc(c.desc)}</span></div>
      <div class="kvrow"><span class="k">创建</span><span class="v">${esc(c.created)} · ${esc(c.by)}</span></div>
      <div class="kvrow"><span class="k">批准</span><span class="v">${esc(c.approvedBy || '—')}</span></div>
    </div>`, { meta: c.status })}`;
}

function cairScope(c) {
  const e = DB.echs.find(x => x.id === c.ech) || DB.echs[0];
  const planned = (e.rows && e.rows.planned) || [];
  const found = (e.rows && e.rows.found) || [];
  return `${section('范围与计划代码（Scope and plan codes）', `
    <div class="gridwrap"><table class="inspect big" style="table-layout:auto">
      <thead><tr><th>PLAN</th><th class="num">PARTS</th><th>CONDITIONS FOUND</th><th class="num">PARTS</th></tr></thead>
      <tbody>
        ${planned.map((p, i) => {
          const f = found[i] || found[0] || {};
          return `<tr>
            <td><b>${esc(p.code)}</b><div class="small">${esc(c.planCode)}</div></td>
            <td class="num">${esc(p.value)}</td>
            <td>${esc(f.code || '—')} ${f.value ? `<span class="small">${esc(f.value)}</span>` : ''}
              ${f.ob ? `<span class="ob">${esc(f.ob)}</span>` : ''}</td>
            <td class="num">${esc(f.part || '—')}</td>
          </tr>`;
        }).join('') || '<tr><td colspan="4" class="empty">尚未从检验数据生成计划</td></tr>'}
      </tbody>
    </table></div>
    <button class="bar3" data-action="cair-plan" style="margin-top:8px">What is planned? <span>▸</span></button>
    <button class="bar3" data-action="toast" data-msg="已打开「发现什么」录入（原型）">What was found? <span>▸</span></button>`, { meta: planned.length + ' 条计划行' })}`;
}

function cairTemplateText(c) {
  const e = DB.echs.find(x => x.id === c.ech) || DB.echs[0];
  return [
    'DATE: ' + e.conditionDate,
    'UNIT: 常减压装置',
    'EQUIPMENT ID: ' + e.equipment,
    'EQUIPMENT NAME: 煤油冷却器',
    'INSPECTOR: ' + DB.user + ' (API-570)',
    'INSPECTION COMPANY: SGS',
    '',
    'SUMMARY: 按计划完成外部目视检验；涂层局部劣化 5–20%，未见明显减薄。',
    'LOCATION: 管束东侧封头附近。',
    'LEAKAGE: 无。',
    'INSULATION: 保温层完好，局部密封破损。',
    'COATING: 局部起皮并伴随锈蚀，面积约 1.5 m²。',
    'VALVES/FLANGES/FLANGE BOLTING: 无异常。',
    'SUPPORTS: 无异常。',
    'VIBRATION: 无。',
    'MISALIGNMENT: 无。'
  ].join('\n');
}

function cairNarrative(c) {
  const text = c.narrativeText || cairTemplateText(c);
  return `${section('叙述（Narrative）', `
    <div class="flexline" style="margin-bottom:6px">
      <span class="small">结构化模板：DATE / UNIT / PIPING ID / INSPECTOR / SUMMARY / LOCATION / LEAKAGE / INSULATION / COATING / VALVES…</span>
      <span class="right"><button class="btn sm" data-action="cair-default">插入默认模板</button></span>
    </div>
    <textarea id="cairNarrative" style="width:100%;min-height:300px;font-family:ui-monospace,Consolas,monospace;font-size:11px;line-height:1.7;border:1px solid #cfd8e0;padding:10px">${esc(text)}</textarea>
    <div class="flexline" style="margin-top:8px"><button class="btn primary sm" data-action="cair-save-narrative">保存叙述</button></div>`,
  { meta: '结构化模板' })}`;
}
/* CAIR 交互 */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
  if (a === 'cair-tab') { UI.cairTab = el.dataset.tab; render(); }
  if (a === 'cair-default') {
    const ta = document.getElementById('cairNarrative');
    if (ta) { ta.value = cairTemplateText(cairById(UI.cairId || DB.cares[0].id)); toast('已插入默认叙述模板'); }
  }
  if (a === 'cair-save-narrative') {
    const c = cairById(UI.cairId || DB.cares[0].id);
    c.narrativeText = readVal('cairNarrative', '');
    toast('叙述已保存');
    render();
  }
  if (a === 'cair-plan') { toast('已打开计划行编辑器（原型）：可在检验数据里维护 REPAIRS PLANNED'); }
});
/* 计算测量集（由弹窗确认后调用） */
function msetCompute(id) {    const m = msetById(id || UI.msetId);
    if (!m) return;
    m.entry = m.entry || {};
    const table = document.getElementById('msetGrid');
    if (table) {
      table.querySelectorAll('tbody tr').forEach(tr => {
        const name = tr.children[0].textContent.trim();
        const val = parseFloat((tr.children[3].textContent || '').trim());
        if (!isNaN(val)) {
          m.entry[name] = { date: (tr.children[2].textContent || '').trim(), value: val };
          const cml = DB.cmls.find(c => c.name === name);
          if (cml) { cml.lastValue = val; cml.status = '已测量'; }
        }
      });
    }
    m.status = 'Imported';
    m.updatedBy = DB.user;
    toast('测量集已保存并计算 — 腐蚀速率与剩余寿命已更新');
    render();
    return;
  }

/* 回路详情：页签作为锚点，点击平滑滚动到对应区块 */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-action="loop-jump"]');
  if (!el) return;
  const target = document.getElementById(el.dataset.target);
  if (!target) return;
  const top = target.getBoundingClientRect().top + window.scrollY - 52;
  window.scrollTo({ top, behavior: 'smooth' });
  const bar = document.getElementById('loop-anchors');
  if (bar) {
    Array.from(bar.querySelectorAll('a')).forEach(a => a.classList.remove('active'));
    el.classList.add('active');
  }
});

define('equipOverviewBody', equipOverviewBody);
define('rbiLinkCard', rbiLinkCard);
define('flowModalSave', flowModalSave);

registerRoutes({
  ech: p => viewEch(p[1] || 'ECH-0001285'),
  cair: p => { UI.cairId = p[1]; return viewCair(p[1] || DB.cares[0].id); },
  mset: p => (p[1] === 'new' ? viewMsetNew() : viewMset(p[1] || DB.measurementSets[0].id))
});
