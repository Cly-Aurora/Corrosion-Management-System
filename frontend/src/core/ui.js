/* 通用 UI 组件与格式化工具（纯模板字符串，无框架） */
import DB from '../data/db.js';
import { state } from './store.js';
import { recommendedNdtFor, defaultMechanismCode, resolveMechanism, sameMechanism } from './mechanisms.js';
import { buildImportFeedback } from './import-feedback.js';
import {
  conditionUnitsForAsset,
  resolveLegacyAssetId,
  surfaceUnitsForPart,
  multiMediumDecision,
  validRecognitionOf,
  MECHANISM_ADJUDICATION_OPTIONS
} from './condition-review.js';
import { isEffectiveMechanism } from './parts.js';
import { memberConditionUnitViews, primarySurfaceLabel } from './contact-surfaces.js';
import {
  taskTypeOf,
  isDataVerificationTask,
  taskOwnedCmls,
  taskTargetUnit,
  taskReturnTargetState,
  todayIso,
  formatNumberLoose,
  THICKNESS_SOURCE_OPTIONS
} from './task-state.js';
import { formatTemperatureDisplay } from './temperature-display.js';
import { sourcePreviousMeasurement, thicknessCmlOptionText } from './thickness-trends.js';

const $ = (s, r = document) => r.querySelector(s);

