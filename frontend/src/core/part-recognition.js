/* part-recognition —— 文件导入识别部件的只读纯数据 helpers（无 DOM） */

const PART_RECOGNITION_HIDDEN_STATUS = '未见记录';
/* 接管没有逐接管的基础工况数据，已退出识别范围；这里同时兜底隐藏旧快照中的残留项。 */
const RETIRED_PART_NAMES = new Set(['接管']);
/* 衬里已改为物理部件的工况项，不是第五种部件；只有这四类进入“识别部件”摘要。 */
const PHYSICAL_PART_NAMES = new Set(['筒体', '封头', '列管', '夹套']);

function text(value) {
  return String(value == null ? '' : value).trim();
}

/* 已识别设备报告存在性（与 conditionUnitsForAsset / 成员展开同口径）：
   非管道，且 partRecognition.components 是数组（不看条目是否有效/为空） */
function hasPartRecognitionReport(equipment) {
  if (!equipment || typeof equipment !== 'object' || Array.isArray(equipment)) return false;
  if (equipment.isPipe) return false;
  const report = equipment.partRecognition;
  return Boolean(report && typeof report === 'object' && !Array.isArray(report) && Array.isArray(report.components));
}

/* 安全读取 partRecognition.components：旧数据/缺字段/管道/非法条目都不会抛错 */
function partRecognitionComponents(equipment) {
  if (!hasPartRecognitionReport(equipment)) return [];
  return equipment.partRecognition.components.filter(component => (
    component
    && typeof component === 'object'
    && !Array.isArray(component)
    && text(component.partName) !== ''
    && !RETIRED_PART_NAMES.has(text(component.partName))
  ));
}

/* 摘要只展示存在/待确认等可见项；未见记录不占用摘要位置 */
function partRecognitionVisibleComponents(equipment) {
  return partRecognitionComponents(equipment)
    .filter(component => text(component.status) !== PART_RECOGNITION_HIDDEN_STATUS);
}

/* 文件识别结果中属于四类物理部件的条目；衬里只作为设备级线索由工况核认区读取。 */
function partRecognitionPhysicalComponents(equipment) {
  return partRecognitionComponents(equipment)
    .filter(component => PHYSICAL_PART_NAMES.has(text(component.partName)));
}

/* 衬里不再是部件；只把非“未见记录”的设备级衬里线索交给工况核认区提示。 */
function partRecognitionLiningClue(equipment) {
  return partRecognitionVisibleComponents(equipment)
    .find(component => text(component.partName) === '衬里') || null;
}

/* evidence: [{field, value}] → "field：value；field：value"，缺值返回空串 */
function partRecognitionEvidenceText(component) {
  if (!component || typeof component !== 'object') return '';
  const evidence = Array.isArray(component.evidence) ? component.evidence : [];
  return evidence
    .filter(item => item && typeof item === 'object')
    .map(item => {
      const field = text(item.field).replace(/-{2,}/g, '-');
      const value = text(item.value);
      return field && value ? `${field}：${value}` : '';
    })
    .filter(Boolean)
    .join('；');
}

export {
  hasPartRecognitionReport,
  partRecognitionComponents,
  partRecognitionVisibleComponents,
  partRecognitionPhysicalComponents,
  partRecognitionLiningClue,
  partRecognitionEvidenceText
};
