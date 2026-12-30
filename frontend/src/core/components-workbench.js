/* components-workbench —— 模块 5「部件台账与核认排查台」纯数据引擎（无 DOM） */
import { getScopedLoops } from './corrosion-alerts.js';
import {
  activeConditionUnitsForAsset,
  eligiblePart,
  multiMediumDecision,
  multiMediumClue
} from './contact-surfaces.js';
import {
  isConditionConfirmed,
  validRecognitionOf,
  effectiveConditionMaterial,
  sourceConflictView
} from './condition-review.js';
import { isEffectiveMechanism, cmlForMemberIn, toFiniteNumber } from './parts.js';
import { sameMechanism } from './mechanisms.js';
import { deriveCoverageStatus } from './tasks.js';

const PRIMARY_SURFACE_LABELS = Object.freeze({
  '列管': '管内壁 · 管程',
  '筒体': '筒体内壁 · 设备介质',
  '封头': '封头内壁 · 设备介质'
});

const SECONDARY_SURFACE_LABELS = Object.freeze({
  '列管': '管外壁 · 壳程',
  '筒体': '筒体外壁（夹套覆盖段）· 夹套介质',
  '封头': '封头外壁（夹套覆盖段）· 夹套介质'
});

const STAGE_ORDER = Object.freeze({ cond: 0, rec: 1, mech: 2, done: 3 });

function text(value) {
  return String(value == null ? '' : value).trim();
}

function array(value) {
  return Array.isArray(value) ? value : [];
}

function isPendingEngineMech(item) {
  return Boolean(
    item
    && typeof item === 'object'
    && item.origin === 'engine'
    && item.source === '推荐'
    && (item.status === '疑似' || item.status === '潜在')
  );
}

function computeMissingConditionFields(vals, isPart, confirmed) {
  if (confirmed) return [];
  const v = vals && typeof vals === 'object' ? vals : {};
  const missing = [];
  if (!text(v.material)) missing.push('材质');
  if (!text(v.medium)) missing.push('介质');
  if (v.operatingTemperatureC == null || text(v.operatingTemperatureC) === '') missing.push('操作温度');
  if (v.operatingPressureMpa == null || text(v.operatingPressureMpa) === '') missing.push('操作压力');
  if (typeof v.insulated !== 'boolean') missing.push('保温');
  if (typeof v.pwht !== 'boolean') missing.push('PWHT');
  if (v.corrosionAllowanceMm == null || text(v.corrosionAllowanceMm) === '') missing.push('腐蚀裕量');
  if (v.designLifeYears == null || text(v.designLifeYears) === '') missing.push('设计寿命');
  if (isPart && typeof v.liningPresent !== 'boolean') missing.push('衬里');
  return missing;
}

function assetsForLoops(equipment, loops, isAll) {
  const list = array(equipment).filter(Boolean);
  if (isAll) return list;
  const loopIds = new Set(array(loops).map(lp => text(lp && lp.id)).filter(Boolean));
  const memberIds = new Set();
  array(loops).forEach(lp => {
    array(lp && lp.members).forEach(m => {
      if (!m || typeof m !== 'object') return;
      const aid = text(m.assetId);
      const tag = text(m.tag);
      if (aid) memberIds.add(aid);
      if (tag) memberIds.add(tag);
    });
  });
  return list.filter(eq => {
    const id = text(eq.id);
    if (id && memberIds.has(id)) return true;
    if (Array.isArray(eq.loopIds) && eq.loopIds.some(lid => loopIds.has(text(lid)))) return true;
    if (eq.loopId && loopIds.has(text(eq.loopId))) return true;
    return false;
  });
}

function resolveLoopId(asset, loops) {
  if (!asset || typeof asset !== 'object') return '';
  if (asset.loopId) return text(asset.loopId);
  if (Array.isArray(asset.loopIds) && asset.loopIds.length) return text(asset.loopIds[0]);
  const aid = text(asset.id);
  const hit = array(loops).find(lp =>
    lp && array(lp.members).some(m => m && (text(m.assetId) === aid || text(m.tag) === aid))
  );
  return hit ? text(hit.id) : '';
}

