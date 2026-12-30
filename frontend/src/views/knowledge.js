/* knowledge —— GB/T 30579-2022 第 5 章腐蚀减薄机理知识库 */
import DB from '../data/db.js';
import { ui } from '../core/store.js';
import { esc, statusChip, crumbs, pageHead } from '../core/ui.js';
import { registerRoutes } from '../core/router.js';
import { render } from '../core/router.js';
import { filterMechanisms } from '../core/mechanisms.js';

function viewKnowledge() {
  const catalog = Array.isArray(DB.mechanisms) ? DB.mechanisms : [];
  const categories = (DB.mechanismMeta && DB.mechanismMeta.categories) || [];
  const activeCategory = ['全部', ...categories].includes(ui.kbCategory) ? ui.kbCategory : '全部';
  const results = filterMechanisms(catalog, activeCategory, ui.kbQuery || '');
  const selected = results.find(m => m.code === ui.kbCode) || results[0] || null;
  if (selected) ui.kbCode = selected.code;
  const standard = (DB.mechanismMeta && DB.mechanismMeta.standard) || 'GB/T 30579-2022';

  const catCounts = new Map(categories.map(c => [c, catalog.filter(m => m.category === c).length]));
  const categoryTabs = ['全部', ...categories].map(cat => {
    const count = cat === '全部' ? catalog.length : (catCounts.get(cat) || 0);
    return `<button type="button" class="kb-cat ${activeCategory === cat ? 'on' : ''}" data-action="kb-category" data-category="${esc(cat)}">${esc(cat)} <span>${count}</span></button>`;
  }).join('');

  const listHtml = results.map(m => `<button type="button" class="kb-item ${selected && selected.code === m.code ? 'on' : ''}" data-action="kb-select" data-code="${esc(m.code)}">
      <span class="kb-item-code">${esc(m.code)}</span>
      <span class="kb-item-main"><b>${esc(m.name)}</b><small>${esc(m.category)}</small></span>
      <span class="kb-item-arrow">›</span>
    </button>`).join('');

  let detailHtml = '';
  if (selected) {
    const code = selected.code;
    detailHtml = `<div class="kb-detail-head">
        <span class="kb-code">${esc(code)}</span>
        <div class="kb-title-wrap">
          <h2>${esc(selected.name)}</h2>
          <div class="kb-sub"><span class="chip blue">${esc(selected.category)}</span><span>${esc(standard)} · 第 5 章 腐蚀减薄</span></div>
        </div>
        <span class="kb-clause">条款 ${esc(code)} · 检验策略 ${esc(code)}.7</span>
      </div>
      <div class="kb-grid">
        <article class="kb-card">
          <h3>损伤形态 <small>${esc(code)}.2</small></h3>
          <p>${esc(selected.morphology)}</p>
        </article>
        <article class="kb-card">
          <h3>受影响的材料 <small>${esc(code)}.3</small></h3>
          <p>${esc(selected.materials)}</p>
        </article>
        <article class="kb-card kb-wide">
          <h3>主要影响因素 <small>${esc(code)}.4</small></h3>
          <ul class="kb-points">${(selected.factors || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul>
        </article>
        <article class="kb-card kb-wide kb-method-card">
          <h3>推荐检测 / 监测方法 <small>${esc(code)}.7</small></h3>
          <div class="kb-ndt"><span>建议任务无损检测方法</span>${statusChip(selected.recommendedNdt || '按标准条款制定检验方案')}</div>
          <ol class="kb-points">${(selected.inspectionMethods || []).map(x => `<li>${esc(x)}</li>`).join('')}</ol>
        </article>
      </div>`;
  } else {
    detailHtml = `<div class="empty kb-empty"><div>${catalog.length ? '没有符合条件的腐蚀减薄机理' : '正在载入 GB/T 30579-2022 标准字典…'}</div>${catalog.length ? '<div class="small">可清除关键字或切换到「全部」分类</div>' : ''}</div>`;
  }

  return `${pageHead('腐蚀减薄机理知识库', {
    close: false,
    badge: `<span class="chip blue">${esc(standard)} · 第 5 章</span><span class="chip grey">共 ${catalog.length} 类 · 命中 ${results.length} 类</span>`,
    extra: `<div class="asset-search kb-search"><input id="kb-search-input" placeholder="检索条款、名称、材料或方法…" value="${esc(ui.kbQuery || '')}"><span class="mag">⌕</span></div>`
  })}
  <div class="pad kb-page">
    <div class="kb-toolbar">
      <div class="kb-cats">${categoryTabs}</div>
      <span class="kb-scope-inline" title="不含第 6 章环境开裂、第 7 章材质劣化、第 8 章机械损伤及第 9 章其他损伤；仅提供无损检测 / 监测与检验策略参考，不包含修复动作。">ⓘ 仅含腐蚀减薄与 5.x.7 无损检测策略</span>
    </div>
    <div class="kb-layout">
      <aside class="kb-list" aria-label="腐蚀减薄机理列表">${listHtml || '<div class="empty">没有匹配的机理</div>'}</aside>
      <section class="kb-detail">${detailHtml}</section>
    </div>
  </div>`;
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  if (el.dataset.action === 'kb-category') {
    ui.kbCategory = el.dataset.category || '全部';
    render();
  } else if (el.dataset.action === 'kb-select') {
    ui.kbCode = el.dataset.code || ui.kbCode;
    render();
  }
});

document.addEventListener('input', e => {
  if (e.target.id !== 'kb-search-input') return;
  const pos = e.target.selectionStart;
  ui.kbQuery = e.target.value;
  render();
  const inp = document.getElementById('kb-search-input');
  if (inp) { inp.focus(); if (pos != null) inp.setSelectionRange(pos, pos); }
});

registerRoutes({ kb: () => viewKnowledge() });

export { viewKnowledge };
