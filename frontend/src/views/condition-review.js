/* condition-review —— 风险评估顶部「工况核认」交互区：按单元编辑八项、内存草稿、保存并确认 */
import DB from '../data/db.js';
import { state, ui } from '../core/store.js';
import { esc, toast } from '../core/ui.js';
import { render } from '../core/router.js';
import { hydrateWorkspace } from '../core/sync.js';
import { renderDeviceLiningClue } from './part-recognition.js';
import { formatTemperatureDisplay } from '../core/temperature-display.js';
import { parseMediumComposition } from '../core/medium-composition.js';
import {
  CONDITION_STATUS,
  conditionFieldsFor,
  conditionUnitsForAsset,
  findConditionUnit,
  draftFromValues,
  validateConditionValues,
  coreValuesChanged,
  valuesEqual,
  parseBooleanChoice,
  parseLiningChoice,
  effectiveConditionMaterial,
  sourceConflictView,
  multiMediumDecision,
  multiMediumClue,
  errorDetail,
  validRecognitionOf,
  candidateItemsFromRecognition
} from '../core/condition-review.js';
import { eligiblePart } from '../core/contact-surfaces.js';

function text(value) {
  return String(value == null ? '' : value).trim();
}

function ensureConditionView(equipmentId = null) {
  if (!ui.conditionDrafts || typeof ui.conditionDrafts !== 'object' || Array.isArray(ui.conditionDrafts)) ui.conditionDrafts = {};
  let view = ui.conditionView;
  if (!view || typeof view !== 'object') {
    view = { equipmentId: null, activeUnitId: null, savingUnitId: null, error: null, notice: null };
    ui.conditionView = view;
  }
  if (typeof view.equipmentId === 'undefined') view.equipmentId = null;
  if (typeof view.activeUnitId === 'undefined') view.activeUnitId = null;
  if (typeof view.savingUnitId === 'undefined') view.savingUnitId = null;
  if (typeof view.error === 'undefined') view.error = null;
  if (typeof view.notice === 'undefined') view.notice = null;
  const nextEquipment = equipmentId == null || equipmentId === '' ? null : String(equipmentId);
  if (view.equipmentId !== nextEquipment) {
    view.equipmentId = nextEquipment;
    view.activeUnitId = null;
    view.savingUnitId = null;
    view.error = null;
    view.notice = null;
    view.pendingMultiMediumDisable = null;
  }
  return view;
}

function chip(textValue, tone = 'neutral') {
  return `<span class="eqd-chip eqd-chip-${tone}">${esc(textValue)}</span>`;
}

function statusTone(status) {
  return status === CONDITION_STATUS.CONFIRMED ? 'ok' : 'warn';
}

function hasOwnDraft(unitId) {
  return Boolean(ui.conditionDrafts && Object.prototype.hasOwnProperty.call(ui.conditionDrafts, unitId));
}

function draftFor(unit) {
  if (hasOwnDraft(unit.unitId)) return ui.conditionDrafts[unit.unitId];
  return draftFromValues(
    unit.conditionReview && unit.conditionReview.values ? unit.conditionReview.values : {},
    { partScope: Boolean(unit.isPart) }
  );
}

function sourceHint(field, review, draft, draftValue) {
  const savedValues = review && review.values && typeof review.values === 'object' ? review.values : {};
  const sourceText = review && review.sourceText && typeof review.sourceText === 'object' ? review.sourceText : {};
  const saved = savedValues[field.key];
  const missing = saved == null || saved === '';
  if (field.key === 'liningPresent') {
    if (saved === true) return '已保存选择存在衬里；衬里材质/厚度按当前确认值参与识别';
    if (saved === false) return '已保存选择不存在衬里；设备级候选不适用于该部件';
    const materialText = text(savedValues.liningMaterial) || '未提供';
    const thicknessText = text(savedValues.liningThicknessMm) || '未提供';
    return `设备级候选：${materialText} / ${thicknessText} mm；存在与否必须由工程师选择`;
  }
  if (field.key === 'liningMaterial') {
    const raw = text(sourceText.liningMaterialRaw);
    if (raw) return `设备行《设备数据》候选原文「${raw}」${missing ? '（未提供有效候选）' : ''}`;
    return missing ? '设备行未提供衬里材质候选，选择存在衬里后填写' : `候选来源：${field.source}`;
  }
  if (field.key === 'liningThicknessMm') {
    const raw = text(sourceText.liningThicknessRaw);
    if (raw) return `设备行《设备数据》厚度原文「${raw}」${missing ? '（多值或不可解析，未预填）' : ''}`;
    return missing ? '设备行未提供唯一正数厚度候选，选择存在衬里后填写' : `候选来源：${field.source}`;
  }
  if (field.key === 'operatingTemperatureC') {
    const raw = formatTemperatureDisplay(sourceText.temperatureRaw);
    if (raw) return `台账温度原文「${raw}」${missing ? '（多值或缺失，未预填，待工程师补填唯一数值）' : ''}`;
    return missing ? '台账未提供唯一温度值，待工程师补填' : `来源：${field.source}`;
  }
  if (field.key === 'insulated') {
    const insulation = String(sourceText.insulation == null ? '' : sourceText.insulation).trim();
    if (insulation) return `台账绝热描述「${insulation}」${missing ? '（未判定保温，待选择）' : ''}`;
    return missing ? '台账未提供绝热信息，待选择' : `来源：${field.source}`;
  }
  if (missing) return `台账缺失，待工程师补填（${field.source}）`;
  return `预填来源：${field.source}`;
}