function safeCmlSummary(cmls, unit, ownerPart) {
  const list = array(cmls);
  if (!list.length) return null;
  const proxy = unit.isPart
    ? {
        isPart: true,
        assetId: unit.assetId,
        partName: text(ownerPart && ownerPart.partName) || unit.partName,
        cmlName: text(ownerPart && ownerPart.cmlName),
        tag: text(ownerPart && ownerPart.id) || unit.unitId,
        asset: unit.asset
      }
    : {
        isPart: false,
        assetId: unit.assetId,
        tag: unit.unitId,
        asset: unit.asset
      };
  const found = cmlForMemberIn(list, proxy);
  if (!found || !text(found.name)) return null;
  if (!unit.isPart) {
    const shortId = unit.assetId
      .replace(/^(450|600|400|200)-/, '')
      .replace(/-C5B-H80$|-C3B-H$|-C1C-H$/, '');
    const matchText = `${text(found.name)} ${text(found.desc)}`;
    const matched = text(found.assetId) === unit.assetId
      || matchText.includes(unit.assetId)
      || (shortId && matchText.includes(shortId));
    if (!matched) return null;
  }
  // 严格不透传台账 lastValue / maxCr
  return {
    name: text(found.name),
    charTk: toFiniteNumber(found.charTk),
    renewal: toFiniteNumber(found.renewal),
    desc: text(found.desc),
    position: text(found.position)
  };
}

function matchTasksForUnit(unit, activeTasks, mechNames, catalog, aliases) {
  const unitId = text(unit.unitId);
  const byId = new Map();
  activeTasks.forEach(t => {
    if (!t || typeof t !== 'object' || t.status === '已驳回') return;
    const exactUnit = (unitId && array(t.conditionUnitIds).includes(unitId))
      || (unitId && array(t.componentTags).includes(unitId));
    if (exactUnit) byId.set(t.id, t);
  });
  if (unit.isSecondarySurface) return Array.from(byId.values());

  const legacyTasks = activeTasks.filter(t =>
    t && t.status !== '已驳回' && (!Array.isArray(t.conditionUnitIds) || !t.conditionUnitIds.length)
  );
  const legacyDirect = legacyTasks.filter(t =>
    (unitId && array(t.componentTags).includes(unitId))
    || (unit.assetId && array(t.assetIds).includes(unit.assetId))
  );
  const legacyPool = legacyDirect.length ? legacyDirect : legacyTasks;
  legacyPool.forEach(t => {
    if (mechNames.some(dm => sameMechanism(t.dm, dm, catalog, aliases))) {
      if (!byId.has(t.id)) byId.set(t.id, t);
    }
  });
  return Array.from(byId.values());
}

function coverageMeta(effectiveMechs, linkedTasks, catalog, aliases) {
  if (!effectiveMechs.length) return { label: '—', tone: 'grey', uncoveredCount: 0 };
  const matchedAll = [];
  const seen = new Set();
  let uncoveredCount = 0;
  effectiveMechs.forEach(m => {
    const hits = linkedTasks.filter(t =>
      sameMechanism(t.dm, m.name, catalog, aliases)
      || (m.code && sameMechanism(t.dm, m.code, catalog, aliases))
    );
    if (!hits.length) uncoveredCount += 1;
    hits.forEach(t => {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        matchedAll.push(t);
      }
    });
  });
  if (uncoveredCount > 0) return { label: '未覆盖', tone: 'red', uncoveredCount };
  const st = deriveCoverageStatus(matchedAll);
  const tone = st === '超期' || st === '未覆盖'
    ? 'red'
    : st === '待确认'
      ? 'amber'
      : st === '在期'
        ? 'green'
        : st === '已闭环'
          ? 'blue'
          : 'grey';
  return { label: st, tone, uncoveredCount: 0 };
}

function unitSearchBlob(u) {
  const v = u.vals || {};
  const mStr = array(u.mechs).map(m => `${text(m.code)} ${text(m.name)} ${text(m.status)}`).join(' ');
  const missStr = array(u.missingFields).join(' ');
  return [
    u.unitId, u.assetId, u.assetName, u.partName, u.surfLabel, u.loopId,
    v.material, v.liningMaterial, v.medium, u.cml ? u.cml.name : '',
    mStr, missStr
  ].map(text).join(' ').toLowerCase();
}

