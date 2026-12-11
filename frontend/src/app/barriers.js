import DB from '../data/db.js';
import { esc, statusChip, toast, crumbs, pageHead, grid } from '../core/ui.js';
import { render, registerRoutes } from '../core/router.js';
import { ui as UI } from '../core/store.js';

/* ============================================================
   屏障清单与屏障处理（CMF 驾驶舱下钻）
   —— 驾驶舱 KPI「红色屏障 60」→ 屏障清单 → 单个屏障的处理面板
   ============================================================ */

const BARRIER_STATUS_LABEL = { red: '红色', amber: '琥珀色', yellow: '黄色', green: '绿色', blue: '蓝色' };
const BARRIER_STATUS_COLOR = { red: '#c0504d', amber: '#e8a33d', yellow: '#e8d64a', green: '#7cb342', blue: '#5b9bd5' };

function barrierScore(b) {
  const c = { 高: 3, 中: 2, 低: 1 }[b.consequence] || 2;
  const l = { 高: 3, 中: 2, 低: 1 }[b.likelihood] || 2;
  return c * l;
}
function barrierBand(b) {
  /* 屏障状态由指标计算得出（原系统语义）；只有缺状态时才退回后果×可能性 */
  if (b.status) return b.status;
  const s = barrierScore(b);
  return s >= 6 ? 'red' : s >= 4 ? 'amber' : s >= 2 ? 'yellow' : 'green';
}
function barrierRows(status) {
  return DB.barriers
    .map((b, i) => Object.assign({}, b, { idx: i, band: barrierBand(b) }))
    .filter(b => !status || status === '全部' || b.band === status || b.status === status);
}

function viewBarriers() {
  const qs = new URLSearchParams((location.hash.split('?')[1]) || '');
  const status = qs.get('status') || UI.barrierFilter || '全部';
  const dm = qs.get('dm') || UI.barrierDm || '';
  UI.barrierFilter = status;
  UI.barrierDm = dm;
  const rows = barrierRows(status).filter(b => !dm || b.dm === dm);
  const chips = ['全部', 'red', 'amber', 'yellow', 'green'];
  const tbl = rows.map(b => `<tr>
    <td><span class="dot" style="background:${BARRIER_STATUS_COLOR[b.band]};width:8px;height:8px"></span>
      <span class="lnk" data-action="barrier-open" data-idx="${b.idx}">${esc(b.type)}</span></td>
    <td>${esc(b.dm)}</td>
    <td>${esc(b.equipment || 'E000199')} · <span class="lnk" data-action="go" data-hash="#/loop/${esc(b.loop || 'INPEXS4-CEMD')}">${esc(b.loop || 'INPEXS4-CEMD')}</span></td>
    <td>${esc(b.consequence)}</td>
    <td>${esc(b.likelihood)}</td>
    <td class="num">${barrierScore(b)}</td>
    <td>${statusChip(BARRIER_STATUS_LABEL[b.band])}</td>
    <td>${esc(b.indicator)}</td>
    <td>${esc(b.nextUpdate)}</td>
    <td><button class="btn sm primary" data-action="barrier-open" data-idx="${b.idx}">处理</button></td>
  </tr>`).join('');
  return `${crumbs('屏障', [...DB.orgPath, '屏障清单'])}
  ${pageHead('屏障清单（Barrier List）', { close: false, extra: `<button class="btn ghost-blue" data-action="go" data-hash="#/home?view=cmf">返回驾驶舱</button>` })}
  <div class="pad">
    <div class="msg info"><span class="ic">ⓘ</span><span>屏障风险由「后果 × 可能性」计算：≥6 红色、4–5 琥珀色、2–3 黄色、1 绿色。点「处理」打开单个屏障面板，可创建整改 CARE 或标记已缓解。</span></div>
    <div class="flexline" style="margin:8px 0">
      <span class="kv">按状态筛选</span>
      ${chips.map(c => `<button class="dashbtn ${status === c ? 'active' : ''}" data-action="barrier-filter" data-status="${c}">${c === '全部' ? '全部' : BARRIER_STATUS_LABEL[c]}</button>`).join('')}
      ${dm ? `<span class="chip blue">降级机制：${esc(dm)} <a href="javascript:void 0" data-action="barrier-clear-dm" style="color:#fff;margin-left:4px">✕</a></span>` : ''}
      <span class="right small">共 ${rows.length} 个屏障 · 其中红色 ${rows.filter(b => barrierBand(b) === 'red').length} 个</span>
    </div>
    <div class="gridwrap"><table class="grid">
      <thead><tr><th>屏障</th><th>降级机制</th><th>设备 / 回路</th><th>后果</th><th>可能性</th><th class="num">风险分</th><th>状态</th><th>指标</th><th>下次复核</th><th style="width:80px"></th></tr></thead>
      <tbody>${tbl || '<tr><td colspan="10" class="empty">没有符合条件的屏障</td></tr>'}</tbody>
    </table><div class="gridfoot"><span>每页 25 条</span><span class="pager"><b>1</b></span></div></div>
  </div>`;
}