const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function statusChip(s) {
  const t = String(s);
  let c = 'grey';
  if (/已批准|已实施|在役|启用|已计算|已完成|绿色|已测量|最终批准|已同步|已连接|已签认|在期|已闭环|正常|符合要求/.test(t)) c = 'green';
  if (/草稿|进行中|待处理|实施中|琥珀|警告|黄色|待审批|待检验|待确认|偏离|未关联|待评估|限压运行/.test(t)) c = 'amber';
  if (/已取消|拒绝|红色|停用|失败|超限|超期|越界/.test(t)) c = 'red';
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

function crumbs(title, path, search = false) {
  const segs = path.map((p, i) => {
    const isObj = p && typeof p === 'object';
    const label = isObj ? p.label : p;
    const hash = isObj ? p.hash : '';
    const cls = hash ? 'seg seg-link' : 'seg';
    const attrs = hash ? ` data-action="go" data-hash="${esc(hash)}"` : '';
    return `${i ? '<span class="gt">/</span>' : ''}<span class="${cls}"${attrs}>${esc(label)}</span>`;
  }).join('');
  return `<div class="crumbbar">
    <div class="crumb-path">${segs}</div>
    ${search ? `<div class="search"><input placeholder="搜索"><span class="mag">⌕</span></div>` : ''}
  </div>`;
}

function pageHead(title, { back, badge = '', edit, print, close, extra = '' } = {}) {
  const backHtml = back && back.hash
    ? `<button type="button" class="head-back" data-action="go" data-hash="${esc(back.hash)}">← ${esc(back.label || '返回')}</button><span class="head-sep">/</span>`
    : '';
  const badgeHtml = badge ? `<div class="head-badges">${badge}</div>` : '';
  const showClose = close !== false && close && !back;
  return `<div class="pagehead">
    ${backHtml}
    <h1>${title}</h1>
    ${badgeHtml}
    <div class="right">
      ${extra}
      ${print ? `<button class="btn" data-action="print">🖶 打印</button>` : ''}
      ${showClose ? `<button class="iconbtn" title="关闭" data-action="go" data-hash="${typeof close === 'string' ? close : '#/equipment'}">✕</button>` : ''}
    </div>
  </div>`;
}

function tabsHTML(items, active, key) {
  return `<div class="tabs">${items.map(t => `<a href="javascript:void 0" class="${t === active ? 'active' : ''}" data-action="tab" data-tab="${esc(t)}" data-key="${key}">${esc(t)}</a>`).join('')}</div>`;
}

function section(title, body, { meta = '', tools = '', key = '', collapsed = false, collapsible = true } = {}) {
  const isCol = collapsible && (collapsed || (key && state.section[key]));
  const headTitle = collapsible
    ? `<span class="section-toggle" data-action="collapse"><span class="caret">▾</span><h2>${title}</h2></span>`
    : `<h2>${title}</h2>`;
  return `<section class="section ${isCol ? 'collapsed' : ''}" ${key ? `data-section="${key}"` : ''}>
    <div class="section-head">
      ${headTitle}
      ${meta ? `<span class="meta">${meta}</span>` : ''}
      <span class="tools">${tools}</span>
    </div>
    <div class="section-body">${body}</div>
  </section>`;
}

function grid({ id, columns, rows, search = true, page = 25, tools = true }) {
  const th = columns.map(c => `<th${c.num ? ' class="num"' : ''}${c.w ? ` style="width:${c.w}"` : ''}>${c.label}${c.filter ? '<span class="f">▾</span>' : ''}</th>`).join('');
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
  if (!search) return '';
  return `<div class="gridtools" data-gridtools="${id}">
    <span class="gsearch"><input placeholder="输入关键字" data-filter="${id}"><span class="mag">⌕</span></span>
  </div>`;
}

/* ---------------- GB/T 30579-2022 机理字典联动 ---------------- */

function mechanismCatalog() {
  return Array.isArray(DB.mechanisms) ? DB.mechanisms : [];
}

function loopMechanismCodes(loopId) {
  const catalog = mechanismCatalog();
  const loop = (DB.loopDataMap && DB.loopDataMap[loopId]) || {};
  const codes = [];
  (loop.mechanisms || []).forEach(name => {
    const mapped = (loop.mechanismCodes && loop.mechanismCodes[name]) || [];
    mapped.forEach(code => { if (catalog.some(m => m.code === code) && !codes.includes(code)) codes.push(code); });
    if (!mapped.length) {
      const item = resolveMechanism(name, catalog);
      if (item && !codes.includes(item.code)) codes.push(item.code);
    }
  });
  return codes;
}

function mechanismHintHTML(codes) {
  const catalog = mechanismCatalog();
  const selected = codes.map(code => catalog.find(m => m.code === code)).filter(Boolean);
  if (!selected.length) return '<span class="mech-hint-empty">选择机理后，将自动推荐对应的无损检测方法</span>';
  const method = recommendedNdtFor(codes, catalog);
  const names = selected.map(m => `${m.code} ${m.name}`).join('、');
  return `<div class="mech-hint-head"><span>国标 5.x.7 推荐无损检测方法</span><b>${esc(method || '按标准条款制定检验方案')}</b></div>
    <div class="mech-hint-sub">已选 ${selected.length} 类：${esc(names)}</div>`;
}

function taskMethodOptionsHTML(recommended) {
  const defaults = ['超声测厚', '超声测厚 / 涡流', '超声测厚 / 目视', '相控阵 / 超声测厚', '射线检测'];
  const options = [];
  if (recommended) options.push(recommended);
  defaults.forEach(x => { if (!options.includes(x)) options.push(x); });
  return options.map((x, i) => `<option value="${esc(x)}" ${i === 0 && recommended ? 'selected' : ''}>${esc(x)}${i === 0 && recommended ? '（国标推荐）' : ''}</option>`).join('');
}

function mechanismPickerHTML(containerId, selectedCodes, hintId) {
  const catalog = mechanismCatalog();
  if (!catalog.length) return '<div class="mech-empty">标准字典正在加载，请稍后重新打开弹窗。</div>';
  return catalog.map(m => {
    const on = selectedCodes.includes(m.code);
    return `<label class="mech-option ${on ? 'on' : ''}">
      <input type="checkbox" value="${esc(m.code)}" data-mech-input ${on ? 'checked' : ''}>
      <span class="mech-code">${esc(m.code)}</span>
      <span class="mech-name">${esc(m.name)}</span>
      <span class="mech-cat">${esc(m.category)}</span>
    </label>`;
  }).join('');
}

function syncMechanismInput(input) {
  if (!input) return;
  if (input.matches && input.matches('[data-mech-input]')) {
    const picker = input.closest('[data-mech-picker]');
    const option = input.closest('.mech-option');
    if (option) option.classList.toggle('on', input.checked);
    if (!picker) return;
    const codes = $$('[data-mech-input]:checked', picker).map(x => x.value);
    const hint = document.getElementById(picker.dataset.hintId || '');
    if (hint) hint.innerHTML = mechanismHintHTML(codes);
    return;
  }
  if (input.matches && input.matches('[data-mech-select]')) {
    const item = resolveMechanism(input.value, mechanismCatalog());
    const hint = document.getElementById('m-task-mech-hint');
    if (hint) hint.innerHTML = mechanismHintHTML(item ? [item.code] : []);
    const method = document.getElementById('m-task-method');
    if (method && item) method.innerHTML = taskMethodOptionsHTML(item.recommendedNdt);
  }
}

function allDbTasks() {
  const map = DB.loopDataMap && Object.keys(DB.loopDataMap).length
    ? DB.loopDataMap
    : (DB.loopLedger && DB.loopLedger.id ? { [DB.loopLedger.id]: DB.loopLedger } : {});
  return Object.values(map).flatMap(lp => (lp && Array.isArray(lp.tasks) ? lp.tasks : []));
}

function findDbTask(taskId) {
  if (!taskId) return null;
  return allDbTasks().find(task => task && task.id === taskId) || null;
}

function thicknessCmlOptionsHTML(ownedCmls, source = '', selectedName = '') {
  const owned = Array.isArray(ownedCmls) ? ownedCmls.filter(cml => cml && typeof cml === 'object') : [];
  if (!owned.length) return '';
  const tasks = allDbTasks();
  const sourceName = String(source == null ? '' : source).trim();
  const keep = String(selectedName == null ? '' : selectedName);
  const options = [];
  if (owned.length > 1) {
    options.push('<option value="">请选择归属 CML（存在多个归属测点，必须显式指定）</option>');
  }
  owned.forEach(cml => {
    const name = String(cml.name == null ? '' : cml.name);
    const selected = owned.length === 1 ? (!keep || name === keep) : name === keep;
    const previous = sourceName
      ? sourcePreviousMeasurement({ tasks, cmlName: name, source: sourceName })
      : null;
    const label = thicknessCmlOptionText(name, sourceName, previous);
    options.push(`<option value="${esc(name)}"${selected ? ' selected' : ''}>${esc(label)}</option>`);
  });
  return options.join('');
}

function addMemberTargetOptions(loopId, assetId) {
  const lp = (DB.loopDataMap && DB.loopDataMap[loopId]) || (DB.loopLedger && DB.loopLedger.id === loopId ? DB.loopLedger : null) || {};
  const assets = Array.isArray(DB.equipment) ? DB.equipment : [];
  const asset = assets.find(item => item && String(item.id) === String(assetId || '').trim());
  if (!asset) return [];
  const covered = new Set();
  (Array.isArray(lp.members) ? lp.members : []).forEach(member => {
    if (!member || typeof member !== 'object') return;
    const memberAssetId = String(member.assetId || '').trim();
    const ownerAsset = assets.find(item => item && String(item.id) === memberAssetId)
      || assets.find(item => item && item.id === resolveLegacyAssetId(member.tag, assets));
    if (!ownerAsset) return;
    memberConditionUnitViews(member, ownerAsset).forEach(view => covered.add(view.unitId));
  });
  const parts = Array.isArray(asset.parts) ? asset.parts.filter(part => part && typeof part === 'object') : [];
  const options = [];
  const append = (value, baseLabel, units, extra = {}) => {
    const allCovered = units.length > 0 && units.every(uid => covered.has(uid));
    const suffix = !units.length ? '（无可用核认单元）' : allCovered ? '（已挂载）' : '';
    options.push({
      value,
      baseLabel,
      label: `${baseLabel}${suffix}`,
      mounted: allCovered,
      disabled: !units.length || allCovered,
      units,
      ...extra
    });
  };
  const assetUnits = memberConditionUnitViews({ memberKind: 'asset', assetId: asset.id, scopeStatus: parts.length ? 'all_surfaces' : null }, asset).map(view => view.unitId);
  append(`asset:${asset.id}`, asset.isPipe ? '整条管道' : parts.length ? '整台设备（含全部部件/接触面）' : '整台设备（无部件·资产级）', assetUnits);
  if (!asset.isPipe) {
    parts.forEach(part => {
      const partName = String(part.partName || part.id);
      const views = surfaceUnitsForPart(asset, part);
      const secondaryViews = views.filter(view => view.isSecondarySurface);
      if (secondaryViews.length > 0) {
        const primaryLabel = primarySurfaceLabel(part);
        append(`primary:${part.id}`, `${partName} · ${primaryLabel}（${part.id}）`, [part.id], { isSurface: true, surfaceRole: 'primary', partId: part.id });
        secondaryViews.forEach(view => {
          append(`surface:${view.unitId}`, `${partName} · ${view.surfaceLabel || view.unitId}（${view.unitId}）`, [view.unitId], { isSurface: true, surfaceRole: 'secondary', partId: part.id });
        });
      } else {
        append(`part:${part.id}`, `部件 · ${partName}（${part.id}）`, [part.id], { isSurface: false, partId: part.id });
      }
    });
  }
  return options;
}

function addMemberAssetsByType(loopId, assetType = 'equipment') {
  const isPipeType = assetType === 'pipe';
  const assets = (Array.isArray(DB.equipment) ? DB.equipment : [])
    .filter(item => item && Boolean(item.isPipe) === isPipeType);
  return assets.map(asset => {
    const options = addMemberTargetOptions(loopId, asset.id);
    const hasUnits = options.some(opt => Array.isArray(opt.units) && opt.units.length > 0);
    const allCovered = hasUnits && options.every(opt => opt.disabled);
    const baseName = `${asset.id} · ${asset.short || asset.name || asset.description || ''}`.trim();
    const suffix = !hasUnits ? '（无可用核认单元）' : allCovered ? (isPipeType ? '（已挂载）' : '（已全部挂载）') : '';
    return {
      asset,
      hasUnits,
      allCovered,
      disabled: !hasUnits || allCovered,
      optionLabel: `${baseName}${suffix}`
    };
  });
}

function addMemberAssetOptionsHTML(loopId) {
  const eqItems = addMemberAssetsByType(loopId, 'equipment');
  const pipeItems = addMemberAssetsByType(loopId, 'pipe');
  const renderOpts = items => items.map(item =>
    `<option value="${esc(item.asset.id)}">${esc(item.optionLabel)}</option>`
  ).join('');
  const groups = [];
  if (eqItems.length) groups.push(`<optgroup label="设备（${eqItems.length}）">${renderOpts(eqItems)}</optgroup>`);
  if (pipeItems.length) groups.push(`<optgroup label="管道（${pipeItems.length}）">${renderOpts(pipeItems)}</optgroup>`);
  return `<option value="">请选择设备或管道</option>${groups.join('') || '<option value="" disabled>当前主档暂无设备或管道</option>'}`;
}

function addMemberTargetAreaHTML(loopId, assetId) {
  const aid = String(assetId || '').trim();
  if (!aid) {
    return `<div class="mem-summary-box muted">请先从上方「选择成员」下拉框选择设备或管道。</div>`;
  }
  const assets = Array.isArray(DB.equipment) ? DB.equipment : [];
  const asset = assets.find(item => item && String(item.id) === aid);
  if (!asset) {
    return `<div class="mem-summary-box muted">未找到所选对象，请重新选择。</div>`;
  }
  const options = addMemberTargetOptions(loopId, asset.id);
  const wholeOpt = options.find(opt => opt.value === `asset:${asset.id}`) || null;
  const parts = Array.isArray(asset.parts) ? asset.parts.filter(p => p && typeof p === 'object') : [];
  const displayName = `${asset.id}${asset.short ? ` · ${asset.short}` : ''}`;

  if (asset.isPipe) {
    if (!wholeOpt || !wholeOpt.units.length) {
      return `<div class="mem-summary-box is-warn">管道 <b>${esc(displayName)}</b> 无可用核认单元，无法挂载。</div>`;
    }
    if (wholeOpt.disabled) {
      return `<div class="mem-summary-box is-warn">整条管道（无下属部件）：<b>${esc(displayName)}</b> 已挂载到当前回路，无需重复挂载。</div>`;
    }
    return `<div class="mem-summary-box">整条管道（无下属部件）：将直接挂载 <b>${esc(displayName)}</b> 到回路 ${esc(loopId)}。</div>`;
  }

  if (!parts.length) {
    if (!wholeOpt || !wholeOpt.units.length) {
      return `<div class="mem-summary-box is-warn">设备 <b>${esc(displayName)}</b> 无可用核认单元，无法挂载。</div>`;
    }
    if (wholeOpt.disabled) {
      return `<div class="mem-summary-box is-warn">设备 <b>${esc(displayName)}</b>（无拆分部件·资产级）已挂载到当前回路。</div>`;
    }
    return `<div class="mem-summary-box">无拆分部件（资产级）：将直接挂载整台设备 <b>${esc(displayName)}</b> 到回路 ${esc(loopId)}。</div>`;
  }

  const itemOptions = options.filter(opt => opt.value.startsWith('part:') || opt.value.startsWith('primary:') || opt.value.startsWith('surface:'));
  const selectableCount = itemOptions.filter(opt => !opt.disabled).length;
  const rowsHtml = itemOptions.map(opt => {
    const isSurface = opt.value.startsWith('primary:') || opt.value.startsWith('surface:');
    const statusTag = opt.disabled
      ? (opt.mounted ? '<span class="chip grey">已挂载</span>' : '<span class="chip amber">无可用单元</span>')
      : '';
    return `<label class="mem-check-item${isSurface ? ' is-surface' : ''}${opt.disabled ? ' is-disabled' : ''}">
      <input type="checkbox" name="m-mem-part-item" value="${esc(opt.value)}"${opt.disabled ? ' disabled' : ''}>
      <span class="mem-check-main">${esc(opt.baseLabel || opt.label)}</span>
      <span class="mem-check-meta">${statusTag}</span>
    </label>`;
  }).join('');

  return `<div class="field" style="margin:0">
    <label>选择部件 / 接触面 <span class="req">*</span></label>
    <div class="mem-parts-box">
      <div class="mem-parts-head">
        <label class="mem-check-all">
          <input type="checkbox" id="m-mem-parts-select-all"${selectableCount ? '' : ' disabled'}>
          一键全选
        </label>
        <span id="m-mem-parts-count" class="small">已选 0 / ${selectableCount} 项</span>
      </div>
      <div class="mem-check-list">${rowsHtml || '<div class="empty">暂无可选部件</div>'}</div>
    </div>
  </div>`;
}

function loopConditionUnitOptions(loopId) {
  const lp = (DB.loopDataMap && DB.loopDataMap[loopId]) || (DB.loopLedger && DB.loopLedger.id === loopId ? DB.loopLedger : null) || {};
  const assets = Array.isArray(DB.equipment) ? DB.equipment : [];
  const seen = new Set();
  const options = [];
  const pushUnit = (unit, asset, nameOverride = '') => {
    if (!unit || !unit.unitId || seen.has(unit.unitId)) return;
    seen.add(unit.unitId);
    const confirmed = Boolean(unit.conditionReview && unit.conditionReview.status === '已确认');
    const validRecognition = confirmed ? validRecognitionOf(unit) : null;
    const effectiveMechanisms = validRecognition && Array.isArray(validRecognition.mechanisms)
      ? Array.from(new Set(validRecognition.mechanisms
        .filter(isEffectiveMechanism)
        .map(item => String(item.name || '').trim())
        .filter(Boolean)))
      : [];
    options.push({
      unitId: unit.unitId,
      name: nameOverride || unit.name,
      partName: unit.partName || '',
      surfaceLabel: unit.surfaceLabel || '',
      isSecondarySurface: Boolean(unit.isSecondarySurface),
      parent: asset.short || asset.id || '',
      assetId: asset.id || '',
      status: confirmed ? '已确认' : '待确定',
      confirmed,
      effectiveMechanisms,
      hasEffectiveMechanism: effectiveMechanisms.length > 0,
      selectable: confirmed && effectiveMechanisms.length > 0
    });
  };
  (Array.isArray(lp.members) ? lp.members : []).forEach(member => {
    if (!member) return;
    const rawAssetId = String(member.assetId || '').trim();
    let asset = assets.find(item => item && String(item.id) === rawAssetId) || null;
    if (!asset) asset = assets.find(item => item && item.id === resolveLegacyAssetId(member.tag, assets)) || null;
    if (!asset) return;
    memberConditionUnitViews(member, asset).forEach(unit => {
      let displayName = unit.name;
      const physical = unit.isSecondarySurface ? null : unit.unit;
      if (physical && multiMediumDecision(physical) === true) {
        displayName = `${String(physical.partName || unit.unitId)} · ${unit.name}`;
      }
      pushUnit(unit, asset, displayName);
    });
  });
  return options;
}

function commonTaskMechanisms(unitOptions, selectedUnitIds = []) {
  const selected = new Set((Array.isArray(selectedUnitIds) ? selectedUnitIds : []).map(String));
  const targets = (Array.isArray(unitOptions) ? unitOptions : []).filter(unit => unit && selected.has(String(unit.unitId)));
  if (!targets.length || targets.some(unit => !unit.confirmed || !unit.hasEffectiveMechanism)) return [];
  let common = (targets[0].effectiveMechanisms || []).slice();
  for (const target of targets.slice(1)) {
    common = common.filter(name => (target.effectiveMechanisms || []).some(other => sameMechanism(name, other, mechanismCatalog(), DB.mechanismMeta?.aliases || {})));
  }
  const catalog = mechanismCatalog();
  const aliases = DB.mechanismMeta?.aliases || {};
  const out = [];
  for (const raw of common) {
    const item = catalog.find(m => sameMechanism(raw, m.name, catalog, aliases)) || resolveMechanism(raw, catalog);
    const name = item ? item.name : raw;
    if (out.some(existing => sameMechanism(existing.name, name, catalog, aliases))) continue;
    out.push({
      name,
      code: item ? item.code : '',
      recommendedNdt: item && item.recommendedNdt ? item.recommendedNdt : ''
    });
  }
  return out;
}

function syncAddTaskMechanisms() {
  if (typeof document === 'undefined') return [];
  const lid = (state.modalPayload && state.modalPayload.loopId) || 'C005';
  const selectedIds = $$('#m-task-units input[name="task-unit"]:checked').map(input => input.value).filter(Boolean);
  const common = commonTaskMechanisms(loopConditionUnitOptions(lid), selectedIds);
  const dm = document.getElementById('m-task-dm');
  const method = document.getElementById('m-task-method');
  const hint = document.getElementById('m-task-mech-hint');
  const submit = document.getElementById('m-task-submit');
  if (dm) {
    const previous = dm.value || '';
    dm.innerHTML = common.length
      ? common.map(item => `<option value="${esc(item.name)}">${esc(item.code ? `${item.code} ${item.name}` : item.name)}</option>`).join('')
      : `<option value="">${selectedIds.length ? '所选目标核认单元无共同人工生效机理' : '请先选择目标核认单元（仅人工生效机理可选）'}</option>`;
    dm.disabled = !common.length;
    dm.value = common.some(item => sameMechanism(previous, item.name, mechanismCatalog(), DB.mechanismMeta?.aliases || {}))
      ? previous : (common[0]?.name || '');
  }
  const chosen = common.find(item => dm && item.name === dm.value) || common[0] || null;
  if (method) {
    method.innerHTML = taskMethodOptionsHTML(chosen ? chosen.recommendedNdt : '');
  }
  if (hint) hint.innerHTML = mechanismHintHTML(chosen && chosen.code ? [chosen.code] : []);
  if (submit) {
    submit.disabled = !common.length;
    submit.setAttribute('aria-disabled', common.length ? 'false' : 'true');
    submit.title = common.length ? '' : '请先选择具有共同人工生效机理的目标单元';
  }
  return common;
}

function manualScopeOptionsHTML(part) {
  const sides = (Array.isArray(part && part.scopeSides) ? part.scopeSides : []).filter(s => s === 'tube' || s === 'shell');
  const label = side => side === 'tube' ? '管程' : '壳程';
  if (!sides.length) return '<option value="">无可用侧别（未定范围）</option>';
  const options = sides.map(side => `<option value="${esc(side)}">${esc(label(side))}</option>`).join('');
  return sides.length > 1 ? `<option value="">请选择侧别（必选）</option>${options}` : options;
}

function manualMemberPartInputsHTML(asset) {
  const parts = (asset && Array.isArray(asset.parts) ? asset.parts : [])
    .filter(part => part && part.id && typeof part === 'object');
  if (!parts.length) return '';
  const first = parts[0];
  const options = parts.map((part, index) => {
    const sides = (Array.isArray(part.scopeSides) ? part.scopeSides : []).filter(s => s === 'tube' || s === 'shell');
    const scopeText = sides.length ? sides.map(s => s === 'tube' ? '管程' : '壳程').join('/') : '侧别待定';
    return `<option value="${esc(part.id)}"${index === 0 ? ' selected' : ''}>${esc(part.partName || part.id)} · ${esc(part.id)}（${esc(scopeText)}）</option>`;
  }).join('');
  return `<div class="field-2" data-manual-part-fields>
    <div class="field"><label>物理部件（已有带部件设备必选） <span class="req">*</span></label>
      <select id="m-mem-part" class="req">${options}</select></div>
    <div class="field"><label>接触侧别（多侧部件必选）</label>
      <select id="m-mem-scope">${manualScopeOptionsHTML(first)}</select></div>
  </div>
  <div class="small" data-manual-part-hint>只挂载所选物理部件的一份核认/识别单元；同一部件可因不同接触侧在多个回路分别出现。</div>`;
}

function modalHTML(name) {
  const wrap = (title, body, okLabel = '保存', opts = {}) => `<div class="modal-mask" data-action="close-modal">
    <div class="modal" data-stop="1">
      <div class="modal-head"><h3>${title}</h3><span class="x" data-action="close-modal">✕</span></div>
      <div class="modal-body">${body}</div>
      <div class="modal-foot"><button class="btn" data-action="close-modal">取消</button><button class="btn primary" data-action="modal-save" data-modal="${name}"${opts.id ? ` id="${esc(opts.id)}"` : ''}${opts.disabled ? ` disabled aria-disabled="true" title="${esc(opts.disabledTitle || '当前操作不可用')}"` : ''}>${okLabel}</button></div>
    </div></div>`;

  if (name === 'newLoop') {
    return wrap('新建腐蚀回路', `
    <div class="field-2">
      <div class="field"><label>腐蚀回路编号 <span class="req">*</span></label>
        <input id="m-loop-id" class="req" type="text" placeholder="如 C006"></div>
      <div class="field"><label>台账/PFD 编号</label>
        <input id="m-loop-seq" type="text" placeholder="如 WHNB-R03-0055-2026"></div>
    </div>
    <div class="field"><label>腐蚀回路名称 <span class="req">*</span></label>
      <input id="m-loop-name" class="req" type="text" placeholder="如 变换气冷却器E0902至分离器V0902"></div>
    <div class="field-2">
      <div class="field"><label>所属装置</label>
        <input id="m-loop-plant" type="text" value="宁波造气装置"></div>
      <div class="field"><label>所属工序</label>
        <input id="m-loop-process" type="text" value="宁波造气装置气化工序"></div>
    </div>
    <div class="field"><label>回路描述</label>
      <textarea id="m-loop-desc" placeholder="可选：简述回路起止设备与介质流向…"></textarea></div>`, '创建回路');
  }

  if (name === 'importExcel') return wrap('导入设备与管道 Excel 台账', `
    <div class="msg info" style="margin:0 0 10px"><span class="ic">ⓘ</span><span>支持标准《设备数据》《管道数据》Excel（.xlsx）。导入将解析设备/管线、生成部件清单与初始 CML 测点并预填工况（缺失项为待确定）；不会自动运行机理识别或生成任务，请在设备详情→风险评估逐部件核认工况后，再运行损伤机理识别。</span></div>
    <div class="field"><label>选择 Excel 文件（.xlsx）<span class="req">*</span></label>
      <input id="m-import-file" type="file" accept=".xlsx,.xlsm"></div>
    <div class="field"><label>目标腐蚀回路编号（留空则自动解析目标回路或新建 C006）</label>
      <input id="m-import-loop" type="text" placeholder="如 C005 或 C006"></div>`, '开始导入');

  if (name === 'importResult') {
    const fb = buildImportFeedback(state.importResult || {});
    return `<div class="modal-mask" data-action="close-modal">
      <div class="modal import-report-modal" data-stop="1">
        <div class="modal-head"><h3>Excel 导入结果${fb.loopId ? `：${esc(fb.loopId)}` : ''}</h3><span class="x" data-action="close-modal">✕</span></div>
        <div class="modal-body">
          <div class="import-report-lead"><span class="import-ok">✓</span><div><b>导入完成${fb.loopName ? ` · ${esc(fb.loopName)}` : ''}</b><div class="small">数据已写入 ims_corrosion；以下为后端返回的剔除项、警告与写入统计。</div></div></div>
          <div class="import-stats">${fb.stats.map(s => `<div class="import-stat"><b>${s.value}</b><span>${esc(s.label)}</span></div>`).join('')}</div>
          <section class="import-report-section"><h4>已剔除的开裂类机理 <span class="chip ${fb.hasExcluded ? 'amber' : 'grey'}">${fb.excluded.length} 项</span></h4>
            ${fb.hasExcluded ? `<div class="import-chip-list">${fb.excluded.map(x => `<span class="import-excluded-chip">${esc(x)}</span>`).join('')}</div>` : '<div class="import-report-empty">本次导入未发现需剔除的开裂类机理。</div>'}
          </section>
          <section class="import-report-section"><h4>导入提示 / 警告 <span class="chip ${fb.hasWarnings ? 'amber' : 'grey'}">${fb.warnings.length} 项</span></h4>
            ${fb.hasWarnings ? `<ul class="import-warning-list">${fb.warnings.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '<div class="import-report-empty">本次导入无成员规格缺失等警告。</div>'}
          </section>
        </div>
        <div class="modal-foot"><button class="btn primary" data-action="close-modal">知道了</button></div>
      </div>
    </div>`;
  }

  if (name === 'recognizeResult') {
    const rec = state.recognizeResult || {};
    const cands = Array.isArray(rec.candidates) ? rec.candidates : [];
    const badgeCls = v => (v === '推荐采纳' ? 'green' : v === '初步命中，缺项待确认' ? 'amber' : 'grey');
    const rows = cands.map(c => {
      const members = (c.matchedMembers || []).map(m => `${m.tag}${m.sides && m.sides.length && m.sides[0] !== '本体' ? `(${m.sides.join('/')})` : ''}`).slice(0, 4).join('、');
      const more = (c.matchedMembers || []).length > 4 ? ` 等 ${(c.matchedMembers || []).length} 台` : '';
      const missingHtml = (c.missingChecks || []).length
        ? `<div class="small" style="color:#b45309;margin-top:2px">待确认缺项：${esc(c.missingChecks.slice(0, 2).join('；'))}</div>`
        : '';
      const triggerHtml = (c.matchedTriggers || []).length
        ? `<div class="small" style="color:#4a5568">命中依据：${esc(c.matchedTriggers.slice(0, 2).join('；'))}</div>`
        : '';
      const checkedAttr = (!c.alreadyInLoop && c.verdict === '推荐采纳') ? 'checked' : '';
      const disabledAttr = c.alreadyInLoop ? 'disabled' : '';
      return `<tr>
        <td style="text-align:center"><input type="checkbox" data-rec-code="${esc(c.code)}" ${checkedAttr} ${disabledAttr}></td>
        <td><span class="chip blue">${esc(c.code)}</span> <b>${esc(c.name)}</b></td>
        <td><span class="chip ${badgeCls(c.verdict)}">${esc(c.verdict)}</span>${c.alreadyInLoop ? ' <span class="chip grey">已在台账</span>' : ''}</td>
        <td class="small">${esc(members + more || '—')}</td>
        <td>${triggerHtml}${missingHtml || '<span class="small" style="color:#64748b">—</span>'}</td>
      </tr>`;
    }).join('');
    return `<div class="modal-mask" data-action="close-modal">
      <div class="modal import-report-modal" style="max-width:920px;width:92vw" data-stop="1">
        <div class="modal-head"><h3>损伤机理智能识别复核：${esc(rec.loopId || '')}</h3><span class="x" data-action="close-modal">✕</span></div>
        <div class="modal-body">
          <div class="msg info" style="margin-bottom:10px"><span class="ic">ⓘ</span><span>${esc(rec.scope || '')} · 已评估 ${rec.memberCount || 0} 项设备/管线。${esc(rec.note || '')}</span></div>
          ${cands.length ? `<div class="gridwrap"><table class="grid">
            <thead><tr><th style="width:44px">采纳</th><th style="width:190px">机理（GB/T 30579）</th><th style="width:155px">识别结论</th><th style="width:200px">命中设备 / 侧别</th><th>依据与缺项说明</th></tr></thead>
            <tbody>${rows}</tbody>
          </table></div>` : '<div class="empty" style="padding:24px;text-align:center">当前回路设备工况未命中第 5 章 29 种腐蚀减薄候选机理。</div>'}
        </div>
        <div class="modal-foot">
          <button class="btn" data-action="close-modal">取消</button>
          <button class="btn primary" data-action="modal-save">采纳选中机理并回写台账</button>
        </div>
      </div>
    </div>`;
  }

  if (name === 'addMember') {
    const lid = (state.modalPayload && state.modalPayload.loopId) || 'C005';
    return wrap(`新增回路成员（${esc(lid)}）`, `
    <div class="msg info" style="margin:0 0 12px"><span class="ic">ⓘ</span><span>从「选择成员」下拉框选择设备或管道：管道可直接挂载；设备会展示全部部件与接触面（含已挂载项），支持多选复选框与一键全选。不会新建或改写主档。</span></div>
    <div class="field">
      <label for="m-mem-asset">选择成员 <span class="req">*</span></label>
      <select id="m-mem-asset">${addMemberAssetOptionsHTML(lid)}</select>
    </div>
    <div id="m-mem-target-area">${addMemberTargetAreaHTML(lid, '')}</div>`, '挂载到回路');
  }

  if (name === 'addIow') {
    const lid = (state.modalPayload && state.modalPayload.loopId) || 'C005';
    return wrap(`新增操作窗口 IOW（${esc(lid)}）`, `
    <div class="field-2">
      <div class="field"><label>IOW 变量 <span class="req">*</span></label><input id="m-iow-var" class="req" type="text" placeholder="如 出口温度"></div>
      <div class="field"><label>PI 位号 <span class="req">*</span></label><input id="m-iow-tag" class="req" type="text" placeholder="如 TI-0901"></div>
    </div>
    <div class="field-2">
      <div class="field"><label>当前实时值</label><input id="m-iow-val" type="text" placeholder="如 245"></div>
      <div class="field"><label>计量单位</label><input id="m-iow-unit" type="text" placeholder="如 ℃ / mg/L / pH"></div>
    </div>
    <div class="field-2">
      <div class="field"><label>目标下限 / 上限</label><div style="display:flex;gap:6px"><input id="m-iow-tmin" type="text" placeholder="下限"><input id="m-iow-tmax" type="text" placeholder="上限"></div></div>
      <div class="field"><label>完整性下限 / 上限</label><div style="display:flex;gap:6px"><input id="m-iow-imin" type="text" placeholder="下限"><input id="m-iow-imax" type="text" placeholder="上限"></div></div>
    </div>
    <div class="field"><label>关联损伤机理（逗号分隔，留空则影响整条回路）</label><input id="m-iow-dms" type="text" value="Cl-点蚀"></div>`, '添加 IOW');
  }

  if (name === 'evalIow') {
    const p = state.modalPayload || {};
    return wrap(`录入 / 更新 PI 实时值（${esc(p.variable || '')}）`, `
    <div class="msg info" style="margin:0 0 10px"><span class="ic">ⓘ</span><span>若更新后的值触发<b>偏离</b>或<b>越界</b>，系统将自动提前关联机理的检验到期日；若该机理暂无待办任务，将自动生成一条<b>待确认</b>建议任务。</span></div>
    <div class="field-2">
      <div class="field"><label>PI 位号</label><input type="text" value="${esc(p.tag || '')}" readonly></div>
      <div class="field"><label>当前值 (${esc(p.unit || '')}) <span class="req">*</span></label><input id="m-eval-val" class="req" type="text" value="${esc(p.value || '')}"></div>
    </div>`, '更新并评估');
  }

  if (name === 'addTask') {
    const p = state.modalPayload || {};
    const lid = p.loopId || 'C005';
    const lp = (DB.loopDataMap && DB.loopDataMap[lid]) || DB.loopLedger || {};
    const catalog = mechanismCatalog();
    const unitOptions = loopConditionUnitOptions(lid);
    const unitListHtml = unitOptions.length
      ? unitOptions.map(unit => `<label class="eqd-cond-choice${unit.selectable ? '' : ' is-disabled'}">
          <input type="checkbox" name="task-unit" value="${esc(unit.unitId)}"${unit.selectable ? '' : ' disabled'}>
          <span class="eqd-cond-choice-main">${esc(unit.name)} <span class="eqd-cond-choice-sub">· 所属设备 ${esc(unit.parent)}</span></span>
          <span class="chip ${unit.confirmed ? 'green' : 'amber'}">${esc(unit.status)}</span>${unit.confirmed && !unit.hasEffectiveMechanism ? ' <span class="chip amber">尚无生效机理 · 待人工核认</span>' : ''}
        </label>`).join('')
      : '<div class="small eqd-cond-choice-empty">当前回路没有可选的核认单元（需先有部件/资产成员）</div>';
    return wrap(`新建检验任务（${esc(lid)}）`, `
    <div class="field-2">
      <div class="field"><label>所属损伤机理 <span class="req">*</span></label>
        <select id="m-task-dm" class="req" data-mech-select disabled><option value="">请先选择目标核认单元（仅人工生效机理可选）</option></select></div>
      <div class="field"><label>无损检测方法 <span class="req">*</span></label>
        <select id="m-task-method">${taskMethodOptionsHTML('')}</select></div>
    </div>
    <div class="mech-hint" id="m-task-mech-hint">${mechanismHintHTML([])}</div>
    <div class="field"><label>核认单元（多选，≥1；全部目标须已确认工况） <span class="req">*</span></label>
      <div class="eqd-cond-choice-list" id="m-task-units" data-task-units>${unitListHtml}</div>
      <div class="small" style="margin-top:4px">任务绑定所选核认单元（conditionUnitIds）；仅“已确认且有生效机理”的单元可选，待确定或尚无人工生效机理的单元不可选。所属损伤机理仅列出全部已选目标的共同人工生效机理。人工新建为测厚任务。</div>
    </div>
    <div class="field"><label>检验任务说明 <span class="req">*</span></label>
      <input id="m-task-desc" class="req" type="text" placeholder="如 T0701A 顶部定点超声测厚复查"></div>
    <div class="field-2">
      <div class="field"><label>到期日期</label><input id="m-task-due" type="date" value="2026-12-31"></div>
      <div class="field"><label>初始状态</label>
        <select id="m-task-status"><option value="待确认">待确认（建议任务）</option><option value="在期">待执行（在期）</option></select></div>
    </div>`, '创建任务', { id: 'm-task-submit', disabled: true, disabledTitle: '请先选择具有共同人工生效机理的目标单元' });
  }

  if (name === 'adjudicateMech') {
    const p = state.modalPayload || {};
    const cur = p.status || '疑似';
    const curSrc = p.source || '推荐';
    const opts = MECHANISM_ADJUDICATION_OPTIONS;
    return wrap(`人工核认损伤机理（${esc(p.componentId || p.assetId || '')}）`, `
    <div class="msg info" style="margin:0 0 10px"><span class="ic">ⓘ</span><span>只有经<b>人工核认</b>且状态为<b>确定</b>或<b>疑似</b>的机理，才算作该部件的<b>生效机理</b>；确定与排除必须由人工给出核认理由。</span></div>
    <div class="field-2">
      <div class="field"><label>损伤机理（GB/T 30579-2022）</label>
        <input type="text" value="${esc(`${p.code || ''} ${p.name || ''}`.trim())}" readonly></div>
      <div class="field"><label>当前状态</label>
        <input type="text" value="${esc(`${cur}（${curSrc}）`)}" readonly></div>
    </div>
    <div class="field"><label>核认状态 <span class="req">*</span></label>
      <select id="m-adj-status" class="req">${opts.map(o => `<option value="${esc(o.value)}" ${cur === o.value ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select></div>
      <div class="field"><label>核认理由 <span class="req">*</span></label>
      <textarea id="m-adj-reason" class="req" placeholder="必填：请结合设备材质、实际介质组分、历史检验或现场工况说明核认依据…">${esc(p.reason || '')}</textarea></div>`, '提交人工核认');
  }

  if (name === 'closeTaskModal') {
    const p = state.modalPayload || {};
    const task = findDbTask(p.taskId);
    const type = p.taskType || (task ? taskTypeOf(task) : '测厚任务');
    const today = todayIso();
    const equipmentList = Array.isArray(DB.equipment) ? DB.equipment : [];
    const targetState = taskReturnTargetState(task, equipmentList);
    const targetLabel = targetState.label;
    const targetInvalid = !task || targetState.invalid;
    const targetBlock = `<div class="msg ${targetInvalid ? 'warn' : 'info'}" data-return-target data-return-target-invalid="${targetInvalid ? '1' : '0'}" style="margin:0 0 10px">
      <span class="ic">${targetInvalid ? '⚠' : '◎'}</span><span>目标接触面：<b data-return-target-name>${esc(targetLabel)}</b>${targetInvalid ? '<div data-return-target-warning style="margin-top:4px">目标接触面已停用或无法解析，历史数据只读；本次不能回传。请核对任务目标，不会把该任务改投到其他接触面。</div>' : ''}</span>
    </div>`;
    if (type === '数据核实任务') {
      const unit = task ? taskTargetUnit(task, Array.isArray(DB.equipment) ? DB.equipment : []) : null;
      const currentTemp = unit && unit.conditionReview && unit.conditionReview.values
        ? unit.conditionReview.values.operatingTemperatureC : null;
      const tempValue = currentTemp == null || currentTemp === '' ? '' : formatNumberLoose(currentTemp);
      const currentTempDisplay = currentTemp == null || currentTemp === '' ? '未确认' : formatTemperatureDisplay(currentTemp);
      return wrap(`回传核实结果（${esc(p.taskId || '')}）`, `
      ${targetBlock}
      <div class="msg info" style="margin:0 0 10px"><span class="ic">ⓘ</span><span>核实目标：<b>核实实际操作温度</b>。回传成功后系统会自动按更新后的工况重新运行识别；原人工核认保留，新增候选仅作推荐；数据核实任务闭环，不生成 eCH、不写 CML。</span></div>
      <div class="field-2">
        <div class="field"><label>当前操作温度（已确认）</label><input id="m-verify-current" type="text" value="${currentTemp == null || currentTemp === '' ? '未确认' : `${esc(currentTempDisplay)} ℃`}" readonly></div>
        <div class="field"><label>核实后操作温度 (℃) <span class="req">*</span></label><input id="m-verify-temp" class="req" type="text" value="${esc(tempValue)}" placeholder="必填：有限数值或进/出两端值，如 420/355.28"></div>
      </div>
      <div class="field"><label>核实说明 <span class="req">*</span></label>
        <textarea id="m-verify-note" class="req" maxlength="500" placeholder="必填（1–500 字符）：说明核实依据、数据来源与实际操作温度"></textarea>
        <div class="small" style="margin-top:3px">核实说明 trim 后须为 1–500 个字符。</div></div>
      <div class="field"><label>完成日期 <span class="req">*</span></label><input id="m-close-date" class="req" type="date" value="${today}"></div>`, '提交回传', { disabled: targetInvalid, disabledTitle: '目标接触面已停用或无法解析，不能回传' });
    }
    const owned = task && !targetInvalid
      ? taskOwnedCmls(task, equipmentList, Array.isArray(DB.cmls) ? DB.cmls : [])
      : [];
    const defaultSelected = owned.length === 1 ? String(owned[0].name == null ? '' : owned[0].name) : '';
    const cmlOptions = owned.length
      ? thicknessCmlOptionsHTML(owned, '', defaultSelected)
      : (targetInvalid ? '<option value="">目标接触面不可用，不能选择或新建 CML</option>' : '<option value="">无可归属 CML（唯一任务单元将按规则自动新建）</option>');
    return wrap(`回传测厚结果（${esc(p.taskId || '')}）`, `
    ${targetBlock}
    <div class="msg info" style="margin:0 0 10px"><span class="ic">ⓘ</span><span>每次回传按所选来源追加回传并生成<b>新的 eCH</b>；本次上一值与速率只与同测点同来源上次比较；CML 台账基线不因此改写。任务保持当前状态与到期日，不自动关闭。</span></div>
    <div class="field"><label>测厚来源 <span class="req">*</span></label>
      <select id="m-close-thickness-source" class="req"><option value="">请选择测厚来源</option>${THICKNESS_SOURCE_OPTIONS.map(source => `<option value="${esc(source)}">${esc(source)}</option>`).join('')}</select>
      <div class="small" style="margin-top:3px">必选四项之一；每次测厚回传独立保存来源到回传记录与本次 eCH。关联监测点下拉在选择来源后显示该来源上次值。</div></div>
    <div class="field-2">
      <div class="field"><label>完成日期 <span class="req">*</span></label><input id="m-close-date" class="req" type="date" value="${today}"></div>
      <div class="field"><label>实测最小壁厚 (mm) <span class="req">*</span></label><input id="m-close-tk" class="req" type="number" step="0.001" min="0" placeholder="如 27.15 · 必须为有限正数"></div>
    </div>
    <div class="field"><label>关联监测点（仅列出归属于任务核认单元的 CML）</label>
      <select id="m-close-cml">${cmlOptions}</select>
      <div class="small" style="margin-top:3px">${owned.length === 1 ? '仅一个归属测点，已自动选中。' : owned.length > 1 ? '存在多个归属测点，必须显式选择；选择错误会被后端拒绝。' : '当前没有归属测点；仅当任务解析为唯一核认单元时后端才允许新建 CML。'}</div></div>
    <div class="field"><label>检验结论与备注</label>
      <textarea id="m-close-conclusion" placeholder="如 超声测厚未见异常减薄，处于腐蚀裕量范围内。"></textarea></div>`, '提交回传', { disabled: targetInvalid, disabledTitle: '目标接触面已停用或无法解析，不能回传' });
  }

  if (name === 'dueDateModal') {
    const p = state.modalPayload || {};
    const task = findDbTask(p.taskId);
    const current = task && task.dueDate ? String(task.dueDate) : '';
    const isThickness = task ? taskTypeOf(task) === '测厚任务' : true;
    const currentMethod = task && task.method ? String(task.method) : '超声测厚';
    const recommended = task && task.dm ? recommendedNdtFor([task.dm], DB.mechanisms) : '';
    const methodOptions = Array.from(new Set([currentMethod, recommended, '超声测厚', '超声测厚 / 涡流', '超声测厚 / 目视', '相控阵 / 超声测厚', '射线检测'].filter(Boolean)));
    const historyList = task && Array.isArray(task.dueDateHistory) ? task.dueDateHistory : [];
    const latestHistory = historyList.length ? historyList[historyList.length - 1] : null;
    const historyHtml = latestHistory && typeof latestHistory === 'object'
      ? `<div class="small" data-due-history style="margin-top:6px">最近改期记录：${esc(latestHistory.from || '—')} → ${esc(latestHistory.to || '—')} · ${esc(latestHistory.source || '—')}${latestHistory.changedBy ? ` · ${esc(latestHistory.changedBy)}` : ''}${latestHistory.reason ? ` · ${esc(latestHistory.reason)}` : ''}</div>`
      : '';
    const title = isThickness ? `调整测厚计划（${esc(p.taskId || '')}）` : `修改任务到期日（${esc(p.taskId || '')}）`;
    const info = isThickness
      ? '仅「待确认」测厚任务可调整到期日与测厚方式；确认后计划锁定，IOW 自动提前是日期唯一例外。仅日期变化才追加改期历史，改方式不写入日期历史。'
      : '仅「待确认」数据核实任务可修改到期日；数据核实任务只能修改到期日，不能修改测厚方式；确认后计划锁定，IOW 自动提前是日期唯一例外。';
    return wrap(title, `
    <div class="msg info" style="margin:0 0 10px"><span class="ic">ⓘ</span><span>${info}</span></div>
    <div class="field"><label>当前到期日</label><input id="m-due-current" type="text" value="${esc(current || '—')}" readonly></div>
    <div class="field"><label>新到期日 <span class="req">*</span></label><input id="m-due-date" class="req" type="date" value="${esc(current)}"></div>
    ${isThickness ? `<div class="field"><label>测厚方式 <span class="req">*</span></label><select id="m-due-method">${methodOptions.map(method => `<option value="${esc(method)}"${method === currentMethod ? ' selected' : ''}>${esc(method)}</option>`).join('')}</select></div>` : '<div class="small">数据核实任务仅调整日期，不显示/不修改测厚方式。</div>'}
    <div class="small">请选择真实存在的日历日期（YYYY-MM-DD）；允许过去或未来，与原日期相同将不记入历史。</div>${historyHtml}`, '保存调整');
  }

  if (name === 'newEch') return wrap('新建条件历史', `
    <div class="field-2">
      <div class="field"><label>条件日期 <span class="req">*</span></label><input class="req" type="text" value="2026-12-10"></div>
      <div class="field"><label>当前事件 <span class="req">*</span></label><input class="req" type="text" value="检验"></div>
    </div>
    <div class="field"><label>说明</label><input type="text" value="外部目视检验"></div>
    <div class="field"><label>范围</label><select><option>INSP007511 — 外部检验</option><option>INSP007569 — 外部检验</option></select></div>
    <div class="field"><label>叙述</label><textarea placeholder="可使用设备的语音识别输入…"></textarea></div>`);

  if (name === 'addDm') return wrap('损伤机理', `
    <div class="field"><label>名称 <span class="req">*</span></label><input class="req" type="text" placeholder="例如：保温层下腐蚀（CUI）"></div>
    <div class="field-2">
      <div class="field"><label>类别</label><select><option>外部减薄</option><option>内部减薄</option></select></div>
      <div class="field"><label>检验方法</label><select><option>超声测厚</option><option>目视检验</option><option>涡流检测</option><option>相控阵</option></select></div>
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
    <div class="field"><label>名称 <span class="req">*</span></label><input class="req" type="text" value="腐蚀减薄总览 - 超期与待确认任务"></div>
    <div class="msg info" style="margin:0"><span class="ic">ⓘ</span><span>将保存当前筛选：腐蚀减薄机理检验覆盖统计</span></div>`, '保存');

  if (name === 'newComponent') return wrap('新建部件', `
    <div class="field"><label>部件名称 <span class="req">*</span></label><input class="req" type="text"></div>
    <div class="field"><label>腐蚀回路</label><select>${DB.loops.map(l => `<option>${l.id} — ${l.name}</option>`).join('')}</select></div>
    <div class="field"><label>失效模式</label><select><option>老化相关</option><option>非老化相关</option></select></div>`);

  return '';
}

export { $, $$, esc, statusChip, iconBtn, toast, crumbs, pageHead, tabsHTML, section, grid, gridTools, modalHTML, syncMechanismInput, loopConditionUnitOptions, addMemberTargetOptions, addMemberAssetsByType, addMemberAssetOptionsHTML, addMemberTargetAreaHTML, commonTaskMechanisms, syncAddTaskMechanisms, manualMemberPartInputsHTML, manualScopeOptionsHTML, manualScopeOptionsHTML as manualMemberScopeOptionsHTML, taskMethodOptionsHTML };