function buildComponentUnits({
  equipment = [],
  loopDataMap = {},
  loopLedger = null,
  cmls = [],
  tasks = [],
  catalog = [],
  aliases = {},
  scope = 'ALL'
} = {}) {
  const { allLoops, loops, scope: resolvedScope, isAll } = getScopedLoops(loopDataMap, loopLedger, scope);
  const assets = assetsForLoops(equipment, loops, isAll);
  const activeTasks = array(tasks).filter(t => t && t.status !== '已驳回');
  const units = [];

  assets.forEach(asset => {
    const loopId = resolveLoopId(asset, allLoops);
    const parts = array(asset.parts).filter(p => p && typeof p === 'object');
    activeConditionUnitsForAsset(asset).forEach(view => {
      const ownerId = view.isPart ? (text(view.physicalPartId) || text(view.unitId)) : '';
      const ownerPart = view.isPart && parts.length
        ? (parts.find(p => text(p.id) === ownerId) || view.part || null)
        : null;
      const eligibleMulti = Boolean(view.isPart && ownerPart && eligiblePart(ownerPart));
      const multiDecision = eligibleMulti ? multiMediumDecision(ownerPart) : null;
      const multiClue = eligibleMulti ? multiMediumClue(ownerPart, asset) : null;
      const multiBlocked = Boolean(eligibleMulti && multiDecision === null);

      const cr = view.conditionReview && typeof view.conditionReview === 'object' ? view.conditionReview : null;
      const vals = cr && cr.values && typeof cr.values === 'object' ? cr.values : {};
      const sourceText = cr && cr.sourceText && typeof cr.sourceText === 'object' ? cr.sourceText : {};
      const confirmed = isConditionConfirmed(view);
      const validRec = validRecognitionOf(view);
      const mechs = validRec && Array.isArray(validRec.mechanisms) ? validRec.mechanisms : [];
      const effectiveMechs = mechs.filter(isEffectiveMechanism);
      const pendingMechs = mechs.filter(isPendingEngineMech);
      const excludedMechs = mechs.filter(m => m && m.status === '排除');
      const manualPotentialMechs = mechs.filter(m => m && m.source === '人工' && m.status === '潜在');

      const mechNames = Array.from(new Set(
        [...mechs.map(m => text(m && m.name)), ...array(ownerPart && ownerPart.mechs).map(text)].filter(Boolean)
      ));
      const linkedTasks = matchTasksForUnit(view, activeTasks, mechNames, catalog, aliases);
      const coverage = coverageMeta(effectiveMechs, linkedTasks, catalog, aliases);
      const sourceConflict = sourceConflictView(view);
      const missingFields = computeMissingConditionFields(vals, view.isPart, confirmed);
      const effMat = effectiveConditionMaterial(vals);
      const partName = view.isPart ? (text(view.partName) || text(ownerPart && ownerPart.partName) || '部件') : '工艺管道';
      const surfLabel = view.isSecondarySurface
        ? (text(view.surfaceLabel) || SECONDARY_SURFACE_LABELS[partName] || partName)
        : (multiDecision === true ? (text(view.surfaceLabel) || PRIMARY_SURFACE_LABELS[partName] || partName) : '');
      const cml = safeCmlSummary(cmls, view, ownerPart);

      let stage = 'done';
      if (!confirmed || multiBlocked) stage = 'cond';
      else if (!validRec) stage = 'rec';
      else if (pendingMechs.length > 0) stage = 'mech';

      const needsTriage = stage !== 'done' || sourceConflict.hasConflict;

      units.push({
        unitId: view.unitId,
        assetId: view.assetId,
        assetName: text(asset.short || asset.name || view.assetId),
        isPipe: Boolean(asset.isPipe),
        isPart: Boolean(view.isPart),
        isSecondarySurface: Boolean(view.isSecondarySurface),
        physicalPartId: ownerId,
        partName,
        surfLabel,
        loopId,
        ownerPart,
        asset,
        unit: view.unit,
        conditionReview: cr,
        recognition: validRec,
        rawRecognition: view.recognition || null,
        vals,
        sourceText,
        effectiveMaterial: effMat,
        confirmed,
        eligibleMulti,
        multiDecision,
        multiClue,
        multiBlocked,
        sourceConflict,
        missingFields,
        mechs,
        effectiveMechs,
        pendingMechs,
        excludedMechs,
        manualPotentialMechs,
        uncoveredEffCount: coverage.uncoveredCount,
        coverage,
        cml,
        linkedTasks,
        stage,
        needsTriage,
        view
      });
    });
  });

  return { allLoops, loops, scope: resolvedScope, isAll, units };
}

