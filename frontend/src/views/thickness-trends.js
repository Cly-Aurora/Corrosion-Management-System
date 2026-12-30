/* thickness-trends —— 设备详情“测厚点位及趋势”页签视图（只改 UI 选择状态，不写 DB、不 fetch） */
import DB from '../data/db.js';
import { ui } from '../core/store.js';
import { esc } from '../core/ui.js';
import {
  THICKNESS_TREND_SOURCES,
  thicknessTrendTargets,
  buildThicknessTrend,
  buildSourceLatestSummary,
  resolveMinTmin,
  renderThicknessTrendSvg
} from '../core/thickness-trends.js';

function resolveThicknessContext(ctx) {
  const source = ctx && typeof ctx === 'object' ? ctx : {};
  const e = source.e && typeof source.e === 'object' ? source.e : {};
  const equipmentId = String(e.id == null ? '' : e.id).trim();
  const targets = thicknessTrendTargets(e);
  const stored = ui.thicknessTrend && typeof ui.thicknessTrend === 'object' && !Array.isArray(ui.thicknessTrend)
    ? ui.thicknessTrend
    : {};
  const storedPart = typeof stored.partId === 'string' ? stored.partId : '';
  if (stored.equipmentId !== equipmentId) {
    ui.thicknessTrend = { equipmentId, partId: targets.parts.length ? targets.parts[0].id : '' };
  } else if (!targets.hasParts) {
    ui.thicknessTrend = { equipmentId, partId: '' };
  } else if (!targets.parts.some(part => part.id === storedPart)) {
    ui.thicknessTrend = { equipmentId, partId: targets.parts[0].id };
  } else {
    ui.thicknessTrend = { equipmentId, partId: storedPart };
  }
  const partId = ui.thicknessTrend.partId || '';
  const cmls = Array.isArray(DB.cmls) ? DB.cmls : [];
  const tasks = Array.isArray(source.tasks) ? source.tasks : [];
  const model = buildThicknessTrend({ equipment: e, partId, cmls, tasks });
  return { e, equipmentId, targets, partId, cmls, tasks, model };
}

