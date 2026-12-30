/* equipment-detail —— 设备详情页的纯数据派生（无 DOM，可供排布视图与单测复用） */
import { cmlForMemberIn, isEffectiveMechanism } from './parts.js';
import { sameMechanism } from './mechanisms.js';
import { unitOfMember, validRecognitionOf, classifyRecognitionItems } from './condition-review.js';
import { isIsoCalendarDate, THICKNESS_SOURCE_OPTIONS } from './task-state.js';

const DETAIL_TABS = [
  { id: 'risk', label: '风险评估', icon: 'shield' },
  { id: 'archive', label: '机理生命档案', icon: 'archive' },
  { id: 'thickness', label: '测厚与检验', icon: 'layers' },
  { id: 'iow', label: '工艺 IOW', icon: 'activity' },
  { id: 'lifecycle', label: '技术档案', icon: 'history' }
];

const DETAIL_TAB_IDS = DETAIL_TABS.map(tab => tab.id);

function normalizeDetailTab(value) {
  if (value === 'components') return 'archive';
  if (value === 'workpack') return 'thickness';
  return DETAIL_TAB_IDS.includes(value) ? value : 'risk';
}

function cmlCoreName(name) {
  return String(name || '').trim().replace(/^CML-/i, '').replace(/-\d+$/, '');
}

function mentionsWholeAssetId(text, assetId) {
  const hay = String(text || '');
  const needle = String(assetId || '').trim();
  if (!hay || !needle) return false;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^A-Za-z0-9_-])${escaped}(?=$|[^A-Za-z0-9_-])`).test(hay);
}

function resolveDetailCml(member, cmls = []) {
  const list = Array.isArray(cmls) ? cmls : [];
  if (!member) return null;
  if (member.isPart) return cmlForMemberIn(list, member);
  const explicitName = String(member.cmlName || '').trim();
  if (explicitName) return list.find(cml => cml && cml.name === explicitName) || null;
  const assetId = String(member.assetId || member.tag || '').trim();
  if (!assetId) return null;
  return list.find(cml => {
    if (!cml) return false;
    if (String(cml.assetId || '').trim() === assetId) return true;
    if (String(cml.name || '').trim() === assetId || cmlCoreName(cml.name) === assetId) return true;
    return mentionsWholeAssetId(cml.desc, assetId);
  }) || null;
}

function collectRelatedCmls(members = [], cmls = []) {
  const list = Array.isArray(cmls) ? cmls : [];
  const seen = new Set();
  const result = [];
  (Array.isArray(members) ? members : []).forEach(member => {
    const cml = resolveDetailCml(member, list);
    if (cml && !seen.has(cml)) {
      seen.add(cml);
      result.push(cml);
    }
  });
  return result;
}

function summarizeMechanisms(members = [], tasks = [], catalog = [], aliases = {}) {
  const activeTasks = (Array.isArray(tasks) ? tasks : []).filter(task => task && task.status !== '已驳回');
  const names = [];
  const add = raw => {
    const name = String(raw == null ? '' : raw).trim();
    if (!name) return;
    if (!names.some(existing => sameMechanism(existing, name, catalog, aliases))) names.push(name);
  };
  /* 只信任版本绑定的有效 recognition：已确认工况 + 指纹一致；旧台账 mechs / 未绑定列表不计入 */
  (Array.isArray(members) ? members : []).forEach(member => {
    if (!member) return;
    const { conditionReview, recognition } = unitOfMember(member);
    const valid = validRecognitionOf({ conditionReview, recognition });
    if (!valid) return;
    classifyRecognitionItems(valid.mechanisms)
      .candidates
      .forEach(item => { if (isEffectiveMechanism(item)) add(item.name); });
  });
  const rows = names.map(name => {
    const matched = activeTasks.filter(task => sameMechanism(task.dm, name, catalog, aliases));
    return { name, taskCount: matched.length, covered: matched.length > 0 };
  });
  return { names, rows, uncovered: rows.filter(row => !row.covered).map(row => row.name) };
}

function buildDetailModel({
  equipment = {},
  members = [],
  cmls = [],
  tasks = [],
  catalog = [],
  aliases = {}
} = {}) {
  const memberList = Array.isArray(members) ? members : [];
  const cmlList = Array.isArray(cmls) ? cmls : [];
  const taskList = Array.isArray(tasks) ? tasks : [];
  const activeTasks = (Array.isArray(tasks) ? tasks : [])
    .filter(task => task && task.status !== '已驳回');
  const relatedCmls = collectRelatedCmls(memberList, cmlList);
  const sourceSet = new Set(THICKNESS_SOURCE_OPTIONS);
  const measuredCmlNames = new Set();
  taskList.forEach(task => {
    if (!task || typeof task !== 'object' || !Array.isArray(task.returns)) return;
    task.returns.forEach(record => {
      if (!record || typeof record !== 'object') return;
      const source = String(record.thicknessSource == null ? '' : record.thicknessSource).trim();
      if (!sourceSet.has(source)) return;
      const cmlName = String(record.cmlName == null ? '' : record.cmlName).trim();
      if (!cmlName) return;
      if (!isIsoCalendarDate(record.doneDate)) return;
      const raw = record.measuredThickness;
      if (raw == null || raw === '') return;
      const value = Number(raw);
      if (!Number.isFinite(value) || value <= 0) return;
      measuredCmlNames.add(cmlName);
    });
  });
  const unmeasuredCmls = relatedCmls.filter(cml => cml && !measuredCmlNames.has(String(cml.name == null ? '' : cml.name).trim()));
  const unmeasuredCount = unmeasuredCmls.length;
  const openTasks = activeTasks.filter(task => ['待确认', '在期', '超期'].includes(task.status));
  const nextInspection = openTasks
    .slice()
    .sort((a, b) => {
      const da = String(a.dueDate || '9999-12-31');
      const db = String(b.dueDate || '9999-12-31');
      return da.localeCompare(db);
    })[0] || null;
  const gaps = {
    unmeasured: unmeasuredCount > 0,
    unmeasuredCount,
    unmeasuredCmls,
    ledgerRiskOnly: Boolean(equipment && equipment.riskEval) && !(equipment && equipment.rbiAssessed)
  };
  gaps.count = (gaps.unmeasured ? 1 : 0) + (gaps.ledgerRiskOnly ? 1 : 0);
  return {
    mechanisms: summarizeMechanisms(memberList, activeTasks, catalog, aliases),
    pendingCount: openTasks.length,
    nextInspection,
    gaps,
    cmls: relatedCmls,
    tasks: activeTasks
  };
}

export {
  DETAIL_TABS,
  DETAIL_TAB_IDS,
  normalizeDetailTab,
  resolveDetailCml,
  summarizeMechanisms,
  buildDetailModel
};
