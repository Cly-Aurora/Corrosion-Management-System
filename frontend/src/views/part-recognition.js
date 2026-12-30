/* part-recognition —— 风险评估页只读的「文件导入识别部件」摘要（仅存在 partRecognition 时显示） */
import { esc } from '../core/ui.js';
import {
  partRecognitionComponents,
  partRecognitionPhysicalComponents,
  partRecognitionLiningClue,
  partRecognitionEvidenceText
} from '../core/part-recognition.js';

const PART_RECOGNITION_BOUNDARY = '这是按《设备数据》字段规则识别的结果，仅覆盖筒体、封头、列管、夹套四类物理部件；不代表工况已确认或机理识别已运行。衬里不再是部件，其设备级线索见下方工况核认。';
const PART_RECOGNITION_EMPTY = '未识别到可能发生腐蚀减薄的物理部件';

function text(value) {
  return String(value == null ? '' : value).trim();
}

function conflictList(component) {
  const conflicts = Array.isArray(component.conflicts) ? component.conflicts : [];
  return conflicts.map(item => text(item)).filter(Boolean);
}

function chipHtml(component) {
  const partName = text(component.partName);
  const status = text(component.status);
  const pending = status === '待确认';
  const evidenceText = partRecognitionEvidenceText(component);
  const evidenceHtml = evidenceText
    ? `<span class="eqd-partrec-chip-evidence">${esc(evidenceText)}</span>`
    : '';
  const conflictHtml = conflictList(component)
    .map(item => `<span class="eqd-partrec-conflict">${esc(item)}</span>`)
    .join('');
  return `<span class="eqd-partrec-chip ${pending ? 'is-pending' : 'is-present'}" data-part-status="${esc(status)}" data-part-name="${esc(partName)}">
      <span class="eqd-partrec-chip-head"><span class="eqd-partrec-chip-name">${esc(partName)}</span><span class="eqd-partrec-chip-status">${esc(status)}</span></span>
      ${evidenceHtml}${conflictHtml}
    </span>`;
}

/* 仅对带 partRecognition.components 的非管道设备输出；无报告/空报告返回空串 */
function renderPartRecognition(equipment) {
  if (!partRecognitionComponents(equipment).length) return '';
  const visible = partRecognitionPhysicalComponents(equipment).filter(component => text(component.status) !== '未见记录');
  const body = visible.length
    ? `<div class="eqd-partrec-chips">${visible.map(chipHtml).join('')}</div>`
    : `<p class="eqd-partrec-empty">${PART_RECOGNITION_EMPTY}</p>`;
  return `<section class="eqd-partrec" data-part-recognition aria-label="文件导入识别部件">
    <div class="eqd-partrec-head">
      <h3 class="eqd-partrec-title">文件导入识别部件</h3>
      <span class="eqd-partrec-tag">只读</span>
    </div>
    ${body}
    <p class="eqd-partrec-boundary">${PART_RECOGNITION_BOUNDARY}</p>
  </section>`;
}

/* 衬里已改为部件工况项：设备级识别线索单独只读展示，不能与物理部件卡片混排。 */
function renderDeviceLiningClue(equipment) {
  const component = partRecognitionLiningClue(equipment);
  if (!component) return '';
  const status = text(component.status);
  const pending = status === '待确认';
  const evidence = partRecognitionEvidenceText(component);
  const conflicts = conflictList(component);
  const evidenceHtml = evidence
    ? `<div class="eqd-lining-clue-evidence">${esc(evidence)}</div>`
    : '';
  const conflictHtml = conflicts.length
    ? `<div class="eqd-lining-clue-conflicts">${conflicts.map(item => `<span class="eqd-lining-clue-conflict">${esc(item)}</span>`).join('')}</div>`
    : '';
  return `<div class="eqd-lining-clue${pending ? ' is-pending' : ''}" data-device-lining-clue data-lining-status="${esc(status)}" role="note" aria-label="设备级衬里线索">
    <div class="eqd-lining-clue-head"><b>设备级衬里线索</b><span class="eqd-lining-clue-tag">只读</span><span class="eqd-lining-clue-status">${esc(status)}</span></div>
    ${evidenceHtml}${conflictHtml}
    <p class="eqd-lining-clue-note">设备台账的识别线索：不指定所属部件或侧别，不代表衬里工况已确认；请在下方逐部件确认衬里是否存在。</p>
  </div>`;
}

export { renderPartRecognition, renderDeviceLiningClue };
