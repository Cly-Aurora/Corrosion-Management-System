/* mechanism-archive —— 机理生命档案纯数据模型（无 DOM）：按部件读取有效 recognition、候选/排除/人工分类、年度列、本地搜索、任务分桶 */
import { resolveDetailCml } from './equipment-detail.js';
import { mechanismCodesForLabel, sameMechanism } from './mechanisms.js';
import { toFiniteNumber } from './parts.js';
import { surfaceUnitsForPart } from './contact-surfaces.js';
import {
  unitOfMember,
  validRecognitionOf,
  classifyRecognitionItems,
  CONDITION_STATUS
} from './condition-review.js';

/* 原型旧详情/部件工作台沿用的损伤形态与推荐检测手段映射；未登记的机理用中性 fallback，不编造评审数据 */
const DM_INFO = {
  'Cl-点蚀': { morphology: '局部减薄（点蚀）', method: '超声测厚 / 涡流' },
  CUI: { morphology: '保温层下腐蚀（壁厚损失）', method: '超声测厚 / 目视' },
  '高温H2S/H2腐蚀': { morphology: '高温硫化物腐蚀（壁厚损失）', method: '相控阵 / 超声测厚' }
};
const FALLBACK_INFO = { morphology: '腐蚀减薄（壁厚损失）', method: '超声测厚' };

function array(value) {
  return Array.isArray(value) ? value : [];
}

function asText(value) {
  return String(value == null ? '' : value).trim();
}

function mechanismInfo(name) {
  const raw = asText(name);
  return DM_INFO[raw] || DM_INFO[Object.keys(DM_INFO).find(key => key.toLowerCase() === raw.toLowerCase())] || FALLBACK_INFO;
}

function parseYear(value) {
  const text = asText(value);
  if (!text) return null;
  const matched = text.match(/(19|20)\d{2}/);
  return matched ? Number(matched[0]) : null;
}

function cmlSummary(cml) {
  if (!cml) return null;
  const charTk = toFiniteNumber(cml.charTk);
  const renewal = toFiniteNumber(cml.renewal);
  return {
    name: asText(cml.name),
    charTk,
    renewal,
    /* lastDate 仅用于年度列的台账参考年份，不代表最近实测日期 */
    lastDate: asText(cml.lastDate)
  };
}

/* 把一条有效识别 item 转成档案行（保留原始证据字段，供评审弹窗只读透传） */
function archiveRow(item, catalogList, aliasMap) {
  const name = asText(item.name);
  if (!name) return null;
  const info = mechanismInfo(name);
  const codes = mechanismCodesForLabel(name, catalogList, aliasMap).map(asText).filter(Boolean);
  return {
    ...item,
    name,
    codes: codes.length ? codes : (Array.isArray(item.codes) ? item.codes.map(asText).filter(Boolean) : []),
    morphology: asText(item.morphology) || info.morphology,
    method: asText(item.recommendedNdt || item.method) || info.method
  };
}

function auxRow(item, catalogList, aliasMap) {
  const row = archiveRow(item || {}, catalogList, aliasMap);
  if (!row) return null;
  return {
    ...row,
    status: asText(item.status),
    source: asText(item.source),
    origin: asText(item.origin),
    reason: asText(item.reason),
    code: asText(item.code || row.code || row.codes[0] || '')
  };
}

