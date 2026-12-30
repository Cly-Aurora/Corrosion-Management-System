/* condition-review —— 工况核认/识别有效期/六因素展示的纯数据 helpers（无 DOM） */
import { hasPartRecognitionReport } from './part-recognition.js';
import {
  conditionUnitId,
  unitView,
  activeConditionUnitsForAsset,
  primaryUnitsForAsset,
  storedSurfaceUnitsForAsset,
  isSecondarySurface,
  ownerPartId,
  surfaceUnitsForPart,
  multiMediumDecision,
  multiMediumClue,
  unitSurfaceLabel
} from './contact-surfaces.js';
import {
  formatTemperatureDisplay,
  parseTemperatureValue,
  sameTemperatureValue
} from './temperature-display.js';

/* 部件工作台与机理档案共用的人工核认四态；值保持后端既有状态字面量。 */
const MECHANISM_ADJUDICATION_OPTIONS = Object.freeze([
  { value: '确定', label: '确定（人工核认 · 生效机理）' },
  { value: '疑似', label: '疑似（人工核认 · 生效机理）' },
  { value: '潜在', label: '潜在（人工核认 · 仅观察，不计入生效）' },
  { value: '排除', label: '排除（人工核认 · 确认不适用）' }
]);

/* 八项工况的固定顺序、标签与说明；前六项为核心工况（参与识别 fingerprint），后两项为计算参数 */
const CONDITION_FIELDS = [
  { key: 'material', label: '材质', kind: 'text', core: true, unit: '', source: '该部件原始材料列' },
  { key: 'medium', label: '工艺介质', kind: 'text', core: true, unit: '', source: '所在程别（管程/壳程/夹套）的介质列' },
  { key: 'operatingTemperatureC', label: '操作温度', kind: 'number', core: true, unit: '℃', source: '所在程别的工作温度列（单值或进/出两端值）' },
  { key: 'operatingPressureMpa', label: '操作压力', kind: 'number', core: true, unit: 'MPa', source: '所在程别的工作压力列（仅唯一数值可预填）' },
  { key: 'insulated', label: '保温', kind: 'boolean', core: true, unit: '', source: '所在侧绝热层描述' },
  { key: 'pwht', label: '焊后热处理（PWHT）', kind: 'boolean', core: true, unit: '', source: '设备“有无焊后热处理”列' },
  { key: 'corrosionAllowanceMm', label: '腐蚀裕量', kind: 'number', core: false, unit: 'mm', source: '该部件腐蚀裕量列' },
  { key: 'designLifeYears', label: '设计寿命', kind: 'number', core: false, unit: '年', source: '设备设计年限' }
];

/* 衬里三字段只属于四类物理部件的工况；资产级/管道继续只用旧八项。 */
const LINING_FIELDS = [
  { key: 'liningPresent', label: '衬里', kind: 'liningPresence', core: false, unit: '', source: '设备行衬里候选（存在与否始终由工程师选择）' },
  { key: 'liningMaterial', label: '衬里材质', kind: 'text', core: false, unit: '', conditional: true, source: '设备行《设备数据》材料-衬里候选；选择存在衬里后启用' },
  { key: 'liningThicknessMm', label: '衬里厚度(mm)', kind: 'number', core: false, unit: '', conditional: true, source: '设备行《设备数据》衬里厚度候选（仅唯一正数）；选择存在衬里后启用' }
];

const CONDITION_FIELD_KEYS = CONDITION_FIELDS.map(field => field.key);
const PART_CONDITION_FIELDS = CONDITION_FIELDS.concat(LINING_FIELDS);
const PART_CONDITION_FIELD_KEYS = PART_CONDITION_FIELDS.map(field => field.key);
const CORE_CONDITION_KEYS = CONDITION_FIELDS.filter(field => field.core).map(field => field.key);
const CONDITION_STATUS = { PENDING: '待确定', CONFIRMED: '已确认' };