function computeComponentMetrics(units) {
  const list = array(units);
  let vesselCount = 0;
  let pipeCount = 0;
  let secCount = 0;
  let condPending = 0;
  let condPendingVessel = 0;
  let condPendingPipe = 0;
  let recPendingUnits = 0;
  let mechPendingCount = 0;
  let mechPendingUnits = 0;
  let conflictCount = 0;
  let effCount = 0;
  let effUncovered = 0;
  let effTasksPending = 0;
  let triageTotal = 0;

  list.forEach(u => {
    if (u.isPipe) pipeCount += 1;
    else vesselCount += 1;
    if (u.isSecondarySurface) secCount += 1;
    if (u.stage === 'cond') {
      condPending += 1;
      if (u.isPipe) condPendingPipe += 1;
      else condPendingVessel += 1;
    } else if (u.stage === 'rec') {
      recPendingUnits += 1;
    }
    if (u.pendingMechs.length > 0) {
      mechPendingUnits += 1;
      mechPendingCount += u.pendingMechs.length;
    }
    if (u.sourceConflict && u.sourceConflict.hasConflict) conflictCount += 1;
    effCount += u.effectiveMechs.length;
    effUncovered += u.uncoveredEffCount;
    effTasksPending += u.linkedTasks.filter(t => t.status === '待确认').length;
    if (u.needsTriage) triageTotal += 1;
  });

  return {
    total: list.length,
    vesselCount,
    pipeCount,
    secCount,
    condPending,
    condPendingVessel,
    condPendingPipe,
    recPendingUnits,
    mechPendingCount,
    mechPendingUnits,
    conflictCount,
    effCount,
    effUncovered,
    effTasksPending,
    triageTotal
  };
}

function filterTriageUnits(units, { stageFilter = 'all', kind = 'ALL', query = '' } = {}) {
  const q = text(query).toLowerCase();
  return array(units).filter(u => {
    if (!u.needsTriage) return false;
    if (stageFilter === 'conflict') {
      if (!u.sourceConflict || !u.sourceConflict.hasConflict) return false;
    } else if (stageFilter !== 'all' && u.stage !== stageFilter) {
      return false;
    }
    if (kind === 'vessel' && u.isPipe) return false;
    if (kind === 'pipe' && !u.isPipe) return false;
    if (q && !unitSearchBlob(u).includes(q)) return false;
    return true;
  }).sort((a, b) => {
    const orderDiff = (STAGE_ORDER[a.stage] ?? 9) - (STAGE_ORDER[b.stage] ?? 9);
    if (orderDiff) return orderDiff;
    return text(a.unitId).localeCompare(text(b.unitId));
  });
}

function filterRegisterUnits(units, {
  kind = 'ALL',
  partType = 'ALL',
  condFilter = 'ALL',
  mechFilter = 'ALL',
  query = ''
} = {}) {
  const q = text(query).toLowerCase();
  return array(units).filter(u => {
    if (kind === 'vessel' && u.isPipe) return false;
    if (kind === 'pipe' && !u.isPipe) return false;
    if (partType !== 'ALL' && u.partName !== partType) return false;
    if (condFilter === 'confirmed' && !u.confirmed) return false;
    if (condFilter === 'pending' && u.confirmed) return false;
    if (mechFilter === 'effective' && !u.effectiveMechs.length) return false;
    if (mechFilter === 'pending' && !u.pendingMechs.length) return false;
    if (mechFilter === 'unrecognized' && (!u.confirmed || Boolean(u.recognition))) return false;
    if (q && !unitSearchBlob(u).includes(q)) return false;
    return true;
  }).sort((a, b) => {
    if (a.isPipe !== b.isPipe) return a.isPipe ? 1 : -1;
    return text(a.unitId).localeCompare(text(b.unitId));
  });
}

export {
  PRIMARY_SURFACE_LABELS,
  SECONDARY_SURFACE_LABELS,
  computeMissingConditionFields,
  buildComponentUnits,
  computeComponentMetrics,
  filterTriageUnits,
  filterRegisterUnits
};