function renderField(field, unit, review, draft) {
  const key = field.key;
  const draftValue = draft[key];
  const inputId = `cond-field-${key}`;
  const unitId = unit.unitId;
  const common = `id="${esc(inputId)}" data-cond-field="${esc(key)}" data-cond-unit="${esc(unitId)}"`;
  let control;
  if (field.kind === 'liningPresence') {
    const val = draftValue === true ? 'true' : draftValue === false ? 'false' : '';
    const options = [['', '待确定'], ['true', '存在衬里'], ['false', '不存在衬里']];
    control = `<select class="eqd-cond-control" ${common}>${options.map(([value, label]) => `<option value="${value}"${val === value ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select>`;
  } else if (field.kind === 'boolean') {
    const val = draftValue === true ? 'true' : draftValue === false ? 'false' : '';
    const options = [
      ['', '待确定（请选择）'],
      ['true', field.key === 'pwht' ? '已做 PWHT' : '有保温'],
      ['false', field.key === 'pwht' ? '未做 PWHT' : '无保温']
    ];
    control = `<select class="eqd-cond-control" ${common}>${options.map(([value, label]) => `<option value="${value}"${val === value ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select>`;
  } else {
    const isTemperature = key === 'operatingTemperatureC';
    const type = field.kind === 'number' && !isTemperature ? 'number' : 'text';
    const step = field.kind === 'number' && !isTemperature ? ' step="any" inputmode="decimal"' : '';
    const placeholder = isTemperature
      ? '单值或进/出两端值，如 420/355.28'
      : field.kind === 'number'
      ? (key === 'operatingPressureMpa' ? '缺失，待补填 MPa' : key === 'corrosionAllowanceMm' ? '≥ 0' : '> 0')
      : '必填';
    const value = draftValue == null ? '' : String(draftValue);
    control = `<input class="eqd-cond-control" ${common} type="${type}"${step} autocomplete="off" value="${esc(value)}" placeholder="${esc(placeholder)}">`;
  }
  const hint = sourceHint(field, review, draft, draftValue);
  const missingNow = draftValue == null || draftValue === '';
  const mediumSlot = key === 'medium'
    ? `<div class="eqd-medium-composition-slot" data-medium-composition-slot="${esc(unitId)}">${renderMediumComposition(review, draft)}</div>`
    : '';
  return `<div class="eqd-cond-field eqd-cond-field-${esc(key)}" data-cond-field-wrap="${esc(key)}">
    <label class="eqd-cond-label" for="${esc(inputId)}">${esc(field.label)}${field.unit ? `<span class="eqd-cond-unit-label">（${esc(field.unit)}）</span>` : ''}${field.core ? '' : '<span class="eqd-cond-param-chip">计算参数</span>'}</label>
    ${control}
    <div class="eqd-cond-field-hint">${esc(hint)}${missingNow && field.kind !== 'boolean' ? '<span class="eqd-cond-missing"> · 未填写</span>' : ''}</div>
    ${mediumSlot}
  </div>`;
}

function renderMediumComposition(review, draft) {
  if (!review || review.status !== CONDITION_STATUS.CONFIRMED) return '';
  const savedMedium = review.values && review.values.medium != null ? String(review.values.medium) : '';
  const draftMedium = draft && draft.medium != null ? String(draft.medium) : '';
  if (draftMedium.trim() !== savedMedium.trim()) {
    return '<div class="eqd-medium-composition is-pending" data-medium-composition="pending-update">介质已修改，保存并确认后更新成分列表。</div>';
  }
  const parsed = parseMediumComposition(savedMedium);
  if (!parsed.entries.length) {
    return `<div class="eqd-medium-composition" data-medium-composition="confirmed">
      <div class="eqd-medium-composition-title">已确认介质组成</div>
      <div class="eqd-medium-composition-fallback" data-medium-composition-fallback>原文未提供可拆分的成分及占比。</div>
    </div>`;
  }
  const rows = parsed.entries.map(entry => `<tr data-medium-entry data-medium-name="${esc(entry.displayName)}" data-medium-unit="${esc(entry.unit)}">
    <td>${esc(entry.displayName)}</td><td class="eqd-medium-value">${esc(entry.valueText)}</td>
  </tr>`).join('');
  const unparsedHtml = parsed.unparsed.length
    ? `<div class="eqd-medium-composition-unparsed" data-medium-composition-unparsed>原文另有未注明数值的片段：${esc(parsed.unparsed.join('、'))}</div>`
    : '';
  return `<div class="eqd-medium-composition" data-medium-composition="confirmed">
    <div class="eqd-medium-composition-title">已确认介质组成</div>
    <table class="eqd-medium-table">
      <thead><tr><th>物质</th><th>占比 / 流量</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    ${unparsedHtml}
  </div>`;
}

function recognitionPanel(unit) {
  const status = unit.conditionReview && unit.conditionReview.status === CONDITION_STATUS.CONFIRMED
    ? CONDITION_STATUS.CONFIRMED : CONDITION_STATUS.PENDING;
  if (status !== CONDITION_STATUS.CONFIRMED) {
    return `<div class="eqd-cond-recognition eqd-cond-recognition-pending" data-cond-recognition="pending">
      <b>工况待确定，暂不能运行机理识别。</b><span>请补齐当前部件工况项并保存确认；未确认单元在部件识别与回路识别都会被门禁拒绝。</span>
      </div>`;
  }
  const ownerId = text(unit.physicalPartId || (unit.part && (unit.part.parentPartId || unit.part.id)) || unit.unitId);
  const ownerPart = unit.isPart && unit.asset && Array.isArray(unit.asset.parts)
    ? unit.asset.parts.find(part => part && text(part.id) === ownerId)
    : null;
  const multiBlocked = Boolean(ownerPart && eligiblePart(ownerPart) && multiMediumDecision(ownerPart) === null);
  const recognizeEntry = multiBlocked
    ? '<span class="small" data-multi-medium-recognition-gate>请先在设备详情完成多介质接触核认后再运行识别</span>'
    : `<a class="eqd-note-link" href="#/components" data-action="cond-goto-recognize" data-asset="${esc(unit.assetId)}" data-component="${esc(unit.unitId)}">去运行机理识别 →</a>`;
  const valid = validRecognitionOf(unit);
  if (!valid) {
    return `<div class="eqd-cond-recognition eqd-cond-recognition-missing" data-cond-recognition="unrecognized">
      <b>工况已确认，目前没有有效识别结果。</b><span>可能是尚未运行识别，或核心工况变化后旧结果已失效；请重新运行识别。</span>
      ${recognizeEntry}
    </div>`;
  }
  const candidates = candidateItemsFromRecognition(valid);
  const generatedAt = valid.generatedAt ? ` · 生成于 ${esc(valid.generatedAt)}` : '';
  const fallbackMaterial = effectiveConditionMaterial(unit.conditionReview && unit.conditionReview.values);
  const recognizedMaterial = text(valid.wettedMaterial) || fallbackMaterial.material;
  const recognizedRole = text(valid.wettedMaterialRole) || fallbackMaterial.role;
  const wettedHtml = recognizedMaterial
    ? `<span data-recognition-material data-wetted-material="${esc(recognizedMaterial)}" data-wetted-role="${esc(recognizedRole)}">识别材质：${esc(recognizedMaterial)}（${recognizedRole === 'lining' ? '衬里' : '基材'}）</span>`
    : '';
  return `<div class="eqd-cond-recognition eqd-cond-recognition-valid" data-cond-recognition="valid">
    <b>已绑定有效识别结果：${candidates.length} 项候选</b><span>输入指纹与已确认工况一致${generatedAt}</span>${wettedHtml}
    ${multiBlocked ? '<span class="small" data-multi-medium-recognition-gate>多介质接触尚未核认，暂不可重新运行识别；请先在设备详情完成核认。</span>' : ''}
    <a class="eqd-note-link" href="#/equipment/${encodeURIComponent(unit.assetId)}" data-action="cond-goto-archive" data-key="eq:${esc(unit.assetId)}">查看机理生命档案 →</a>
  </div>`;
}

function renderSourceConflictCard(unit, conflict) {
  if (!conflict || !conflict.hasConflict) return '';
  const rows = conflict.rows || [];
  const rowsHtml = rows.length
    ? `<table class="grid eqd-conflict-table">
        <thead><tr><th>字段</th><th>当前已确认值</th><th>导入候选值</th></tr></thead>
        <tbody>${rows.map(row => `<tr data-conflict-field="${esc(row.field)}">
          <td><b>${esc(row.label)}</b></td><td>${esc(row.current)}</td><td>${esc(row.candidate)}</td>
        </tr>`).join('')}</tbody>
      </table>`
    : '';
  const action = conflict.adoptable
    ? `<div class="eqd-conflict-actions"><button type="button" class="btn sm" data-action="cond-adopt-source-candidate" data-unit-id="${esc(unit.unitId)}">将候选值载入草稿</button></div>`
    : '';
  return `<div class="eqd-cond-message eqd-conflict-card" role="status" data-source-conflict-card data-conflict-legacy="${conflict.legacy ? '1' : '0'}">
    <div class="eqd-conflict-head"><b>来源待复核（${esc(unit.name)}）</b><span>${esc(conflict.message)}</span></div>
    ${rowsHtml}
    ${action}
    ${conflict.adoptable ? '<p class="small eqd-conflict-note">“载入候选”只替换本地草稿，不会自动保存；请核对后点击“保存并确认工况”。与候选完全一致才会清除提醒；若保留当前值，提醒会继续存在。</p>' : ''}
  </div>`;
}

function renderMultiMediumControl(group, view) {
  const part = group && group.part;
  if (!part || !eligiblePart(part)) return '';
  const decision = multiMediumDecision(part);
  const clue = multiMediumClue(part, group.asset);
  const summary = text(clue && clue.summary) || '未发现多介质线索';
  const note = text(clue && clue.note) || '系统线索仅供工程师核认，不代表已确认存在多介质接触';
  const evidence = Array.isArray(clue && clue.evidence) ? clue.evidence.filter(item => item && typeof item === 'object') : [];
  const evidenceHtml = evidence.map(item => `<li data-multi-medium-evidence><b>${esc(text(item.label) || '证据')}</b>：${esc(text(item.value) || '—')}</li>`).join('');
  const pending = view && view.pendingMultiMediumDisable && view.pendingMultiMediumDisable.partId === part.id
    ? view.pendingMultiMediumDisable : null;
  const selectedTrue = decision === true;
  const selectedFalse = decision === false;
  const decisionText = decision === true
    ? '已确认存在多介质接触：同一物理部件有两个独立接触面；任务/识别按接触面区分，CML 仍归物理部件。'
    : (decision === false
      ? '已确认不存在多介质接触：仅主接触面参与识别与任务；已停用的第二面历史数据保留，不删除。'
      : '尚未核认多介质接触：请先选择“存在”或“不存在”；未核认前保存工况与运行识别被禁用。');
  const confirmBox = pending ? `<div class="eqd-cond-message eqd-cond-notice is-warn" data-multi-medium-disable-confirm>
    <b>确认停用第二接触面？</b> 停用后“${esc(text(part.partName) || part.id)}”的第二接触面不再参与识别和任务，已有工况、识别与历史任务数据全部保留。
    <div class="eqd-cond-actions" style="margin-top:6px">
      <button type="button" class="eqd-btn eqd-btn-danger" data-action="multi-medium-select-confirm" data-asset-id="${esc(text(group.asset && group.asset.id))}" data-part-id="${esc(part.id)}">确认停用（保留数据）</button>
      <button type="button" class="eqd-btn" data-action="multi-medium-select-cancel" data-part-id="${esc(part.id)}">取消</button>
    </div>
  </div>` : '';
  return `<section class="eqd-cond-message eqd-multi-medium" data-multi-medium-control data-part-id="${esc(part.id)}">
    <div class="eqd-multi-medium-head"><b>多介质接触</b><span class="eqd-cond-draft-flag">系统只读线索，不是工程师结论</span></div>
    <div data-multi-medium-clue data-clue-possible="${clue && clue.possible ? '1' : '0'}"><b>线索：</b>${esc(summary)} <span class="small">${esc(note)}</span></div>
    ${evidenceHtml ? `<ul class="small" data-multi-medium-evidence-list>${evidenceHtml}</ul>` : ''}
    <div class="eqd-cond-actions" role="radiogroup" aria-label="多介质接触核认" data-multi-medium-choices>
      <button type="button" class="eqd-btn${selectedTrue ? ' eqd-btn-primary' : ''}" role="radio" aria-checked="${selectedTrue}" data-action="multi-medium-select" data-asset-id="${esc(text(group.asset && group.asset.id))}" data-part-id="${esc(part.id)}" data-exists="true">${selectedTrue ? '已确认存在' : '确认存在多介质接触'}</button>
      <button type="button" class="eqd-btn${selectedFalse ? ' eqd-btn-primary' : ''}" role="radio" aria-checked="${selectedFalse}" data-action="multi-medium-select" data-asset-id="${esc(text(group.asset && group.asset.id))}" data-part-id="${esc(part.id)}" data-exists="false">${selectedFalse ? '已确认不存在' : '确认不存在多介质接触'}</button>
    </div>
    <div class="small" data-multi-medium-decision-text="${decision === null ? 'pending' : (decision ? 'true' : 'false')}">${esc(decisionText)}</div>
    ${confirmBox}
  </section>`;
}

function statusSummaryForGroup(group) {
  const confirmed = group.units.filter(unit => unit.conditionReview && unit.conditionReview.status === CONDITION_STATUS.CONFIRMED).length;
  if (group.units.length <= 1) return { confirmed, text: confirmed ? '已确认' : '待确定', tone: confirmed ? 'ok' : 'warn' };
  if (confirmed === group.units.length) return { confirmed, text: `已确认 ${confirmed}/${group.units.length}`, tone: 'ok' };
  if (confirmed > 0) return { confirmed, text: `部分确认 ${confirmed}/${group.units.length}`, tone: 'warn' };
  return { confirmed, text: `待确定 0/${group.units.length}`, tone: 'warn' };
}

function renderConditionReview(ctx = {}) {
  const equipment = ctx.e || {};
  if (!equipment || typeof equipment !== 'object') return '';
  const view = ensureConditionView(equipment.id || null);
  const units = conditionUnitsForAsset(equipment).filter(unit => unit.unitId);
  if (!units.length) return '';
  let active = units.find(unit => unit.unitId === view.activeUnitId);
  if (!active) {
    active = units[0];
    view.activeUnitId = active.unitId;
  }
  const physicalParts = Array.isArray(equipment.parts) ? equipment.parts.filter(part => part && typeof part === 'object') : [];
  const groups = physicalParts.length
    ? physicalParts.map(part => ({
        id: text(part.id), part, asset: equipment,
        units: units.filter(unit => unit.unitId === text(part.id) || (unit.isSecondarySurface && unit.physicalPartId === text(part.id)))
      })).filter(group => group.units.length)
    : [{ id: active.unitId, part: null, asset: equipment, units }];
  const activeGroup = groups.find(group => group.units.some(unit => unit.unitId === active.unitId))
    || groups[0] || { id: active.unitId, part: null, asset: equipment, units: [active] };
  const activeDecision = activeGroup.part ? multiMediumDecision(activeGroup.part) : null;
  const decisionBlocked = Boolean(activeGroup.part && eligiblePart(activeGroup.part) && activeDecision === null);
  const activeGroupStatus = statusSummaryForGroup(activeGroup);
  const confirmedCount = units.filter(unit => unit.conditionReview && unit.conditionReview.status === CONDITION_STATUS.CONFIRMED).length;
  const conflictsByUnit = new Map(units.map(unit => [unit.unitId, sourceConflictView(unit)]));
  const conflictCount = Array.from(conflictsByUnit.values()).filter(view => view.hasConflict).length;
  const status = active.conditionReview && active.conditionReview.status === CONDITION_STATUS.CONFIRMED
    ? CONDITION_STATUS.CONFIRMED : CONDITION_STATUS.PENDING;
  const review = active.conditionReview;
  const draft = draftFor(active);
  const draftExists = hasOwnDraft(active.unitId);
  const saving = Boolean(view.savingUnitId);

  const unitTabs = groups.map(group => {
    const summary = statusSummaryForGroup(group);
    const selected = group.units.some(unit => unit.unitId === active.unitId);
    const targetUnit = selected ? active.unitId : group.units[0].unitId;
    const anyConflict = group.units.some(unit => conflictsByUnit.get(unit.unitId).hasConflict);
    const displayName = group.part
      ? (group.part.partName || group.part.id)
      : group.units[0].name;
    return `<button type="button" role="tab" aria-selected="${selected}" class="eqd-cond-unit${selected ? ' is-active' : ''}" data-action="cond-select-unit" data-unit-id="${esc(targetUnit)}" data-physical-part-id="${esc(group.id)}">
      <span class="eqd-cond-unit-name">${esc(displayName)}</span>
      <span class="eqd-cond-unit-id">${esc(group.part ? group.part.id : group.units[0].unitId)}</span>
      ${chip(summary.text, summary.tone)}
      ${anyConflict ? '<span class="chip amber" data-source-conflict-badge="1">来源待复核</span>' : ''}
    </button>`;
  }).join('');
  const multiSurfaceTabs = activeGroup.units.length > 1
    ? `<div class="eqd-surface-tabs" role="tablist" aria-label="接触面" data-surface-tabs>
        ${activeGroup.units.map(unit => {
          const selected = unit.unitId === active.unitId;
          const unitStatus = unit.conditionReview && unit.conditionReview.status === CONDITION_STATUS.CONFIRMED ? CONDITION_STATUS.CONFIRMED : CONDITION_STATUS.PENDING;
          return `<button type="button" role="tab" aria-selected="${selected}" class="eqd-surface-tab${selected ? ' is-active' : ''}" data-action="cond-select-unit" data-surface-tab="1" data-unit-id="${esc(unit.unitId)}" data-surface-key="${esc(unit.surfaceKey || (unit.isSecondarySurface ? 'outer' : 'primary'))}">${esc(unit.name)} ${chip(unitStatus, statusTone(unitStatus))}${conflictsByUnit.get(unit.unitId).hasConflict ? ' <span class="chip amber">来源待复核</span>' : ''}</button>`;
        }).join('')}
      </div>`
    : '';

  const visibleFields = conditionFieldsFor(active).filter(field => !field.conditional || draft.liningPresent === true);
  const fieldsHtml = visibleFields.map(field => renderField(field, active, review, draft)).join('');

  let meta = '';
  let metaTone = 'neutral';
  if (status === CONDITION_STATUS.CONFIRMED) {
    meta = `确认人：${review.confirmedBy || '—'} · 确认时间：${review.confirmedAt || '—'} · 来源：${review.confirmedSource || '—'} · 修订 ${review.revision == null ? '—' : review.revision}`;
    metaTone = 'ok';
  } else {
    meta = `尚未核认 · 修订 ${review && review.revision != null ? review.revision : 0} · 保存后由服务端记录确认人与时间`;
  }

  const error = view.error && view.error.unitId === active.unitId
    ? `<div class="eqd-cond-message eqd-cond-error" role="alert" data-cond-error>${esc(view.error.text)}</div>` : '';
  const notice = view.notice && view.notice.unitId === active.unitId
    ? `<div class="eqd-cond-message eqd-cond-notice ${view.notice.kind === 'warn' ? 'is-warn' : 'is-ok'}" role="status" data-cond-notice>${esc(view.notice.text)}</div>` : '';
  const draftFlag = draftExists ? '<span class="eqd-cond-draft-flag">存在未保存草稿 · 切换部件不会丢失</span>' : '';
  const saveLabel = saving && view.savingUnitId === active.unitId
    ? '保存中…'
    : (status === CONDITION_STATUS.CONFIRMED ? '修改已确认工况' : '保存并确认工况');
  const saveDisabled = saving || decisionBlocked;
  const saveTitle = decisionBlocked ? '请先核认是否存在多介质接触' : '';
  const saveButton = `<button type="button" class="eqd-btn eqd-btn-primary eqd-cond-save" data-action="cond-save" data-unit-id="${esc(active.unitId)}"${saveDisabled ? ' disabled aria-disabled="true"' : ''}${saveTitle ? ` title="${esc(saveTitle)}"` : ''}>${esc(saveLabel)}</button>`;

  return `<section class="eqd-cond-review" data-condition-review data-cond-root-unit="${esc(active.unitId)}" aria-label="工况核认">
    <div class="eqd-cond-head">
      <div>
        <h3>工况核认 <span class="eqd-cond-count">${chip(`${CONDITION_STATUS.CONFIRMED} ${confirmedCount} / ${units.length}`, confirmedCount === units.length ? 'ok' : 'warn')}</span>${conflictCount ? `<span class="chip amber" data-source-conflict-count="${conflictCount}">来源待复核 ${conflictCount}</span>` : ''}</h3>
        <p>按核认单元填写工况。只有「已确认」单元才可运行机理识别；四类物理部件均需选择衬里存在/不存在，选择存在后补齐衬里材质与厚度。存在衬里时按衬里材质识别；腐蚀裕量、设计寿命与衬里厚度不参与识别输入指纹。</p>
      </div>
    </div>
    ${renderDeviceLiningClue(equipment)}
    <div class="eqd-cond-units" role="tablist" aria-label="核认单元">${unitTabs}</div>
    ${multiSurfaceTabs}
    <div class="eqd-cond-panel" role="tabpanel" data-cond-unit-panel="${esc(active.unitId)}">
      <div class="eqd-cond-panel-head">
        <div class="eqd-cond-panel-title"><b>${esc(active.name)}</b><span class="eqd-cond-panel-id">${esc(active.unitId)}</span>${active.isPart && active.parentName ? `<span class="eqd-cond-parent">所属设备：${esc(active.parentName)}</span>` : ''}</div>
        <div class="eqd-cond-panel-status">${chip(status, statusTone(status))}${draftFlag}</div>
      </div>
      ${renderMultiMediumControl(activeGroup, view)}
      ${renderSourceConflictCard(active, conflictsByUnit.get(active.unitId))}
      <div class="eqd-cond-grid">${fieldsHtml}</div>
      <div class="eqd-cond-foot">
        <div class="eqd-cond-meta">${chip(meta, metaTone)}</div>
        <div class="eqd-cond-actions">${saveButton}</div>
      </div>
      ${error}${notice}${recognitionPanel(active)}
    </div>
  </section>`;
}

/* ---------- 草稿输入：只改内存，不调后端、不重渲染 ---------- */

function applyDraftChange(unitId, fieldKey, rawValue) {
  if (!unitId) return false;
  const knownUnit = findConditionUnit(Array.isArray(DB.equipment) ? DB.equipment : [], unitId);
  const fields = conditionFieldsFor(knownUnit || { isPart: false });
  if (!fields.some(field => field.key === fieldKey)) return false;
  if (!ui.conditionDrafts || typeof ui.conditionDrafts !== 'object' || Array.isArray(ui.conditionDrafts)) ui.conditionDrafts = {};
  let draft = ui.conditionDrafts[unitId];
  if (!draft) {
    draft = draftFromValues(
      knownUnit && knownUnit.conditionReview && knownUnit.conditionReview.values ? knownUnit.conditionReview.values : {},
      { partScope: Boolean(knownUnit && knownUnit.isPart) }
    );
    ui.conditionDrafts[unitId] = draft;
  }
  const field = fields.find(item => item.key === fieldKey);
  if (!field) return false;
  if (field.kind === 'liningPresence') {
    draft[fieldKey] = parseLiningChoice(rawValue);
    if (draft[fieldKey] !== true) {
      draft.liningMaterial = '';
      draft.liningThicknessMm = '';
    }
  } else if (field.kind === 'boolean') draft[fieldKey] = parseBooleanChoice(rawValue);
  else draft[fieldKey] = rawValue == null ? '' : String(rawValue);
  const view = ui.conditionView;
  if (view && typeof view === 'object') {
    if (view.error && view.error.unitId === unitId) view.error = null;
    if (view.notice && view.notice.unitId === unitId) view.notice = null;
  }
  return true;
}

function conditionFieldTarget(target) {
  if (!target) return null;
  const dataset = target.dataset || {};
  const fieldKey = dataset.condField;
  if (!fieldKey && typeof target.closest === 'function') {
    const wrap = target.closest('[data-cond-field-wrap]');
    if (wrap && wrap.dataset) return { unitId: wrap.dataset.condUnit, fieldKey: wrap.dataset.condField };
  }
  return fieldKey ? { unitId: dataset.condUnit, fieldKey } : null;
}

function handleConditionInput(event) {
  const target = event && event.target;
  const info = conditionFieldTarget(target);
  if (!info || !info.unitId) return false;
  const changed = applyDraftChange(info.unitId, info.fieldKey, target.value);
  if (changed && info.fieldKey === 'medium' && target && typeof target.closest === 'function') {
    const wrap = target.closest('[data-cond-field-wrap]');
    const slot = wrap && typeof wrap.querySelector === 'function'
      ? wrap.querySelector('[data-medium-composition-slot]') : null;
    if (slot) {
      const unit = findConditionUnit(Array.isArray(DB.equipment) ? DB.equipment : [], info.unitId);
      if (unit) slot.innerHTML = renderMediumComposition(unit.conditionReview, draftFor(unit));
    }
  }
  return changed;
}

function handleConditionChange(event) {
  const changed = handleConditionInput(event);
  const info = conditionFieldTarget(event && event.target);
  if (changed && info && info.fieldKey === 'liningPresent') render();
  return changed;
}

function handleConditionClick(event) {
  const target = event && event.target;
  if (!target || typeof target.closest !== 'function') return false;
  const el = target.closest('[data-action]');
  if (!el || !el.dataset) return false;
  const action = el.dataset.action;
  if (action === 'cond-select-unit') {
    const unitId = el.dataset.unitId;
    if (!unitId) return false;
    const view = ensureConditionView(ui.conditionView ? ui.conditionView.equipmentId : null);
    view.activeUnitId = unitId;
    render();
    return true;
  }
  if (action === 'cond-save') {
    const unitId = el.dataset.unitId || (ui.conditionView && ui.conditionView.activeUnitId);
    if (!unitId) return false;
    saveConditionReview(unitId);
    return true;
  }
  if (action === 'multi-medium-select') {
    const assetId = text(el.dataset.assetId);
    const partId = text(el.dataset.partId);
    const exists = el.dataset.exists === 'true';
    const asset = (Array.isArray(DB.equipment) ? DB.equipment : []).find(item => item && text(item.id) === assetId);
    const part = asset && Array.isArray(asset.parts) ? asset.parts.find(item => item && text(item.id) === partId) : null;
    if (!part) return false;
    const view = ensureConditionView(assetId);
    if (!exists && multiMediumDecision(part) === true && part.secondarySurface) {
      view.pendingMultiMediumDisable = { assetId, partId };
      render();
      return true;
    }
    view.pendingMultiMediumDisable = null;
    selectMultiMedium(assetId, partId, exists);
    return true;
  }
  if (action === 'multi-medium-select-confirm') {
    const pending = ui.conditionView && ui.conditionView.pendingMultiMediumDisable ? ui.conditionView.pendingMultiMediumDisable : {};
    const assetId = text(el.dataset.assetId) || text(pending.assetId);
    const partId = text(el.dataset.partId) || text(pending.partId);
    if (!assetId || !partId) return false;
    selectMultiMedium(assetId, partId, false);
    return true;
  }
  if (action === 'multi-medium-select-cancel') {
    const view = ensureConditionView(ui.conditionView ? ui.conditionView.equipmentId : null);
    view.pendingMultiMediumDisable = null;
    render();
    return true;
  }
  if (action === 'cond-adopt-source-candidate') {
    const unitId = el.dataset.unitId || (ui.conditionView && ui.conditionView.activeUnitId);
    const unit = unitId ? findConditionUnit(Array.isArray(DB.equipment) ? DB.equipment : [], unitId) : null;
    if (!unit) return false;
    const conflict = sourceConflictView(unit);
    if (!conflict.adoptable || !conflict.projectedCandidateValues) return false;
    ui.conditionDrafts[unit.unitId] = draftFromValues(conflict.projectedCandidateValues, { partScope: Boolean(unit.isPart) });
    const view = ensureConditionView(unit.assetId || null);
    view.activeUnitId = unit.unitId;
    if (view.error && view.error.unitId === unit.unitId) view.error = null;
    if (view.notice && view.notice.unitId === unit.unitId) view.notice = null;
    render();
    return true;
  }
  if (action === 'cond-goto-recognize') {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    const component = el.dataset.component || el.dataset.unitId || '';
    if (component) {
      ui.compSelected = component;
      ui.compSubView = 'matrix';
    }
    if (typeof location !== 'undefined' && location.hash === '#/components') render();
    else if (typeof location !== 'undefined') location.hash = '#/components';
    return true;
  }
  if (action === 'cond-goto-archive') {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    const key = el.dataset.key || '';
    if (key) {
      const eqId = key.replace(/^eq:/, '');
      state.tab[key] = 'archive';
      if (typeof location !== 'undefined') {
        const target = `#/equipment/${encodeURIComponent(eqId)}`;
        if (location.hash === target) render();
        else location.hash = target;
      }
    }
    return true;
  }
  return false;
}

function saveMessage({ invalidated, firstConfirm, coreChanged, changed, hadRecognition }) {
  if (invalidated) return '工况已保存并确认；核心工况已变更，原识别结果已失效，请重新运行机理识别。';
  if (firstConfirm) return '工况已保存并确认。如需识别机理，请前往运行机理识别。';
  if (coreChanged) return '工况已保存；核心工况已变更，请重新运行机理识别。';
  if (changed) {
    return hadRecognition
      ? '工况已保存；仅计算参数等变更，原识别结果仍然有效。'
      : '工况已保存；当前无有效识别结果，请重新运行机理识别。';
  }
  return '工况未变化，已确认状态保持不变。';
}

async function saveConditionReview(unitId) {
  const view = ensureConditionView(viewEquipmentId(unitId));
  const unit = findConditionUnit(Array.isArray(DB.equipment) ? DB.equipment : [], unitId);
  if (!unit) {
    view.error = { unitId, text: '未找到当前核认单元，请刷新后重试' };
    render();
    return { ok: false };
  }
  if (view.savingUnitId) return { ok: false, busy: true };
  const draft = draftFor(unit);
  const partScope = Boolean(unit.isPart);
  const validation = validateConditionValues({ ...draft }, { partScope });
  if (!validation.ok) {
    const textMsg = `校验未通过：${validation.message}`;
    view.error = { unitId, text: textMsg };
    view.notice = null;
    toast(textMsg, 'warn');
    render();
    return { ok: false, validation };
  }
  const before = unit.conditionReview && unit.conditionReview.values ? unit.conditionReview.values : null;
  const beforeStatus = unit.conditionReview ? unit.conditionReview.status : null;
  const firstConfirm = beforeStatus !== CONDITION_STATUS.CONFIRMED;
  const coreChanged = firstConfirm ? false : coreValuesChanged(before, validation.values, { partScope });
  const changed = firstConfirm ? true : !valuesEqual(before, validation.values, { partScope });
  const hadRecognition = Boolean(validRecognitionOf(unit.unit));

  view.savingUnitId = unitId;
  view.error = null;
  view.notice = null;
  render();

  let res;
  let data;
  try {
    res = await fetch(`/api/equipment/${encodeURIComponent(unit.assetId)}/components/${encodeURIComponent(unitId)}/condition-review`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: validation.values })
    });
    data = await res.json().catch(() => ({}));
  } catch {
    const textMsg = '保存工况失败，请检查服务连接后重试；草稿已保留。';
    view.savingUnitId = null;
    view.error = { unitId, text: textMsg };
    toast(textMsg, 'warn');
    render();
    return { ok: false, network: true };
  }
  if (!res.ok) {
    const detail = errorDetail(data && data.detail, '保存工况失败，草稿已保留');
    view.savingUnitId = null;
    view.error = { unitId, text: detail };
    toast(detail, 'warn');
    render();
    return { ok: false, status: res.status, detail };
  }

  const returnedReview = data && data.conditionReview && typeof data.conditionReview === 'object'
    ? data.conditionReview : null;
  if (returnedReview) unit.unit.conditionReview = returnedReview;
  else if (unit.conditionReview) {
    unit.unit.conditionReview = {
      ...unit.conditionReview,
      status: CONDITION_STATUS.CONFIRMED,
      values: validation.values
    };
  }
  const invalidated = Boolean(data && data.recognitionInvalidated);
  if (invalidated || coreChanged) {
    delete unit.unit.recognition;
    unit.unit.recognizedMechanisms = [];
    unit.unit.effectiveMechanisms = [];
  }
  if (ui.conditionDrafts && Object.prototype.hasOwnProperty.call(ui.conditionDrafts, unitId)) delete ui.conditionDrafts[unitId];
  const textMsg = saveMessage({ invalidated, firstConfirm, coreChanged, changed, hadRecognition });
  view.savingUnitId = null;
  view.notice = { unitId, kind: (invalidated || coreChanged) ? 'warn' : 'ok', text: textMsg };
  view.error = null;
  toast(textMsg, 'ok');
  const hydrated = await hydrateWorkspace(true);
  if (!hydrated) render();
  return {
    ok: true, data, recognitionInvalidated: invalidated, coreChanged,
    hadRecognition, invalidated: invalidated || (coreChanged && hadRecognition), message: textMsg
  };
}