const VERDICT_META = {
  MATCH: { label: '吻合', tone: 'match' },
  OPPOSE: { label: '反对', tone: 'oppose' },
  MISSING: { label: '缺证', tone: 'missing' },
  NO_DIRECT_EVIDENCE: { label: '无直接证据', tone: 'neutral' },
  NOT_APPLICABLE: { label: '—', tone: 'na' }
};

const EVIDENCE_LEVEL_LABELS = {
  triggers_only: '规则初筛（仅触发条件）'
};
const CONFIRMATION_STATUS_LABELS = {
  susceptible_screened: '敏感性已筛查，未经检验证实'
};

function text(value) {
  return String(value == null ? '' : value).trim();
}

function conditionFieldsFor(unit) {
  if (!unit || typeof unit !== 'object') return CONDITION_FIELDS;
  const isPart = unit.isPart === true
    || (unit.isPart === undefined && Boolean(unit.partName || (unit.part && typeof unit.part === 'object')));
  return isPart ? PART_CONDITION_FIELDS : CONDITION_FIELDS;
}

/* 与后端 effective_recognition_material 同一口径；只用于展示回退，不替代服务端指纹。 */
function effectiveConditionMaterial(values) {
  const source = values && typeof values === 'object' ? values : {};
  if (source.liningPresent === true) {
    return { material: text(source.liningMaterial), role: 'lining' };
  }
  return { material: text(source.material), role: 'base' };
}

function emptySourceConflictView() {
  return {
    hasConflict: false, legacy: false, adoptable: false,
    rows: [], fields: [], message: '', projectedCandidateValues: null
  };
}

/* 读取真实 conditionUnitsForAsset 输出（sourceConflict 在 part/asset 上），同时兼容顶层扁平对象。 */
function sourceConflictView(unit) {
  if (!unit || typeof unit !== 'object') return emptySourceConflictView();
  const conflict = (unit.part && typeof unit.part === 'object' && unit.part.sourceConflict)
    ?? (unit.unit && typeof unit.unit === 'object' && unit.unit.sourceConflict)
    ?? unit.sourceConflict;
  if (!conflict || typeof conflict !== 'object') return emptySourceConflictView();
  const currentValues = unit.conditionReview && typeof unit.conditionReview === 'object'
    ? (unit.conditionReview.values && typeof unit.conditionReview.values === 'object' ? unit.conditionReview.values : {})
    : (unit.part && unit.part.conditionReview && unit.part.conditionReview.values
      ? unit.part.conditionReview.values
      : (unit.unit && unit.unit.conditionReview && unit.unit.conditionReview.values ? unit.unit.conditionReview.values : {}));
  const reasonFields = Array.isArray(conflict.changedFields)
    ? conflict.changedFields.map(text).filter(Boolean) : [];
  const projected = conflict.projectedCandidateValues;
  const raw = conflict.candidateValues;
  const isV2 = Number(conflict.fingerprintVersion) >= 2
    && raw && typeof raw === 'object' && !Array.isArray(raw)
    && projected && typeof projected === 'object' && !Array.isArray(projected);
  if (!isV2) {
    return {
      ...emptySourceConflictView(),
      hasConflict: true, legacy: true,
      fields: reasonFields.filter(key => CONDITION_FIELD_KEYS.includes(key)),
      message: '存在来源待复核的旧工况差异，暂无可逐字段载入的候选值；请人工复核当前确认值，或等待源数据更新后重新导入。'
    };
  }
  const existingLined = currentValues.liningPresent === true;
  const fields = reasonFields.filter(key => (
    PART_CONDITION_FIELD_KEYS.includes(key)
    && !(!existingLined && key.startsWith('lining'))
  ));
  const rows = fields.map(key => {
    const field = PART_CONDITION_FIELDS.find(item => item.key === key);
    return {
      field: key,
      label: field ? field.label : key,
      current: formatConditionValue(key, currentValues[key]),
      candidate: formatConditionValue(key, projected[key]),
      currentValue: currentValues[key] ?? null,
      candidateValue: projected[key] ?? null
    };
  });
  return {
    hasConflict: true, legacy: false, adoptable: true,
    rows, fields,
    message: '已确认值与最近导入候选不一致，已保留确认、识别与人工核认历史。',
    projectedCandidateValues: JSON.parse(JSON.stringify(projected))
  };
}

