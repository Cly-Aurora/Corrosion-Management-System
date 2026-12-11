/* 通用 UI 组件与格式化工具（纯模板字符串，无框架） */
import DB from '../data/db.js';
import { state } from './store.js';

const $ = (s, r = document) => r.querySelector(s);

const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function statusChip(s) {
  const t = String(s);
  let c = 'grey';
  if (/已批准|已实施|在役|启用|已计算|已完成|绿色|已测量|最终批准|已同步|已连接|已签认/.test(t)) c = 'green';
  if (/草稿|进行中|待处理|实施中|琥珀|警告|黄色|待审批|待检验/.test(t)) c = 'amber';
  if (/已取消|拒绝|红色|停用|失败|超限/.test(t)) c = 'red';
  if (/蓝色|许可/.test(t)) c = 'blue';
  return `<span class="chip ${c}">${esc(s)}</span>`;
}

function iconBtn(glyph, title, action) {
  return `<button class="iconbtn" title="${esc(title)}" data-action="${action || 'noop'}">${glyph}</button>`;
}

function toast(msg, kind = 'ok') {
  let host = $('.toasts');
  if (!host) { host = document.createElement('div'); host.className = 'toasts'; document.body.appendChild(host); }
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.innerHTML = `<span>${kind === 'ok' ? '✓' : '!'}</span><span>${esc(msg)}</span>`;
  host.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .25s'; setTimeout(() => el.remove(), 260); }, 2600);
}

/* ---------------- 外壳 ---------------- */

function crumbs(title, path, search = true) {
  const segs = path.map((p, i) => `${i ? '<span class="gt">&gt;</span>' : ''}<span class="seg">${esc(p)}</span>`).join('');
  return `<div class="crumbbar">
    <div class="ctitle">${esc(title)}</div>
    <div class="crumb-path">${segs}</div>
    ${search ? `<div class="search"><input placeholder="搜索"><span class="mag">⌕</span></div>` : ''}
  </div>`;
}

function pageHead(title, { edit, print, close, extra = '' } = {}) {
  const icons = [
    iconBtn('ⓘ', '信息', 'toast'),
    iconBtn('⧉', '复制', 'toast'),
    iconBtn('↻', '刷新', 'reload'),
    iconBtn('☰', '关联记录', 'toast')
  ].join('');
  return `<div class="pagehead">
    <h1>${title}</h1>
    ${icons}
    <div class="right">
      ${extra}
      ${edit ? `<button class="btn" data-action="toast" data-msg="原型未开放编辑模式">✎ 编辑</button>` : ''}
      ${print ? `<button class="btn" data-action="print">🖶 打印</button>` : ''}
      ${close !== false ? `<button class="iconbtn" title="关闭" data-action="go" data-hash="#/equipment">✕</button>` : ''}
    </div>
  </div>`;
}

function tabsHTML(items, active, key) {
  return `<div class="tabs">${items.map(t => `<a href="javascript:void 0" class="${t === active ? 'active' : ''}" data-action="tab" data-tab="${esc(t)}" data-key="${key}">${esc(t)}</a>`).join('')}</div>`;
}

function section(title, body, { meta = '', tools = '', key = '', collapsed = false } = {}) {
  const isCol = collapsed || (key && state.section[key]);
  return `<section class="section ${isCol ? 'collapsed' : ''}" ${key ? `data-section="${key}"` : ''}>
    <div class="section-head" data-action="collapse">
      <span class="caret">▾</span>
      <h2>${title}</h2>
      ${meta ? `<span class="meta">${meta}</span>` : ''}
      <span class="tools">${tools}</span>
    </div>
    <div class="section-body">${body}</div>
  </section>`;
}

function grid({ id, columns, rows, search = true, page = 25, tools = true }) {
  const th = columns.map(c => `<th ${c.w ? `style="width:${c.w}"` : ''}>${c.label}${c.filter ? '<span class="f">▾</span>' : ''}</th>`).join('');
  const body = Array.isArray(rows) ? rows.join('') : rows;
  return `<div class="gridwrap">
    ${tools ? gridTools(id, search) : ''}
    <div class="grid-scroll">
      <table class="grid" id="${id}">
        <thead><tr>${th}</tr></thead>
        <tbody>${body}</tbody>
      </table>
    </div>
    <div class="gridfoot"><span>每页条数</span><span class="pager"><b>${page}</b> ▾</span></div>
  </div>`;
}