async function selectMultiMedium(assetId, partId, exists) {
  const view = ensureConditionView(assetId);
  const beforeActive = view.activeUnitId || partId;
  view.pendingMultiMediumDisable = null;
  let res;
  try {
    res = await fetch(
      `/api/equipment/${encodeURIComponent(assetId)}/parts/${encodeURIComponent(partId)}/multi-medium-review`,
      { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ exists: Boolean(exists) }) }
    );
  } catch (error) {
    view.error = { unitId: beforeActive, text: `网络异常：${error && error.message ? error.message : '多介质核认失败'}` };
    render();
    return { ok: false, error: view.error.text };
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = errorDetail(data.detail, '多介质接触核认失败');
    view.error = { unitId: beforeActive, text: message };
    render();
    return { ok: false, status: res.status, error: message, data };
  }
  view.error = null;
  view.notice = null;
  await hydrateWorkspace(false);
  const kept = findConditionUnit(Array.isArray(DB.equipment) ? DB.equipment : [], beforeActive);
  view.activeUnitId = kept ? beforeActive : partId;
  render();
  return { ok: true, data };
}

function viewEquipmentId(unitId) {
  const unit = findConditionUnit(Array.isArray(DB.equipment) ? DB.equipment : [], unitId);
  return unit ? unit.assetId : (ui.conditionView && ui.conditionView.equipmentId) || null;
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('click', handleConditionClick);
  document.addEventListener('input', handleConditionInput);
  document.addEventListener('change', handleConditionChange);
}

export {
  ensureConditionView,
  renderConditionReview,
  applyDraftChange,
  handleConditionInput,
  handleConditionChange,
  handleConditionClick,
  selectMultiMedium,
  saveConditionReview,
  saveMessage,
  draftFor
};