function buildArchiveModel({
  equipment = {},
  members = [],
  cmls = [],
  catalog = [],
  aliases = {},
  currentYear
} = {}) {
  const e = equipment && typeof equipment === 'object' ? equipment : {};
  const memberList = array(members);
  const cmlList = array(cmls);
  const catalogList = array(catalog);
  const aliasMap = aliases && typeof aliases === 'object' ? aliases : {};
  const injectedYear = toFiniteNumber(currentYear);
  const thisYear = injectedYear != null && Number.isInteger(injectedYear) ? injectedYear : new Date().getFullYear();

  const groups = [];
  const uniqueMechanisms = [];
  const years = new Set([thisYear]);
  let rowsCount = 0;
  let manualExcludedCount = 0;
  let manualAddedCount = 0;
  let pendingUnits = 0;
  let unrecognizedUnits = 0;
  let recognizedUnits = 0;

  const expandedMembers = memberList.flatMap(member => {
    if (!member || typeof member !== 'object' || !member.isPart || !member.part || !member.asset) return [member];
    const views = surfaceUnitsForPart(member.asset, member.part);
    if (views.length <= 1) return [member];
    return views.map(view => ({
      ...member,
      unitId: view.unitId,
      tag: view.unitId,
      partId: view.physicalPartId || member.partId,
      part: view.unit || member.part,
      conditionReview: view.conditionReview,
      recognition: view.recognition,
      displayPartName: view.isSecondarySurface ? view.name : `${asText(member.partName || view.partName)} · ${view.name}`,
      surfaceLabel: view.surfaceLabel,
      surfaceKey: view.surfaceKey,
      isSecondarySurface: view.isSecondarySurface,
      physicalPartId: view.physicalPartId
    }));
  });
  expandedMembers.forEach((member, index) => {
    if (!member || typeof member !== 'object') return;
    // 档案桶的全局身份是物理核认单元 unitId(=partId)；局部范围 tag 可带 @tube/@shell，不能作任务匹配键。
    const unitId = asText(
      member.unitId
      || member.partId
      || (member.isPart && member.part && member.part.id)
      || member.partTag
      || member.tag
      || member.id
    ) || `part-${index + 1}`;
    const partTag = unitId;
    const partName = asText(member.displayPartName || member.partName || member.tag) || '—';
    const { conditionReview, recognition } = unitOfMember(member);
    const confirmed = Boolean(conditionReview && conditionReview.status === CONDITION_STATUS.CONFIRMED);
    const validRecognition = validRecognitionOf({ conditionReview, recognition });
    const classified = validRecognition
      ? classifyRecognitionItems(validRecognition.mechanisms)
      : { candidates: [], manualExcluded: [], manualAdded: [] };
    const reviewValues = conditionReview && conditionReview.values && typeof conditionReview.values === 'object'
      ? conditionReview.values : {};
    const material = asText(reviewValues.material || member.material || (member.asset && member.asset.material));

    const cml = resolveDetailCml(member, cmlList);
    const cmlInfo = cmlSummary(cml);
    const cmlYear = cmlInfo ? parseYear(cmlInfo.lastDate) : null;
    if (cmlYear != null) years.add(cmlYear);

    const seenCandidateNames = new Set();
    const mechanisms = classified.candidates
      .map(item => archiveRow(item, catalogList, aliasMap))
      .filter(item => {
        if (!item) return false;
        const dedupeKey = item.name.toLowerCase();
        if (seenCandidateNames.has(dedupeKey)) return false;
        seenCandidateNames.add(dedupeKey);
        return true;
      });
    const manualExcluded = classified.manualExcluded
      .map(item => auxRow(item, catalogList, aliasMap))
      .filter(Boolean);
    const manualAdded = classified.manualAdded
      .map(item => auxRow(item, catalogList, aliasMap))
      .filter(Boolean);

    mechanisms.forEach(item => {
      if (!uniqueMechanisms.some(existing => sameMechanism(existing, item.name, catalogList, aliasMap))) {
        uniqueMechanisms.push(item.name);
      }
    });
    rowsCount += mechanisms.length;
    manualExcludedCount += manualExcluded.length;
    manualAddedCount += manualAdded.length;

    let state;
    if (!confirmed) { state = 'pending'; pendingUnits += 1; }
    else if (!validRecognition) { state = 'confirmed-unrecognized'; unrecognizedUnits += 1; }
    else {
      recognizedUnits += 1;
      state = mechanisms.length ? 'candidates' : 'no-candidates';
    }

    const group = {
      key: partTag,
      partTag,
      unitId,
      partName,
      physicalPartName: asText(member.partName),
      physicalPartId: asText(member.physicalPartId || member.partId || unitId),
      surfaceLabel: asText(member.surfaceLabel),
      isSecondarySurface: member.isSecondarySurface === true,
      material,
      assetId: asText(member.assetId || e.id),
      cml: cmlInfo,
      conditionReview: conditionReview || null,
      reviewStatus: confirmed ? CONDITION_STATUS.CONFIRMED : CONDITION_STATUS.PENDING,
      recognitionValid: Boolean(validRecognition),
      recognitionGeneratedAt: validRecognition ? asText(validRecognition.generatedAt) : '',
      recognitionBasisRevision: validRecognition ? validRecognition.basisRevision : null,
      state,
      mechanisms,
      manualExcluded,
      manualAdded
    };
    groups.push(group);
  });

  const lastInspectionYear = parseYear(e.lastInspection);
  if (lastInspectionYear != null) years.add(lastInspectionYear);

  return {
    groups,
    yearColumns: Array.from(years).sort((a, b) => a - b),
    mechanismCount: uniqueMechanisms.length,
    rowsCount,
    manualExcludedCount,
    manualAddedCount,
    pendingUnits,
    unrecognizedUnits,
    recognizedUnits,
    unitsCount: groups.length
  };
}