/* ---------- 屏障处理面板 ---------- */
function riskMatrixHTML(b) {
  const cs = ['高', '中', '低'], ls = ['高', '中', '低'];
  const color = s => s >= 6 ? '#c0504d' : s >= 4 ? '#e8a33d' : s >= 2 ? '#e8d64a' : '#7cb342';
  const head = `<tr><th style="width:34px"></th>${cs.map(c => `<th class="num">后果 ${c}</th>`).join('')}</tr>`;
  const body = ls.map(l => `<tr><th class="num">可能性 ${l}</th>${cs.map(c => {
    const s = ({ 高: 3, 中: 2, 低: 1 }[c]) * ({ 高: 3, 中: 2, 低: 1 }[l]);
    const on = (b.consequence === c && b.likelihood === l) ? ' sel' : '';
    return `<td class="rmcell${on}" style="background:${color(s)}">${s}</td>`;
  }).join('')}</tr>`).join('');
  return `<table class="riskmatrix">${head}${body}</table>`;
}

function barrierPanelHTML(b, idx) {
  const band = barrierBand(b);
  return `<div class="modal-mask"><div class="modal" style="max-width:760px">
    <div class="modal-head">
      <h3><span class="dot" style="background:${BARRIER_STATUS_COLOR[band]};width:10px;height:10px"></span>
        ${esc(b.dm)} — ${esc(b.type)}</h3>
      <span class="x" data-action="barrier-close">✕</span>
    </div>
    <div class="modal-body">
      <div class="statusband" style="background:${BARRIER_STATUS_COLOR[band]}">
        Status: ${BARRIER_STATUS_LABEL[band]} per ${esc(b.nextUpdate)} · 风险分 ${barrierScore(b)}
      </div>
      <div class="bpgrid">
        <div>
          <div class="kv2"><span>Driving RBI Consequence</span><b>${esc(b.consequence)}</b></div>
          <div class="kv2"><span>User Consequence</span><b>${esc(b.consequence === '高' ? '3 (H)' : '2 (M)')}</b></div>
          <div class="kv2"><span>Likelihood of an LOPC</span><b>${esc(b.likelihood)}</b></div>
          <div class="kv2"><span>Barrier Risk</span><b>${barrierScore(b)}</b></div>
          <div class="grp">Materials</div>
          <div class="small">${esc(b.material || '碳钢')}</div>
          <div class="grp">Indicators</div>
          <div class="small">${esc(b.indicator)}${b.iow ? ' · 关联 IOW：' + esc(b.iow) : ''}</div>
          <div class="grp">说明</div>
          <div class="small">${esc(b.note || '该屏障的指标已超出目标值，需要复核并制定整改。')}</div>
        </div>
        <div>${riskMatrixHTML(b)}</div>
      </div>
      <div class="grp" style="margin-top:10px">Indicators and Actions planned</div>
      <div class="gridwrap"><table class="grid">
        <thead><tr><th>降级机制</th><th>屏障类型</th><th>状态</th><th>指标</th><th>设备</th><th>Looking for</th><th>Actions</th><th>Action date</th></tr></thead>
        <tbody><tr>
          <td>${esc(b.dm)}</td><td>${esc(b.type)}</td><td>${statusChip(BARRIER_STATUS_LABEL[band])}</td>
          <td>${esc(b.indicator)}</td><td>${esc(b.equipment || 'E000199')}</td>
          <td class="small">${esc(b.note ? '指标超出目标值' : '—')}</td>
          <td>${b.action ? `<span class="chip amber">${esc(b.action)}</span>` : '<span class="small">—</span>'}</td>
          <td>${esc(b.nextUpdate)}</td>
        </tr></tbody>
      </table></div>
    </div>
    <div class="modal-foot">
      <button class="btn" data-action="barrier-close">关闭</button>
      <button class="btn" data-action="barrier-recheck" data-idx="${idx}">更新指标</button>
      <button class="btn" data-action="barrier-mitigate" data-idx="${idx}">标记已缓解</button>
      <button class="btn primary" data-action="barrier-care" data-idx="${idx}">创建整改 CARE</button>
    </div>
  </div></div>`;
}

