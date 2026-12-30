/* equipment —— 设备资产台账（动态资产树 + 真实核认/机理状态）与设备详情路由 */
import DB from '../data/db.js';
import { ui } from '../core/store.js';
import { render, registerRoutes } from '../core/router.js';
import { esc, statusChip } from '../core/ui.js';
import { tasksForAsset } from '../core/tasks.js';
import { assetPartCount } from '../core/parts.js';
import { renderEquipmentDetail } from './equipment-detail.js';
import { formatTemperatureDisplay } from '../core/temperature-display.js';
import { getScopedLoops, assetsForLoopScope } from '../core/corrosion-alerts.js';
import { activeConditionUnitsForAsset } from '../core/contact-surfaces.js';
import {
  isConditionConfirmed,
  validRecognitionOf,
  candidateItemsFromRecognition
} from '../core/condition-review.js';

function assetTasks(e) {
  return tasksForAsset(e.id).filter(t => t.status !== '已驳回');
}

function assetTaskBadge(e) {
  const ts = assetTasks(e);
  if (!ts.length) return e.status || '在役';
  const sts = new Set(ts.map(t => t.status));
  if (sts.has('超期')) return '待执行（超期）';
  if (sts.has('待确认')) return '待确认';
  if (sts.has('在期')) return '待执行（在期）';
  return '已闭环';
}

function assetConditionSummary(e) {
  const units = activeConditionUnitsForAsset(e);
  let confirmed = 0;
  let eff = 0;
  let pend = 0;
  units.forEach(unit => {
    if (!isConditionConfirmed(unit)) return;
    confirmed += 1;
    const valid = validRecognitionOf(unit);
    if (!valid || !Array.isArray(valid.mechanisms)) return;
    eff += valid.mechanisms.filter(m =>
      m && m.source === '人工' && (m.status === '确定' || m.status === '疑似')
    ).length;
    pend += candidateItemsFromRecognition(valid).filter(m =>
      m && m.source === '推荐' && (m.status === '疑似' || m.status === '潜在')
    ).length;
  });
  return { confirmed, total: units.length, eff, pend };
}