function array(value) {
  return Array.isArray(value) ? value : [];
}

function verdictMeta(verdict) {
  const key = text(verdict);
  const meta = VERDICT_META[key];
  return meta ? { key, label: meta.label, tone: meta.tone } : { key, label: key || '—', tone: 'na' };
}

function evidenceLevelLabel(value) {
  const raw = text(value);
  if (!raw) return '';
  return EVIDENCE_LEVEL_LABELS[raw] || raw;
}

function confirmationStatusLabel(value) {
  const raw = text(value);
  if (!raw) return '';
  return CONFIRMATION_STATUS_LABELS[raw] || raw;
}

/* ---------- 单元 / 有效期 / 候选分类 ---------- */

function conditionUnitsForAsset(asset) {
  return activeConditionUnitsForAsset(asset);
}

function unitIdOfMember(member) {
  if (!member || typeof member !== 'object') return '';
  if (member.isPart) return text(member.partId || member.tag || member.id);
  return text(member.assetId || member.tag || member.id);
}

/* member 既可来自 getMemberList（带 part/asset 引用，且 expandMemberParts 透传 conditionReview/recognition），
   也可是纯 fixture 对象；无 conditionReview 视为待确定，旧 recognizedMechanisms 不视为有效识别 */
function unitOfMember(member) {
  if (!member || typeof member !== 'object') return { unitId: '', unit: null, conditionReview: null, recognition: null };
  const source = member.isPart
    ? (member.part && typeof member.part === 'object' ? member.part : member)
    : (member.asset && typeof member.asset === 'object' ? member.asset : member);
  const fallback = member.isPart ? member : (member.asset || member);
  const review = source.conditionReview !== undefined
    ? source.conditionReview
    : (member.conditionReview !== undefined ? member.conditionReview : fallback.conditionReview);
  const recognition = source.recognition !== undefined
    ? source.recognition
    : (member.recognition !== undefined ? member.recognition : fallback.recognition);
  return {
    unitId: unitIdOfMember(member),
    unit: source,
    conditionReview: review && typeof review === 'object' ? review : null,
    recognition: recognition && typeof recognition === 'object' ? recognition : null
  };
}

function unitOf(unitOrAsset) {
  if (!unitOrAsset || typeof unitOrAsset !== 'object') return { conditionReview: null, recognition: null };
  if (unitOrAsset.unit && typeof unitOrAsset.unit === 'object' && unitOrAsset.conditionReview !== undefined) return unitOrAsset;
  return { conditionReview: unitOrAsset.conditionReview || null, recognition: unitOrAsset.recognition || null };
}

function isConditionConfirmed(unitOrAsset) {
  const { conditionReview } = unitOf(unitOrAsset);
  return Boolean(conditionReview && conditionReview.status === CONDITION_STATUS.CONFIRMED);
}

/* 唯一有效期口径：已确认 + recognition.mechanisms 数组 + 输入指纹与服务端保存的指纹一致 */
function validRecognitionOf(unitOrAsset) {
  const { conditionReview, recognition } = unitOf(unitOrAsset);
  if (!conditionReview || conditionReview.status !== CONDITION_STATUS.CONFIRMED) return null;
  if (!recognition || typeof recognition !== 'object') return null;
  if (recognition.archived === true || text(recognition.invalidatedAt)) return null;
  if (!Array.isArray(recognition.mechanisms)) return null;
  const reviewFp = text(conditionReview.inputFingerprint);
  const recFp = text(recognition.inputFingerprint);
  if (!reviewFp || !recFp || reviewFp !== recFp) return null;
  return recognition;
}

function isRecognitionValid(unitOrAsset) {
  return Boolean(validRecognitionOf(unitOrAsset));
}