function openBarrierPanel(idx) {
  const b = DB.barriers[idx];
  if (!b) return;
  const host = document.createElement('div');
  host.id = 'modal-host';
  host.innerHTML = barrierPanelHTML(b, idx);
  document.body.appendChild(host);
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
  if (a === 'barrier-filter') {
    UI.barrierFilter = el.dataset.status;
    location.hash = '#/barriers?status=' + encodeURIComponent(el.dataset.status);
    render();
    return;
  }
  if (a === 'barrier-clear-dm') {
    UI.barrierDm = '';
    location.hash = '#/barriers?status=' + encodeURIComponent(UI.barrierFilter || '全部');
    render();
    return;
  }
  if (a === 'barrier-open') { openBarrierPanel(Number(el.dataset.idx)); return; }
  if (a === 'barrier-close') {
    const host = document.getElementById('modal-host');
    if (host) host.remove();
    return;
  }
  if (a === 'barrier-care') {
    const b = DB.barriers[Number(el.dataset.idx)];
    if (!b) return;
    const id = 'CARE-' + String(DB.careSeq++).padStart(6, '0');
    DB.cares.unshift({
      id, equipment: b.equipment || 'E000199', ech: 'ECH-0001285', planCode: 'BOPE790175',
      desc: `${b.dm} · ${b.type} 整改（屏障风险 ${barrierScore(b)}）`, status: '草稿',
      created: nowStamp(), by: DB.user, approvedBy: null
    });
    b.action = id;
    b.status = 'amber';
    const ech = DB.echs.find(x => x.id === (b.ech || 'ECH-0001285')) || DB.echs[0];
    if (ech) {
      ech.cares = ech.cares || [];
      if (ech.cares.indexOf(id) < 0) ech.cares.push(id);
    }
    const host = document.getElementById('modal-host');
    if (host) host.remove();
    toast('已创建整改 CARE ' + id + '，屏障状态暂降为琥珀色，待整改验收');
    render();
    return;
  }
  if (a === 'barrier-mitigate') {
    const b = DB.barriers[Number(el.dataset.idx)];
    if (!b) return;
    b.status = 'green';
    b.consequence = '中';
    b.likelihood = '低';
    b.reviewed = nowStamp();
    const host = document.getElementById('modal-host');
    if (host) host.remove();
    toast('屏障已标记为已缓解 — 待下一周期复核保持');
    render();
    return;
  }
  if (a === 'barrier-recheck') {
    const b = DB.barriers[Number(el.dataset.idx)];
    if (!b) return;
    b.reviewed = nowStamp();
    toast('指标已重算：' + b.dm + ' / ' + b.indicator + '（模拟取最新检验与 PI 值）');
    render();
    return;
  }
});


registerRoutes({ barriers: () => viewBarriers() });