function renderThicknessTrendsTab(ctx) {
  const source = ctx && typeof ctx === 'object' ? ctx : {};
  const resolved = source.resolved || resolveThicknessContext(source);
  const { e, equipmentId, targets, cmls, tasks, model } = resolved;
  const selectedSource = typeof source.selectedSource === 'string' ? source.selectedSource : 'ALL';
  const selectedDate = typeof source.selectedDate === 'string' ? source.selectedDate : 'ALL';
  const recordsHtml = typeof source.recordsHtml === 'string' ? source.recordsHtml : '';
  const interactiveCards = Boolean(source.interactiveCards);
  const noun = model.target.kind === 'asset' ? (e.isPipe ? '管道' : '设备') : '部件';
  const targetLabel = model.target.label || model.target.id || '—';
  const minTmin = resolveMinTmin(model, cmls);

  const targetCmlSet = new Set(model.cmlNames);
  let hasMock = false;
  tasks.forEach(task => {
    if (!task || typeof task !== 'object' || !Array.isArray(task.returns)) return;
    task.returns.forEach(record => {
      if (!record || typeof record !== 'object' || !record.mockBatch) return;
      if (targetCmlSet.has(String(record.cmlName == null ? '' : record.cmlName).trim())) hasMock = true;
    });
  });

  let selectorHTML;
  if (targets.hasParts) {
    selectorHTML = `<label class="eqd-thickness-part-label" for="eqd-thickness-part">选择部件</label>
      <select id="eqd-thickness-part" class="eqd-thickness-part-select" data-equipment-id="${esc(equipmentId)}">${targets.parts.map(part => `<option value="${esc(part.id)}"${part.id === model.target.id ? ' selected' : ''}>${esc(part.label)}</option>`).join('')}</select>`;
  } else if (targets.isPipe) {
    selectorHTML = '<span class="eqd-thickness-target-mode">管道没有物理部件，按整条管道展示</span>';
  } else {
    selectorHTML = '<span class="eqd-thickness-target-mode">该设备没有物理部件，按资产级测点展示</span>';
  }

  const legendHTML = `<div class="eqd-thickness-legend" aria-label="测厚来源图例">${THICKNESS_TREND_SOURCES.map(item => `<span class="eqd-thickness-legend-item" data-source="${esc(item.name)}"><i class="eqd-thickness-swatch" style="background:${item.color}"></i>${esc(item.name)}</span>`).join('')}</div>`;
  const mockPillHTML = hasMock ? '<span class="eqd-thickness-demo-pill" data-mock-note title="含演示数据（mockBatch 标记，不改变来源归属，也不补造缺失来源）">含演示数据</span>' : '';

  let summaryHTML = '';
  if (!model.emptyReason) {
    const summaries = buildSourceLatestSummary(model, cmls, tasks);
    summaryHTML = `<div class="eqd-thickness-summary-grid" aria-label="四来源最新测厚摘要">${summaries.map(s => {
      const valueText = s.latestValue != null ? `${s.latestValue.toFixed(2)} mm` : '暂无实测';
      const metaBits = [];
      if (s.latestDate) metaBits.push(s.latestDate);
      if (s.count) metaBits.push(`${s.count} 条`);
      const extraBits = [];
      if (s.margin != null) extraBits.push(`余量 ${s.margin >= 0 ? '+' : ''}${s.margin.toFixed(2)} mm`);
      if (s.latestRate != null) extraBits.push(`${s.latestRate.toFixed(3)} mm/年`);
      const isCardActive = selectedSource === s.name && selectedDate === 'ALL';
      if (interactiveCards && s.latestValue != null) {
        return `<button type="button" class="eqd-thickness-summary-card${isCardActive ? ' is-active' : ''}" data-action="workpack-card-source" data-source="${esc(s.name)}" data-summary-source="${esc(s.name)}" style="--src-color:${s.color}">
          <div class="eqd-thickness-sum-top"><span class="eqd-thickness-sum-name"><i class="eqd-thickness-swatch" style="background:${s.color}"></i>${esc(s.name)}</span><span class="eqd-thickness-sum-meta">${esc(metaBits.join(' · ') || '—')}</span></div>
          <div class="eqd-thickness-sum-val">${esc(valueText)}</div>
          <div class="eqd-thickness-sum-sub eqd-thickness-sum-foot"><span>${esc(extraBits.join(' · ') || '—')}</span><span class="eqd-thickness-sum-jump">${isCardActive ? '✓ 已筛选' : '筛选下方记录'}</span></div>
        </button>`;
      }
      return `<div class="eqd-thickness-summary-card${s.latestValue == null ? ' is-empty' : ''}" data-summary-source="${esc(s.name)}" style="--src-color:${s.color}">
        <div class="eqd-thickness-sum-top"><span class="eqd-thickness-sum-name"><i class="eqd-thickness-swatch" style="background:${s.color}"></i>${esc(s.name)}</span><span class="eqd-thickness-sum-meta">${esc(metaBits.join(' · ') || '—')}</span></div>
        <div class="eqd-thickness-sum-val">${esc(valueText)}</div>
        ${extraBits.length ? `<div class="eqd-thickness-sum-sub">${esc(extraBits.join(' · '))}</div>` : '<div class="eqd-thickness-sum-sub">—</div>'}
      </div>`;
    }).join('')}</div>`;
  }

  let chartHTML;
  if (model.emptyReason === 'no-cml') {
    chartHTML = `<div class="eqd-thickness-empty" data-empty-reason="no-cml">
      <strong>当前${noun}暂无测厚点（CML）</strong>
      <span>只展示归属于当前${noun}的 CML；不借用其他部件或设备的测点，也不创建演示测点。</span>
    </div>`;
  } else if (model.emptyReason === 'no-data') {
    chartHTML = `<div class="eqd-thickness-empty" data-empty-reason="no-data">
      <strong>当前${noun}暂无已标明来源的测厚数据</strong>
      <span>仅显示来源属于四个固定来源、测点归属当前${noun}、读数为有限正数且完成日期合法的回传；旧无来源记录不显示。</span>
    </div>`;
  } else {
    const rightMeta = minTmin != null
      ? `最小所需壁厚参考 ${minTmin.toFixed(2)} mm · 按实际日期间隔布局 · 单位 mm`
      : '按实际日期间隔布局 · 单位 mm';
    const selectedBar = selectedSource !== 'ALL' && selectedDate !== 'ALL'
      ? { source: selectedSource, date: selectedDate }
      : null;
    chartHTML = `<div class="eqd-thickness-chart-card">
      <div class="eqd-thickness-chart-meta">
        <span>${model.cmlNames.length} 个归属 CML · ${model.dates.length} 个日期 · ${model.bars.length} 根范围条</span>
        <span>${esc(rightMeta)}</span>
      </div>
      <div class="eqd-thickness-chart-scroll">${renderThicknessTrendSvg(model, { width: 1280, height: 360, selectedBar })}</div>
    </div>`;
  }

  return `<section class="eqd-content eqd-thickness-trends-root" data-thickness-target="${esc(model.target.id)}">
    <div class="eqd-content-head eqd-thickness-head">
      <div>
        <h2>测厚点位及趋势</h2>
        <p>四个测厚来源按来源独立记录与比较，不跨来源混算；范围条上下端分别为同一来源当日最厚 / 最薄值。</p>
      </div>
    </div>
    <div class="eqd-thickness-toolbar">
      <div class="eqd-thickness-toolbar-left">
        <span class="eqd-thickness-target-label">当前目标：<b class="eqd-thickness-target">${esc(targetLabel)}</b></span>
        ${selectorHTML}
      </div>
      <div class="eqd-thickness-toolbar-right">
        ${legendHTML}
        ${mockPillHTML}
      </div>
    </div>
    ${summaryHTML}
    ${chartHTML}
    ${recordsHtml}
    <details class="eqd-thickness-notes-details">
      <summary>口径说明：按来源独立记录、不跨来源混算，图中无连线（点击展开）</summary>
      <ul>
        <li>同一天同一来源的多个读数（可来自同一${noun}的多个 CML）聚合为一个最厚—最薄范围条，并保留读数条数。</li>
        <li>旧无来源记录不显示；未知来源、非正读数、非法日期以及不归属当前目标的 CML 均忽略。</li>
        <li>图中无连线、不堆叠；单值或同日相等读数只显示一个数值标签。</li>
        <li>CML 的 lastValue/lastDate 仅作台账基线参考，不代表四来源实测，也不参与本图与速率计算。</li>
      </ul>
    </details>
  </section>`;
}

export { resolveThicknessContext, renderThicknessTrendsTab };