function adjudicationFeedback(data, { code = '', name = '', status = '' } = {}) {
  const saved = `已人工核认 ${code}${name ? ` ${name}` : ''} 为「${status}（人工）」`;
  const auto = data && typeof data === 'object' && data.autoTask && typeof data.autoTask === 'object' ? data.autoTask : null;
  if (auto && auto.created === true && auto.taskId) {
    return { tone: 'ok', message: `${saved}；已自动生成待确认测厚任务 ${auto.taskId}` };
  }
  if (auto && auto.reason === 'no_loop') {
    return { tone: 'warn', message: `${saved}；已保存人工核认，但未自动生成测厚任务：未找到引用该设备的回路` };
  }
  if (auto && auto.reason === 'ambiguous_loop') {
    return { tone: 'warn', message: `${saved}；已保存人工核认，但未自动生成测厚任务：该设备被多个回路引用，无法确定目标回路` };
  }
  return { tone: 'ok', message: saved };
}

function candidateKind(item) {
  if (!item || typeof item !== 'object') return 'other';
  if (item.origin === 'manual') return 'manual';
  if (item.origin !== 'engine') return 'other';
  if (item.source === '人工' && item.status === '排除') return 'excluded';
  return 'candidate';
}

/* 档案主候选只读有效 recognition 中 origin=engine 且未被人工排除的项；人工排除 / 人工新增单列 */
function classifyRecognitionItems(items) {
  const candidates = [];
  const manualExcluded = [];
  const manualAdded = [];
  array(items).forEach(item => {
    if (!item || typeof item !== 'object') return;
    const kind = candidateKind(item);
    if (kind === 'candidate') candidates.push(item);
    else if (kind === 'excluded') manualExcluded.push(item);
    else if (kind === 'manual') manualAdded.push(item);
  });
  return { candidates, manualExcluded, manualAdded };
}

function candidateItemsFromRecognition(recognition) {
  const items = Array.isArray(recognition)
    ? recognition
    : (recognition && Array.isArray(recognition.mechanisms) ? recognition.mechanisms : []);
  return classifyRecognitionItems(items).candidates;
}

/* ---------- 草稿 / 校验（前端同 §5.1 规则，最终以后端为准） ---------- */

function draftFromValues(values, { partScope = false } = {}) {
  const source = values && typeof values === 'object' ? values : {};
  const draft = {};
  const fields = partScope ? PART_CONDITION_FIELDS : CONDITION_FIELDS;
  fields.forEach(field => {
    const raw = source[field.key];
    if (field.key === 'liningPresent') draft[field.key] = typeof raw === 'boolean' ? raw : null;
    else if (field.kind === 'boolean') draft[field.key] = typeof raw === 'boolean' ? raw : null;
    else if (field.kind === 'number') draft[field.key] = raw == null || raw === '' ? '' : String(raw);
    else draft[field.key] = raw == null ? '' : String(raw);
  });
  return draft;
}