function cloneRow(item) {
  return {
    ...item,
    codes: Array.isArray(item.codes) ? item.codes.slice() : [],
    matchedTriggers: Array.isArray(item.matchedTriggers) ? item.matchedTriggers.slice() : item.matchedTriggers,
    contradictions: Array.isArray(item.contradictions) ? item.contradictions.slice() : item.contradictions,
    missingChecks: Array.isArray(item.missingChecks) ? item.missingChecks.slice() : item.missingChecks,
    factorMatrix: Array.isArray(item.factorMatrix) ? item.factorMatrix.map(cell => (cell && typeof cell === 'object' ? { ...cell } : cell)) : item.factorMatrix
  };
}

function cloneGroups(groups) {
  return array(groups).filter(group => group && typeof group === 'object').map(group => ({
    ...group,
    cml: group.cml && typeof group.cml === 'object' ? { ...group.cml } : group.cml,
    mechanisms: array(group.mechanisms).filter(item => item && typeof item === 'object').map(cloneRow),
    manualExcluded: array(group.manualExcluded).filter(item => item && typeof item === 'object').map(cloneRow),
    manualAdded: array(group.manualAdded).filter(item => item && typeof item === 'object').map(cloneRow)
  }));
}

function rowHaystack(group, mechanism) {
  const groupText = [group.key, group.partTag, group.partName, group.material].map(asText).join(' ');
  const codes = Array.isArray(mechanism.codes) ? mechanism.codes.map(asText).join(' ') : asText(mechanism.codes);
  const mechanismText = [mechanism.name, mechanism.code, codes, mechanism.morphology, mechanism.method, mechanism.status, mechanism.source, mechanism.reason, mechanism.decidedBy].map(asText).join(' ');
  return `${groupText} ${mechanismText}`.toLowerCase();
}

function filterArchiveGroups(groups, query) {
  const cloned = cloneGroups(groups);
  const terms = asText(query).toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return cloned;
  return cloned
    .map(group => {
      const mechanisms = group.mechanisms.filter(mechanism => {
        const hay = rowHaystack(group, mechanism);
        return terms.every(term => hay.includes(term));
      });
      const auxMatch = item => {
        const hay = rowHaystack(group, item);
        return terms.every(term => hay.includes(term));
      };
      return {
        ...group,
        mechanisms,
        manualExcluded: group.manualExcluded.filter(auxMatch),
        manualAdded: group.manualAdded.filter(auxMatch)
      };
    })
    .filter(group => group.mechanisms.length > 0 || group.manualExcluded.length > 0 || group.manualAdded.length > 0);
}

function findArchiveMechanism(groups, partTag, mechanismName) {
  const tag = asText(partTag);
  const name = asText(mechanismName);
  if (!tag || !name) return null;
  const group = array(groups).find(item => item && (item.partTag === tag || item.key === tag));
  if (!group) return null;
  for (const bucket of ['mechanisms', 'manualExcluded', 'manualAdded']) {
    const mechanism = array(group[bucket]).find(item => item && asText(item.name) === name);
    if (mechanism) return { group, mechanism, bucket };
  }
  return null;
}

function tasksForArchiveMechanism({ tasks = [], equipmentId, group, mechanism, catalog = [], aliases = {} } = {}) {
  const buckets = { pending: [], active: [], history: [] };
  const targetName = asText(mechanism && mechanism.name);
  if (!targetName) return buckets;
  const tag = asText(group && (group.unitId || group.partTag || group.key));
  const assetId = asText(equipmentId || (group && group.assetId));
  const catalogList = array(catalog);
  const aliasMap = aliases && typeof aliases === 'object' ? aliases : {};

  array(tasks).forEach(task => {
    if (!task || typeof task !== 'object') return;
    if (task.status === '已驳回') return;
    if (!sameMechanism(task.dm, targetName, catalogList, aliasMap)) return;

    const conditionUnitIds = array(task.conditionUnitIds).map(asText).filter(Boolean);
    const componentTags = array(task.componentTags).map(asText).filter(Boolean);
    const assetIds = array(task.assetIds).map(asText).filter(Boolean);
    let belongs = false;
    if (conditionUnitIds.length) belongs = Boolean(tag && conditionUnitIds.includes(tag));
    else if (tag && componentTags.includes(tag)) belongs = true;
    else if (componentTags.length) belongs = false;
    else belongs = Boolean(assetId && assetIds.includes(assetId) && !(group && group.isSecondarySurface));
    if (!belongs) return;

    if (task.status === '待确认') buckets.pending.push(task);
    else if (task.status === '在期' || task.status === '超期') buckets.active.push(task);
    else if (task.status === '已闭环') buckets.history.push(task);
  });

  return buckets;
}

export {
  buildArchiveModel,
  filterArchiveGroups,
  findArchiveMechanism,
  tasksForArchiveMechanism
};