function filteredEquipment(allLoops) {
  const q = (ui.eqQuery || '').trim().toLowerCase();
  const kind = ui.eqKind || '全部';
  const condFilter = ui.eqCondFilter || '全部';
  const risk = ui.eqRisk || '全部';
  const node = ui.eqNode || 'ALL';
  const baseAll = Array.isArray(DB.equipment) ? DB.equipment : [];

  let allowedByLoop = null;
  if (ui.eqTreeTab === 'loop' && node !== 'ALL') {
    const picked = allLoops.filter(lp => lp && lp.id === node);
    const loopAssets = picked.length ? assetsForLoopScope(baseAll, picked, false) : [];
    allowedByLoop = new Set(loopAssets.map(a => String(a.id || '').trim()));
  }

  const list = baseAll.filter(e => {
    if (kind === '设备' && e.isPipe) return false;
    if (kind === '管道' && !e.isPipe) return false;
    if (ui.eqTreeTab === 'asset' && node !== 'ALL' && e.section !== node) return false;
    if (allowedByLoop && !allowedByLoop.has(String(e.id || '').trim())) return false;
    if (condFilter !== '全部') {
      const cs = assetConditionSummary(e);
      if (condFilter === '已确认' && !(cs.total > 0 && cs.confirmed === cs.total)) return false;
      if (condFilter === '待核认' && cs.total > 0 && cs.confirmed === cs.total) return false;
    }
    if (risk === 'Ⅳ' && e.riskEval !== 'Ⅳ') return false;
    if (risk === 'Ⅲ' && e.riskEval !== 'Ⅲ') return false;
    if (risk === '限压运行' && e.status !== '限压运行') return false;
    if (q) {
      const hay = `${e.id} ${e.short} ${e.material} ${e.medium || ''} ${e.section || ''} ${e.group}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (ui.eqSort === 'tag') {
    return list.slice().sort((a, b) => String(a.id || '').localeCompare(String(b.id || '')));
  }
  const rank = s => (s.includes('超期') ? 0 : s.includes('待确认') ? 1 : s.includes('在期') ? 2 : 3);
  return list.slice().sort((a, b) => {
    const rCmp = rank(assetTaskBadge(a)) - rank(assetTaskBadge(b));
    if (rCmp) return rCmp;
    const ca = assetConditionSummary(a);
    const cb = assetConditionSummary(b);
    if (cb.eff !== ca.eff) return cb.eff - ca.eff;
    if (cb.pend !== ca.pend) return cb.pend - ca.pend;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });
}

function buildSectionDisplayLabels(secEntries) {
  const names = secEntries.map(([k]) => String(k || ''));
  const labels = new Map();
  let prefix = '';
  if (names.length >= 2) {
    const first = names[0];
    let sharedLen = first.length;
    for (let i = 1; i < names.length; i += 1) {
      let j = 0;
      const cur = names[i];
      while (j < sharedLen && j < cur.length && first[j] === cur[j]) j += 1;
      sharedLen = j;
    }
    const raw = first.slice(0, sharedLen);
    const cut = raw.lastIndexOf('_');
    if (cut >= 0) prefix = raw.slice(0, cut + 1);
  }
  names.forEach(name => {
    const suffix = prefix && name.startsWith(prefix) ? name.slice(prefix.length) : name;
    labels.set(name, suffix || name);
  });
  return labels;
}

function viewEquipmentList() {
  const all = Array.isArray(DB.equipment) ? DB.equipment : [];
  const { allLoops } = getScopedLoops(DB.loopDataMap, DB.loopLedger, 'ALL');
  const rowsData = filteredEquipment(allLoops);
  const tq = (ui.eqTreeQuery || '').trim().toLowerCase();

  const secMap = new Map();
  all.forEach(e => {
    const k = e.section || '未分类';
    secMap.set(k, (secMap.get(k) || 0) + 1);
  });
  const sectionLabels = buildSectionDisplayLabels(Array.from(secMap.entries()));
  const secNodes = Array.from(secMap.entries()).filter(([k]) => !tq || k.toLowerCase().includes(tq));
  const loopNodes = allLoops.filter(lp => {
    if (!tq) return true;
    return `${lp.id} ${lp.name || ''}`.toLowerCase().includes(tq);
  });

  const treeHTML = ui.eqTreeTab === 'loop'
    ? `<div class="atree-node ${ui.eqNode === 'ALL' ? 'on' : ''}" data-action="eq-node" data-node="ALL" title="全部回路资产">
         <span>🔗</span><span>全部回路资产</span><span class="cnt">${all.length}</span>
       </div>
       ${loopNodes.map(lp => {
         const cnt = assetsForLoopScope(all, [lp], false).length;
         const label = lp.name ? `${lp.id} ${lp.name}` : lp.id;
         return `<div class="atree-node child ${ui.eqNode === lp.id ? 'on' : ''}" data-action="eq-node" data-node="${esc(lp.id)}" title="${esc(label)}">
           <span>▸</span><span>${esc(label)}</span><span class="cnt">${cnt}</span>
         </div>`;
       }).join('')}`
    : `<div class="atree-node ${ui.eqNode === 'ALL' ? 'on' : ''}" data-action="eq-node" data-node="ALL" title="全部纳管资产（${esc(DB.plant)}）">
         <span>🏭</span><span>全部纳管资产（${esc(DB.plant)}）</span><span class="cnt">${all.length}</span>
       </div>
       ${secNodes.map(([sec, cnt]) => {
         const display = sectionLabels.get(sec) || sec;
         return `<div class="atree-node child ${ui.eqNode === sec ? 'on' : ''}" data-action="eq-node" data-node="${esc(sec)}" title="${esc(sec)}">
           <span>▸</span><span>${esc(display)}</span><span class="cnt">${cnt}</span>
         </div>`;
       }).join('')}`;

  const eqCount = all.filter(e => !e.isPipe).length;
  const pipeCount = all.length - eqCount;

  const rows = rowsData.map(e => {
    const cs = assetConditionSummary(e);
    const pct = cs.total ? Math.round((cs.confirmed / cs.total) * 100) : 0;
    const partCount = assetPartCount(e);
    const tempText = formatTemperatureDisplay(e.workT) ? `${esc(formatTemperatureDisplay(e.workT))} ℃` : '—';
    const pressText = e.workP ? `${esc(e.workP)} MPa` : '—';
    const badge = assetTaskBadge(e);
    const loopIds = Array.isArray(e.loopIds)
      ? e.loopIds.map(id => String(id || '').trim()).filter(Boolean).sort()
      : (e.loopId ? [String(e.loopId)] : []);
    const loopHtml = loopIds.length
      ? loopIds.map(id => `<a class="lnk" data-loop-id="${esc(id)}" href="#/loop/${encodeURIComponent(id)}">${esc(id)}</a>`).join(' / ')
      : '<span class="muted">未挂载</span>';
    const mechHtml = (cs.eff || cs.pend)
      ? `${cs.eff ? `<span class="chip blue">生效 ${cs.eff}</span> ` : ''}${cs.pend ? `<span class="chip amber">待裁 ${cs.pend}</span>` : ''}`
      : cs.total > 0 && cs.confirmed === cs.total
        ? '<span class="muted">无待裁</span>'
        : '<span class="muted">待核认工况</span>';
    const progFillStyle = pct === 100 ? `width:${pct}%;background:var(--green)` : `width:${pct}%`;
    const rowCls = badge.includes('超期') ? 'cmf-row-high' : badge.includes('待确认') ? 'cmf-row-warn' : badge.includes('在期') ? 'cmf-row-ok' : '';

    return `<tr class="${rowCls}">
      <td><span class="lnk" data-action="go" data-hash="#/equipment/${esc(e.id)}"><b>${esc(e.id)}</b></span></td>
      <td><div class="cell-main">${esc(e.short)}</div><div class="cell-sub">${esc(e.group)}${partCount ? ` · 部件 ${partCount} 个` : ''}</div></td>
      <td class="small">${esc(e.material)}</td>
      <td class="comp-mono"><div class="cell-main">${tempText}</div><div class="cell-sub">${pressText}</div></td>
      <td><div class="cell-main">${esc(e.section || '—')}</div><div class="cell-sub">${loopHtml}</div></td>
      <td>
        <div class="dash-prog-wrap">
          <div class="dash-prog-track"><div class="dash-prog-fill" style="${progFillStyle}"></div></div>
          <span class="dash-prog-txt">${cs.confirmed}/${cs.total}</span>
        </div>
      </td>
      <td>${mechHtml}</td>
      <td><div>${statusChip(badge)}</div><div class="cell-sub">${esc(e.lastModified)}</div></td>
    </tr>`;
  }).join('');

  return `
  <div class="dash-headbar">
    <h1 class="dash-title"><span class="dash-title-dot"></span>设备资产台账</h1>
    <span class="chip grey">共 ${all.length} 项</span>
  </div>
  <div class="comp-wrap">
    <div class="asset-split">
      <aside class="asset-tree">
        <div class="asset-tree-head">
          <span>资产树</span>
          <input placeholder="筛选主项或回路…" value="${esc(ui.eqTreeQuery || '')}" data-action="eq-tree-search">
        </div>
        <div class="asset-tree-tabs">
          <a class="${ui.eqTreeTab !== 'loop' ? 'on' : ''}" data-action="eq-tree-tab" data-tab="asset">设备 / 主项</a>
          <a class="${ui.eqTreeTab === 'loop' ? 'on' : ''}" data-action="eq-tree-tab" data-tab="loop">腐蚀回路 (${allLoops.length})</a>
        </div>
        <div class="asset-tree-body">${treeHTML}</div>
      </aside>
      <div style="min-width:0">
        <div class="asset-toolbar">
          <div class="pilltabs">
            <a class="${ui.eqKind === '全部' ? 'on' : ''}" data-action="eq-kind" data-kind="全部">全部 (${all.length})</a>
            <a class="${ui.eqKind === '设备' ? 'on' : ''}" data-action="eq-kind" data-kind="设备">设备 (${eqCount})</a>
            <a class="${ui.eqKind === '管道' ? 'on' : ''}" data-action="eq-kind" data-kind="管道">管道 (${pipeCount})</a>
          </div>
          <div class="asset-search">
            <input id="eq-search-input" placeholder="搜索位号、名称、材质或介质…" value="${esc(ui.eqQuery || '')}">
            <span class="mag">⌕</span>
          </div>
          <select class="asset-select" id="eq-cond-select">
            <option value="全部" ${(ui.eqCondFilter || '全部') === '全部' ? 'selected' : ''}>全部核认状态</option>
            <option value="已确认" ${ui.eqCondFilter === '已确认' ? 'selected' : ''}>工况已确认</option>
            <option value="待核认" ${ui.eqCondFilter === '待核认' ? 'selected' : ''}>含待核认部件</option>
          </select>
          <select class="asset-select" id="eq-risk-select">
            <option value="全部" ${ui.eqRisk === '全部' ? 'selected' : ''}>全部风险等级</option>
            <option value="Ⅳ" ${ui.eqRisk === 'Ⅳ' ? 'selected' : ''}>台账风险 Ⅳ 级</option>
            <option value="Ⅲ" ${ui.eqRisk === 'Ⅲ' ? 'selected' : ''}>台账风险 Ⅲ 级</option>
            <option value="限压运行" ${ui.eqRisk === '限压运行' ? 'selected' : ''}>检验结论：限压运行</option>
          </select>
          <select class="asset-select" id="eq-sort-select">
            <option value="status" ${ui.eqSort !== 'tag' ? 'selected' : ''}>排序：状态优先</option>
            <option value="tag" ${ui.eqSort === 'tag' ? 'selected' : ''}>排序：按位号</option>
          </select>
          ${(ui.eqKind !== '全部' || (ui.eqCondFilter || '全部') !== '全部' || (ui.eqRisk || '全部') !== '全部' || (ui.eqNode || 'ALL') !== 'ALL' || Boolean((ui.eqQuery || '').trim()))
            ? '<button type="button" class="btn sm" data-action="eq-reset-filters">清空筛选</button>'
            : ''}
          <span class="right small">共 ${rowsData.length} / ${all.length} 项</span>
        </div>
        <div class="gridwrap" style="border-top:1px solid var(--line);border-radius:0 0 3px 3px">
          <div class="grid-scroll">
            <table class="grid" id="eq" style="min-width:1040px">
              <thead><tr>
                <th>位号 / 管道编号</th><th>设备 / 管道名称</th><th>材质</th>
                <th>操作温 / 压</th><th>所属主项 / 回路</th><th>工况核认</th><th>生效 / 待裁机理</th><th>检验状态 / 上次检验</th>
              </tr></thead>
              <tbody>${rows || '<tr><td colspan="8" class="empty">没有符合筛选条件的设备或管道</td></tr>'}</tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  </div>`;
}

function viewEquipmentDetail(id) {
  const e = DB.equipment.find(x => x.id === id) || DB.equipment[0];
  if (!e) return '<div class="pad"><div class="empty">未找到可展示的设备档案。</div></div>';
  return renderEquipmentDetail(e);
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const a = el.dataset.action;
    if (a === 'eq-tree-tab') { ui.eqTreeTab = el.dataset.tab; ui.eqNode = 'ALL'; render(); }
    else if (a === 'eq-node') { ui.eqNode = el.dataset.node; render(); }
    else if (a === 'eq-kind') { ui.eqKind = el.dataset.kind; render(); }
    else if (a === 'eq-reset-filters') {
      ui.eqKind = '全部';
      ui.eqCondFilter = '全部';
      ui.eqRisk = '全部';
      ui.eqNode = 'ALL';
      ui.eqQuery = '';
      render();
    }
    else if (a === 'eq-jump-trace') {
      const tag = el.dataset.tag;
      if (tag) ui.compSelected = tag;
      ui.compSubView = 'trace';
      if (String(location.hash || '').split('?')[0] === '#/components') render();
      else location.hash = '#/components';
    }
  });

  document.addEventListener('input', e => {
    if (e.target.id === 'eq-search-input') {
      const pos = e.target.selectionStart;
      ui.eqQuery = e.target.value;
      render();
      const inp = document.getElementById('eq-search-input');
      if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
    } else if (e.target.dataset && e.target.dataset.action === 'eq-tree-search') {
      const pos = e.target.selectionStart;
      ui.eqTreeQuery = e.target.value;
      render();
      const inp = document.querySelector('[data-action="eq-tree-search"]');
      if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
    }
  });

  document.addEventListener('change', e => {
    if (e.target.id === 'eq-cond-select') { ui.eqCondFilter = e.target.value; render(); }
    else if (e.target.id === 'eq-risk-select') { ui.eqRisk = e.target.value; render(); }
    else if (e.target.id === 'eq-sort-select') { ui.eqSort = e.target.value; render(); }
  });
}

registerRoutes({
  equipment: p => (p[1] ? viewEquipmentDetail(p[1]) : viewEquipmentList())
});

export { viewEquipmentList };