function parseFiniteNumber(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

function parseBooleanChoice(raw) {
  if (raw === true || raw === 'true') return true;
  if (raw === false || raw === 'false') return false;
  return null;
}

function parseLiningChoice(raw) {
  if (raw === true || raw === 'true') return true;
  if (raw === false || raw === 'false') return false;
  return null;
}

/* 返回 {ok:true, values} 或 {ok:false, errors:[{field,message}], message} */
function validateConditionValues(raw, { partScope = false } = {}) {
  const input = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const errors = [];
  const values = {};
  CONDITION_FIELDS.forEach(field => {
    const value = input[field.key];
    if (value === undefined) {
      errors.push({ field: field.key, message: `${field.label}缺失，请填写/选择` });
      return;
    }
    if (field.kind === 'text') {
      if (typeof value !== 'string') {
        errors.push({ field: field.key, message: `${field.label}必须是文本` });
        return;
      }
      const trimmed = value.trim();
      if (!trimmed) {
        errors.push({ field: field.key, message: `${field.label}不能为空` });
        return;
      }
      values[field.key] = trimmed;
      return;
    }
    if (field.kind === 'boolean') {
      const bool = parseBooleanChoice(value);
      if (bool === null) {
        errors.push({ field: field.key, message: `请选择${field.label}：“是/否”为必选项` });
        return;
      }
      values[field.key] = bool;
      return;
    }
    if (field.key === 'operatingTemperatureC') {
      const temperature = parseTemperatureValue(value);
      if (temperature === null) {
        errors.push({
          field: field.key,
          message: `${field.label}必须是有限数值，或进/出两端值（如 420/355.28 或 进420/出355.28）${value === '' || value == null ? '（不能留空）' : ''}`
        });
        return;
      }
      values[field.key] = temperature;
      return;
    }
    const num = parseFiniteNumber(value);
    if (num === null) {
      errors.push({ field: field.key, message: `${field.label}必须是有限数值${value === '' || value == null ? '（不能留空）' : ''}` });
      return;
    }
    if (field.key === 'corrosionAllowanceMm' && num < 0) {
      errors.push({ field: field.key, message: '腐蚀裕量必须大于或等于 0' });
      return;
    }
    if (field.key === 'designLifeYears' && num <= 0) {
      errors.push({ field: field.key, message: '设计寿命必须大于 0' });
      return;
    }
    values[field.key] = num;
  });
  if (partScope) {
    const present = parseLiningChoice(input.liningPresent);
    if (present === null) {
      errors.push({ field: 'liningPresent', message: '请选择衬里：存在衬里或不存在衬里（待确定不能保存确认）' });
    } else if (present) {
      const rawMaterial = input.liningMaterial;
      if (typeof rawMaterial !== 'string' || !rawMaterial.trim()) {
        errors.push({ field: 'liningMaterial', message: '存在衬里时衬里材质不能为空' });
      } else {
        values.liningMaterial = rawMaterial.trim();
      }
      const rawThickness = input.liningThicknessMm;
      const thickness = parseFiniteNumber(rawThickness);
      if (thickness === null || thickness <= 0) {
        errors.push({ field: 'liningThicknessMm', message: '存在衬里时衬里厚度(mm)必须是大于 0 的有限数值' });
      } else {
        values.liningThicknessMm = thickness;
      }
      values.liningPresent = true;
    } else {
      const rawMaterial = input.liningMaterial;
      if (rawMaterial != null && rawMaterial !== '') {
        errors.push({ field: 'liningMaterial', message: '不存在衬里时衬里材质必须为空' });
      }
      const rawThickness = input.liningThicknessMm;
      if (rawThickness != null && rawThickness !== '') {
        errors.push({ field: 'liningThicknessMm', message: '不存在衬里时衬里厚度必须为空' });
      }
      values.liningPresent = false;
      values.liningMaterial = null;
      values.liningThicknessMm = null;
    }
  }
  if (errors.length) {
    return { ok: false, errors, message: errors.map(item => item.message).join('；') };
  }
  const ordered = {};
  const fieldKeys = partScope ? PART_CONDITION_FIELD_KEYS : CONDITION_FIELD_KEYS;
  fieldKeys.forEach(key => { ordered[key] = values[key]; });
  return { ok: true, values: ordered, errors: [] };
}

function sameCoreValue(left, right, key = '') {
  if (key === 'operatingTemperatureC') return sameTemperatureValue(left, right);
  if (typeof left === 'boolean' || typeof right === 'boolean') return left === right;
  if (typeof left === 'number' || typeof right === 'number') {
    const l = parseFiniteNumber(left);
    const r = parseFiniteNumber(right);
    return l !== null && r !== null && l === r;
  }
  return text(left) === text(right);
}

/* 识别输入是否变化：旧八项单元看六项核心；部件非 true 时与旧六项相同，true 时用有效衬里材质和角色。 */
function coreValuesChanged(before, after, { partScope = false } = {}) {
  const a = before && typeof before === 'object' ? before : {};
  const b = after && typeof after === 'object' ? after : {};
  if (partScope) {
    const aLined = a.liningPresent === true;
    const bLined = b.liningPresent === true;
    if (aLined !== bLined) return true;
    const aMaterial = aLined ? a.liningMaterial : a.material;
    const bMaterial = bLined ? b.liningMaterial : b.material;
    if (!sameCoreValue(aMaterial, bMaterial)) return true;
    return ['medium', 'operatingTemperatureC', 'operatingPressureMpa', 'insulated', 'pwht']
      .some(key => !sameCoreValue(a[key], b[key], key));
  }
  return CORE_CONDITION_KEYS.some(key => !sameCoreValue(a[key], b[key], key));
}

function valuesEqual(before, after, { partScope = false } = {}) {
  const a = before && typeof before === 'object' ? before : {};
  const b = after && typeof after === 'object' ? after : {};
  const keys = partScope ? PART_CONDITION_FIELD_KEYS : CONDITION_FIELD_KEYS;
  return keys.every(key => sameCoreValue(a[key], b[key], key));
}

/* ---------- 展示格式化 ---------- */

function formatConditionValue(fieldOrKey, value) {
  const field = typeof fieldOrKey === 'string'
    ? PART_CONDITION_FIELDS.find(item => item.key === fieldOrKey)
    : fieldOrKey;
  if (!field) return text(value) || '未确认';
  if (value == null || value === '') return '未确认';
  if (field.key === 'liningPresent') return value === true ? '存在衬里' : value === false ? '不存在衬里' : '未确认';
  if (field.kind === 'boolean') return value === true ? (field.key === 'pwht' ? '已做 PWHT' : '有保温') : (field.key === 'pwht' ? '未做 PWHT' : '无保温');
  if (field.key === 'operatingTemperatureC') {
    const shown = formatTemperatureDisplay(value);
    return shown ? `${shown} ${field.unit || ''}`.trim() : '未确认';
  }
  if (field.kind === 'number') {
    const num = parseFiniteNumber(value);
    if (num === null) return '未确认';
    const shown = Number.isInteger(num) ? String(num) : String(num);
    return field.unit ? `${shown} ${field.unit}` : shown;
  }
  return text(value) || '未确认';
}

function booleanChoiceLabel(fieldKey, value) {
  if (value === true) return fieldKey === 'pwht' ? '已做 PWHT' : '有保温';
  if (value === false) return fieldKey === 'pwht' ? '未做 PWHT' : '无保温';
  return '待确定';
}

/* API detail 可能是 string，也可能是 Pydantic 422 的 [{msg,loc,...}] 数组 */
function errorDetail(detail, fallback = '操作失败，请稍后重试') {
  if (typeof detail === 'string' && detail.trim()) return detail.trim();
  if (Array.isArray(detail)) {
    const parts = detail.map(item => {
      if (typeof item === 'string') return item;
      if (item && typeof item === 'object') {
        const msg = text(item.msg || item.message || item.detail);
        const loc = Array.isArray(item.loc) ? item.loc.filter(part => part !== 'body').join('.') : '';
        if (msg) return loc ? `${loc}：${msg}` : msg;
      }
      return '';
    }).filter(Boolean);
    if (parts.length) return parts.join('；');
  }
  if (detail && typeof detail === 'object') {
    const msg = text(detail.msg || detail.message || detail.detail);
    if (msg) return msg;
  }
  return fallback;
}

/* 任务单元解析（与后端 §5.3 同口径的前端只读镜像，用于任务 UI 的 CML 列表 / 目标单元） */
const LEGACY_SUFFIXES = ['顶部', '底部', '管程', '壳程', '管箱', '封头', '筒体', '入口', '出口'];

function resolveLegacyAssetId(token, assets = []) {
  const raw = text(token);
  if (!raw) return '';
  const list = array(assets);
  if (list.some(asset => asset && text(asset.id) === raw)) return raw;
  for (const suffix of LEGACY_SUFFIXES) {
    if (raw.length > suffix.length && raw.endsWith(suffix)) {
      const base = raw.slice(0, -suffix.length);
      if (list.some(asset => asset && text(asset.id) === base)) return base;
      return base;
    }
  }
  return raw;
}

function resolveConditionUnitIds(tokens, assets = [], options = {}) {
  const assetList = array(assets);
  const allowActiveSecondary = !options || options.allowActiveSecondary !== false;
  const activeSecondaryIds = new Set(
    assetList.flatMap(asset => conditionUnitsForAsset(asset))
      .filter(unit => unit.isSecondarySurface)
      .map(unit => unit.unitId)
  );
  const result = [];
  const seen = new Set();
  const push = id => {
    const value = text(id);
    if (value && !seen.has(value)) { seen.add(value); result.push(value); }
  };
  array(tokens).forEach(rawToken => {
    const token = text(rawToken);
    if (!token) return;
    let matched = false;
    assetList.forEach(asset => {
      if (!asset || typeof asset !== 'object') return;
      const parts = array(asset.parts);
      parts.forEach(part => {
        if (part && text(part.id) === token) { push(part.id); matched = true; }
      });
    });
    if (matched) return;
    if (allowActiveSecondary && activeSecondaryIds.has(token)) { push(token); return; }
    const exactAsset = assetList.find(asset => asset && text(asset.id) === token);
    if (exactAsset) {
      primaryUnitsForAsset(exactAsset).forEach(unit => push(unit.unitId));
      return;
    }
    const baseId = resolveLegacyAssetId(token, assetList);
    const asset = assetList.find(item => item && text(item.id) === baseId);
    if (!asset) return;
    const parts = array(asset.parts);
    const suffix = LEGACY_SUFFIXES.find(s => token.endsWith(s) && token.length > s.length) || '';
    if (!parts.length) {
      primaryUnitsForAsset(asset).forEach(unit => push(unit.unitId));
      return;
    }
    if (suffix === '管程') {
      const tubeParts = parts.filter(part => text(part.side) === 'tube');
      if (tubeParts.length) { tubeParts.forEach(part => push(conditionUnitId(asset, part))); return; }
    }
    if (suffix === '壳程') {
      const shellParts = parts.filter(part => text(part.side) === 'shell');
      if (shellParts.length) { shellParts.forEach(part => push(conditionUnitId(asset, part))); return; }
    }
    parts.forEach(part => push(conditionUnitId(asset, part)));
  });
  return result;
}

function taskConditionUnitIds(task, assets = []) {
  if (!task || typeof task !== 'object') return [];
  const explicit = array(task.conditionUnitIds).map(text).filter(Boolean);
  if (explicit.length) return explicit;
  const componentTags = array(task.componentTags).map(text).filter(Boolean);
  const assetIds = array(task.assetIds).map(text).filter(Boolean);
  if (componentTags.length) return resolveConditionUnitIds(componentTags, assets);
  // 旧 assetIds-only 路径只展开物理主面；即使这里混入 @outer，也不得把它当明确目标。
  return resolveConditionUnitIds(assetIds, assets, { allowActiveSecondary: false });
}

function findConditionUnit(assets = [], unitId) {
  const needle = text(unitId);
  if (!needle) return null;
  for (const asset of array(assets)) {
    if (!asset || typeof asset !== 'object') continue;
    const units = conditionUnitsForAsset(asset);
    const found = units.find(unit => unit.unitId === needle);
    if (found) return found;
  }
  return null;
}

/* 严格 CML 归属（§5.7 前端只读镜像）：conditionUnitId 优先且必须精确匹配现存单元；
   否则要求显式 assetId + unique partName/position/cmlName；无 parts 时仅管道/旧数据归属资产单元 */
function cmlOwnerUnitId(cml, assets = []) {
  if (!cml || typeof cml !== 'object') return '';
  const assetList = array(assets);
  const explicit = text(cml.conditionUnitId);
  if (explicit) {
    const exists = findConditionUnit(assetList, explicit);
    return exists && !exists.isSecondarySurface ? explicit : '';
  }
  const assetId = text(cml.assetId);
  if (!assetId) return '';
  const asset = assetList.find(item => item && text(item.id) === assetId);
  if (!asset) return '';
  const parts = array(asset.parts);
  if (!parts.length) {
    const units = conditionUnitsForAsset(asset);
    return units.length === 1 ? units[0].unitId : '';
  }
  const partName = text(cml.partName);
  const position = text(cml.position);
  const cmlName = text(cml.name);
  const matches = parts.filter(part => {
    if (!part) return false;
    if (partName && text(part.partName) === partName) return true;
    if (position && text(part.partName) === position) return true;
    if (cmlName && text(part.cmlName) === cmlName) return true;
    return false;
  });
  if (matches.length !== 1) return '';
  return conditionUnitId(asset, matches[0]);
}

function taskOwnerUnitIds(task, assets = []) {
  const unitIds = taskConditionUnitIds(task, assets);
  const owners = [];
  const seen = new Set();
  unitIds.forEach(unitId => {
    const unit = findConditionUnit(assets, unitId);
    if (!unit) return;
    const owner = unit.isSecondarySurface ? ownerPartId(unit.unit || unit.part) : unit.unitId;
    if (owner && !seen.has(owner)) { seen.add(owner); owners.push(owner); }
  });
  return owners;
}

function ownedCmlsForTask(task, assets = [], cmls = []) {
  const owners = new Set(taskOwnerUnitIds(task, assets));
  if (!owners.size) return [];
  return array(cmls).filter(cml => {
    if (!cml || typeof cml !== 'object') return false;
    const owner = cmlOwnerUnitId(cml, assets);
    return Boolean(owner) && owners.has(owner);
  });
}

function taskTargetSurfaceLabels(task, assets = []) {
  const assetList = array(assets);
  const activeUnits = assetList.flatMap(asset => conditionUnitsForAsset(asset));
  const storedUnits = assetList.flatMap(asset => storedSurfaceUnitsForAsset(asset));
  const activeById = new Map(activeUnits.map(unit => [unit.unitId, unit]));
  const storedById = new Map(storedUnits.map(unit => [unit.unitId, unit]));
  let ids = taskConditionUnitIds(task, assetList);
  if (!ids.length && task && typeof task === 'object') {
    const rawTokens = [...array(task.componentTags), ...array(task.conditionUnitIds)].map(text).filter(Boolean);
    ids = rawTokens.filter(id => storedById.has(id));
  }
  const labels = [];
  const seen = new Set();
  ids.forEach(id => {
    const active = activeById.get(id);
    const stored = storedById.get(id);
    let label = '';
    if (active) label = active.name;
    else if (stored && stored.isSecondarySurface) label = `${stored.name}（已停用）`;
    else if (stored) label = stored.name;
    else if (id.includes('@outer')) label = '未知接触面（历史任务目标）';
    else label = '未知核认单元';
    if (label && !seen.has(label)) { seen.add(label); labels.push(label); }
  });
  return labels;
}

export {
  MECHANISM_ADJUDICATION_OPTIONS,
  CONDITION_FIELDS,
  CONDITION_FIELD_KEYS,
  LINING_FIELDS,
  PART_CONDITION_FIELDS,
  PART_CONDITION_FIELD_KEYS,
  CORE_CONDITION_KEYS,
  CONDITION_STATUS,
  VERDICT_META,
  EVIDENCE_LEVEL_LABELS,
  CONFIRMATION_STATUS_LABELS,
  verdictMeta,
  evidenceLevelLabel,
  confirmationStatusLabel,
  conditionFieldsFor,
  effectiveConditionMaterial,
  sourceConflictView,
  multiMediumDecision,
  multiMediumClue,
  unitSurfaceLabel,
  surfaceUnitsForPart,
  storedSurfaceUnitsForAsset,
  primaryUnitsForAsset as primaryConditionUnitsForAsset,
  conditionUnitId,
  unitView,
  conditionUnitsForAsset,
  unitIdOfMember,
  unitOfMember,
  unitOf,
  isConditionConfirmed,
  validRecognitionOf,
  isRecognitionValid,
  adjudicationFeedback,
  candidateKind,
  classifyRecognitionItems,
  candidateItemsFromRecognition,
  draftFromValues,
  parseFiniteNumber,
  parseBooleanChoice,
  parseLiningChoice,
  validateConditionValues,
  coreValuesChanged,
  valuesEqual,
  formatConditionValue,
  booleanChoiceLabel,
  errorDetail,
  resolveLegacyAssetId,
  resolveConditionUnitIds,
  taskConditionUnitIds,
  taskOwnerUnitIds,
  taskTargetSurfaceLabels,
  findConditionUnit,
  cmlOwnerUnitId,
  ownedCmlsForTask
};