function gridTools(id, search) {
  const names = ['新增', '删除', '复制', '筛选', '上传', '下载', '模板', '图表', '设置'];
  const icons = ['＋', '－', '⧉', '▤', '⇪', '⇩', '⌗', '◫', '⚙'];
  return `<div class="gridtools" data-gridtools="${id}">
    ${icons.map((i, n) => `<span class="ti ${n === 1 ? 'danger' : ''}" title="${names[n]}" data-action="toast" data-msg="原型未启用「${names[n]}」">${i}</span>`).join('')}
    <span class="tsep"></span>
    ${search ? `<span class="gsearch"><input placeholder="输入关键字" data-filter="${id}"><span class="mag">⌕</span></span>` : ''}
  </div>`;
}

function modalHTML(name) {
  const wrap = (title, body, okLabel = '保存') => `<div class="modal-mask" data-action="close-modal">
    <div class="modal" data-stop="1">
      <div class="modal-head"><h3>${title}</h3><span class="x" data-action="close-modal">✕</span></div>
      <div class="modal-body">${body}</div>
      <div class="modal-foot"><button class="btn" data-action="close-modal">取消</button><button class="btn primary" data-action="modal-save" data-modal="${name}">${okLabel}</button></div>
    </div></div>`;

  if (name === 'newLoop') return wrap('腐蚀回路', `
    <div class="field"><label>父单元 ID <span class="req">*</span></label>
      <input class="req" type="text" value="INPEX-IL-DISTILLING"></div>
    <div class="field"><label>层级</label>
      <input type="text" value="W-IMS 培训 / 培训装置 / 常减压装置" readonly></div>
    <div class="field"><label>腐蚀回路编号 <span class="req">*</span></label>
      <input class="req" type="text" value="INPEXS4-CEMD"></div>
    <div class="field"><label>腐蚀回路名称 <span class="req">*</span></label>
      <input class="req" type="text" value="常压塔顶系统"></div>
    <div class="field"><label>启用</label><input type="checkbox" checked></div>
    <div class="field"><label>生效日期</label><input type="text" placeholder="DD/MM/YYYY"></div>`);

  if (name === 'newEch') return wrap('新建条件历史', `
    <div class="field-2">
      <div class="field"><label>条件日期 <span class="req">*</span></label><input class="req" type="text" value="2026-12-10"></div>
      <div class="field"><label>当前事件 <span class="req">*</span></label><input class="req" type="text" value="检验"></div>
    </div>
    <div class="field"><label>说明</label><input type="text" value="外部目视检验"></div>
    <div class="field"><label>范围</label><select><option>INSP007511 — 外部检验</option><option>INSP007569 — 外部检验</option></select></div>
    <div class="field"><label>叙述</label><textarea placeholder="可使用设备的语音识别输入…"></textarea></div>`);

  if (name === 'addBarrier') return wrap('添加屏障', `
    <div class="field"><label>降级机制 <span class="req">*</span></label>
      <select class="req">${DB.dms.map(d => `<option>${d.code} — ${d.name}</option>`).join('')}</select></div>
    <div class="field"><label>屏障类型 <span class="req">*</span></label>
      <select class="req"><option>涂层与涂装</option><option>pH 控制</option><option>缓蚀剂</option><option>检验发现</option></select></div>
    <div class="field"><label>指标</label><select><option>检验发现</option><option>工艺数据</option><option>规格</option><option>腐蚀速率计算</option></select></div>
    <div class="field"><label>完整性操作窗口（IOW）</label><select><option>— 无 —</option><option>pH / 温度</option></select></div>
    <div class="field-2">
      <div class="field"><label>用户后果</label><select><option>中</option><option>高</option><option>低</option></select></div>
      <div class="field"><label>可能性</label><select><option>低</option><option>中</option><option>高</option></select></div>
    </div>
    <div class="field"><label>下次更新</label><input type="text" value="2026-06-01"></div>`, '添加屏障');

  if (name === 'addDm') return wrap('降级机制', `
    <div class="field"><label>名称 <span class="req">*</span></label><input class="req" type="text" placeholder="例如：外部保温层下腐蚀（碳钢）"></div>
    <div class="field-2">
      <div class="field"><label>类别</label><select><option>外部</option><option>内部</option><option>老化相关</option></select></div>
      <div class="field"><label>策略</label><select><option>外检策略</option><option>内检策略</option></select></div>
    </div>
    <div class="field-2">
      <div class="field"><label>缓解后腐蚀速率</label><input type="text" value="0.10"></div>
      <div class="field"><label>未缓解腐蚀速率</label><input type="text" value="0.20"></div>
    </div>
    <div class="field"><label>备注</label><textarea></textarea></div>`);

  if (name === 'addScope') {
    const rid = (state.modalCtx && state.modalCtx.rbi) || '';
    return wrap('加入范围', `
    ${rid ? `<div class="msg info" style="margin:0 0 10px"><span class="ic">ⓘ</span><span>风险评估 <b>${esc(rid)}</b> 将加入下列检验计划的范围；保存后状态变为「已实施」。</span></div>` : ''}
    <div class="field"><label>检验计划 <span class="req">*</span></label>
      <select class="req" id="scopeSchedule"><option>INSP007511 — 外部检验（2020-08-21）</option><option>INSP007569 — 外部检验（2024-04-30）</option><option>D000000035 — 腐蚀（2020-08-21）</option></select></div>
    <div class="field"><label>所需无损检测（计划代码）</label><select><option>超声测厚</option><option>外部目视</option><option>— 无 —</option></select></div>
    <div class="msg warn"><span class="ic">⚠</span><span>保存后将确认计划范围警告，并把该风险评估状态置为<b>已实施</b>。</span></div>`, '加入范围');
  }

  if (name === 'linkRbi') {
    const cid = (state.modalCtx && state.modalCtx.cid) || 'C-000199-A';
    return wrap('选择风险评估（间隔系数继承）', `
    <div class="msg info" style="margin:0 0 10px"><span class="ic">ⓘ</span><span>回路 <b>${esc(cid)}</b> 将继承所选部件 RBI 评估的间隔因子；腐蚀计算随之采用驱动 CML 的实际腐蚀速率与腐蚀裕量。</span></div>
    <div class="field"><label>风险评估 <span class="req">*</span></label>
      <select class="req" id="rbiPick">${DB.rbi.map(r => `<option value="${r.assessment}">${r.assessment} — ${esc(r.component)}（${r.status}）</option>`).join('')}</select></div>
    <div class="field"><label>间隔系数</label><input type="text" id="rbiFactor" value="0.90"></div>
    <div class="msg warn"><span class="ic">⚠</span><span>保存后请点击回路详情中的「快速保存」以写回计算结果。</span></div>`, '关联');
  }

  if (name === 'saveState') return wrap('保存看板状态', `
    <div class="field"><label>名称 <span class="req">*</span></label><input class="req" type="text" value="腐蚀管理 - 红色屏障"></div>
    <div class="msg warn" style="margin:0"><span class="ic">⚠</span><span>将保存当前筛选：红色、琥珀色、黄色 · 全部屏障</span></div>`, '保存');

  if (name === 'newComponent') return wrap('新建部件', `
    <div class="field"><label>部件名称 <span class="req">*</span></label><input class="req" type="text"></div>
    <div class="field"><label>腐蚀回路</label><select>${DB.loops.map(l => `<option>${l.id} — ${l.name}</option>`).join('')}</select></div>
    <div class="field"><label>失效模式</label><select><option>老化相关</option><option>非老化相关</option></select></div>`);

  return '';
}

export { $, $$, esc, statusChip, iconBtn, toast, crumbs, pageHead, tabsHTML, section, grid, gridTools, modalHTML };
