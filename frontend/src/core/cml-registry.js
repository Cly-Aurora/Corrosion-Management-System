/* cml-registry —— 模块 6「监测点与壁厚趋势」纯数据引擎（无 DOM，四来源严格隔离） */
import {
  ALERT_SOURCES,
  ALERT_SOURCE_MAP,
  getScopedLoops,
  assetsForLoopScope,
  buildBadActors
} from './corrosion-alerts.js';
import { isIsoCalendarDate } from './task-state.js';
import { activeConditionUnitsForAsset } from './contact-surfaces.js';

const CROSS_SPREAD_MM = 0.30;
const DEFAULT_RATE_THRESHOLD = 0.600;

function text(value) {
  return String(value == null ? '' : value).trim();
}

function toFinite(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toPositive(value) {
  const n = toFinite(value);
  return n != null && n > 0 ? n : null;
}

function utcDays(isoDate) {
  const [y, m, d] = String(isoDate).split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
}

function numericSuffix(id) {
  const m = String(id == null ? '' : id).match(/(\d+)(?!.*\d)/);
  return m ? Number(m[1]) : -1;
}

function comparePoints(a, b) {
  const d = a.date.localeCompare(b.date);
  if (d) return d;
  const r = a.recordedAt.localeCompare(b.recordedAt);
  if (r) return r;
  if (a.returnSuffix !== b.returnSuffix) return a.returnSuffix - b.returnSuffix;
  const rid = a.returnId.localeCompare(b.returnId);
  if (rid) return rid;
  return a.index - b.index;
}

function resolveLoopId(asset, loops) {
  if (!asset || typeof asset !== 'object') return '';
  if (asset.loopId) return text(asset.loopId);
  if (Array.isArray(asset.loopIds) && asset.loopIds.length) return text(asset.loopIds[0]);
  const aid = text(asset.id);
  const hit = (Array.isArray(loops) ? loops : []).find(lp =>
    lp && Array.isArray(lp.members) && lp.members.some(m => m && (text(m.assetId) === aid || text(m.tag) === aid))
  );
  return hit ? text(hit.id) : '';
}

function resolveUnitForCml(cml, asset) {
  if (!asset) return null;
  const units = activeConditionUnitsForAsset(asset);
  const uid = text(cml && cml.conditionUnitId);
  if (uid) {
    const exact = units.find(u => u && text(u.unitId) === uid);
    if (exact) return exact;
  }
  const partName = text(cml && cml.partName);
  if (partName) {
    const byName = units.find(u => u && text(u.partName) === partName);
    if (byName) return byName;
  }
  const pos = text(cml && cml.position);
  if (pos) {
    const byPos = units.find(u => u && text(u.partName) === pos);
    if (byPos) return byPos;
  }
  return units[0] || null;
}

function buildCmlRegistry({
  cmls = [],
  equipment = [],
  loopDataMap = {},
  loopLedger = null,
  tasks = [],
  scope = 'ALL'
} = {}) {
  const { allLoops, loops, scope: resolvedScope, isAll } = getScopedLoops(loopDataMap, loopLedger, scope);
  const eqList = Array.isArray(equipment) ? equipment.filter(Boolean) : [];
  const eqMap = new Map(eqList.map(e => [text(e.id), e]));
  const scopedAssets = assetsForLoopScope(eqList, loops, isAll);
  const scopedAssetIds = new Set(scopedAssets.map(e => text(e.id)).filter(Boolean));
  const activeLoopIds = new Set(loops.map(lp => text(lp && lp.id)).filter(Boolean));

  const badActors = buildBadActors({ loops, equipment: eqList, cmls, tasks, scope: resolvedScope });
  const badByCml = new Map();
  badActors.forEach(row => {
    const list = badByCml.get(row.cml) || [];
    list.push(row);
    badByCml.set(row.cml, list);
  });

  const activeTasks = (Array.isArray(tasks) ? tasks : []).filter(t => {
    if (!t || typeof t !== 'object' || t.status === '已驳回') return false;
    return isAll || activeLoopIds.has(text(t.loopId));
  });

  // 严格按测点 × 四来源归集有效回传记录，绝不混用台账 lastValue / maxCr
  const returnsByCml = new Map();
  activeTasks.forEach(task => {
    const returns = Array.isArray(task.returns) ? task.returns : [];
    returns.forEach((rec, index) => {
      if (!rec || typeof rec !== 'object') return;
      const source = text(rec.thicknessSource);
      if (!ALERT_SOURCE_MAP.has(source)) return;
      const cmlName = text(rec.cmlName);
      if (!cmlName) return;
      if (!isIsoCalendarDate(rec.doneDate)) return;
      const thk = toPositive(rec.measuredThickness);
      if (thk == null) return;
      if (!returnsByCml.has(cmlName)) returnsByCml.set(cmlName, new Map());
      const srcMap = returnsByCml.get(cmlName);
      if (!srcMap.has(source)) srcMap.set(source, []);
      srcMap.get(source).push({
        date: rec.doneDate,
        thk,
        rate: toFinite(rec.currentRate),
        recordedAt: text(rec.recordedAt),
        returnId: text(rec.returnId),
        returnSuffix: numericSuffix(rec.returnId),
        taskId: text(task.id),
        ech: text(rec.ech),
        index
      });
    });
  });

  const cmlList = Array.isArray(cmls) ? cmls.filter(c => c && text(c.name)) : [];
  const filteredCmls = isAll
    ? cmlList
    : cmlList.filter(c => scopedAssetIds.has(text(c.assetId)) || returnsByCml.has(text(c.name)));

  const rows = filteredCmls.map(c => {
    const name = text(c.name);
    const assetId = text(c.assetId);
    const asset = eqMap.get(assetId) || null;
    const isPipe = Boolean(asset && asset.isPipe);
    const unit = resolveUnitForCml(c, asset);
    const partObj = unit && unit.part && typeof unit.part === 'object' ? unit.part : null;
    const unitVals = unit && unit.conditionReview && unit.conditionReview.values
      ? unit.conditionReview.values
      : (asset && asset.conditionReview && asset.conditionReview.values ? asset.conditionReview.values : {});

    const nom = toPositive(c.charTk) ?? toPositive(partObj && partObj.nominalTk) ?? toPositive(asset && asset.nominalTk);
    const tmin = toPositive(c.renewal) ?? toPositive(partObj && partObj.minThk) ?? toPositive(asset && asset.minThk);
    const allowance = (nom != null && tmin != null && nom > tmin) ? Number((nom - tmin).toFixed(2)) : null;
    const ca = toPositive(unitVals.corrosionAllowanceMm) ?? toPositive(partObj && partObj.ca) ?? allowance;
    const designLife = toPositive(unitVals.designLifeYears) ?? 10;
    const threshold = (ca != null && designLife > 0)
      ? Number((ca / designLife).toFixed(3))
      : DEFAULT_RATE_THRESHOLD;

    const unitId = text(c.conditionUnitId) || (unit ? text(unit.unitId) : assetId);
    const partName = isPipe
      ? '工艺管道'
      : (text(partObj && partObj.partName) || text(c.partName) || text(c.position));
    const loopId = resolveLoopId(asset, allLoops) || (allLoops[0] ? text(allLoops[0].id) : '');

    const srcMap = returnsByCml.get(name) || new Map();
    const seriesBySource = {};
    const latestBySource = {};
    const countBySource = {};
    let totalReturns = 0;
    let worst = null;
    let maxRate = null;
    let maxRateSource = '';

    ALERT_SOURCES.forEach(src => {
      const pts = (srcMap.get(src.name) || []).slice().sort(comparePoints);
      if (!pts.length) return;
      seriesBySource[src.name] = pts.map(p => ({
        date: p.date,
        thk: p.thk,
        rate: p.rate,
        taskId: p.taskId,
        ech: p.ech
      }));
      countBySource[src.name] = pts.length;
      totalReturns += pts.length;

      const latest = pts[pts.length - 1];
      let rate = (latest.rate != null && latest.rate > 0) ? Number(latest.rate.toFixed(3)) : null;
      if (rate == null) {
        const latestDays = utcDays(latest.date);
        for (let i = pts.length - 2; i >= 0; i -= 1) {
          const prev = pts[i];
          const deltaDays = latestDays - utcDays(prev.date);
          if (deltaDays > 0) {
            const calc = ((prev.thk - latest.thk) / deltaDays) * 365;
            if (Number.isFinite(calc) && calc >= 0) {
              rate = Number(calc.toFixed(3));
              break;
            }
          }
        }
      }
      if (rate == null) {
        for (let i = pts.length - 2; i >= 0; i -= 1) {
          if (pts[i].rate != null && pts[i].rate > 0) {
            rate = Number(pts[i].rate.toFixed(3));
            break;
          }
        }
      }
      const margin = tmin != null ? Number((latest.thk - tmin).toFixed(2)) : null;
      latestBySource[src.name] = {
        date: latest.date,
        thk: latest.thk,
        rate,
        margin
      };
      if (rate != null && (maxRate == null || rate > maxRate)) {
        maxRate = rate;
        maxRateSource = src.name;
      }
      if (
        !worst
        || (margin != null && (worst.margin == null || margin < worst.margin))
        || (margin == null && worst.margin == null && latest.thk < worst.thk)
      ) {
        worst = {
          source: src.name,
          cls: src.cls,
          color: src.color,
          thk: latest.thk,
          date: latest.date,
          margin,
          rate
        };
      }
    });

    const coveredSources = Object.keys(latestBySource);
    const measured = coveredSources.length > 0;
    const latestValues = Object.values(latestBySource).map(p => p.thk);
    const spread = latestValues.length >= 2
      ? Number((Math.max(...latestValues) - Math.min(...latestValues)).toFixed(2))
      : 0;
    const hasCrossSpread = spread >= CROSS_SPREAD_MM;

    const cmlBad = badByCml.get(name) || [];
    let health = '待实测';
    let healthRank = 3;
    if (measured) {
      if (cmlBad.some(b => b.severity === '高危')) { health = '高危'; healthRank = 0; }
      else if (cmlBad.length > 0) { health = '预警'; healthRank = 1; }
      else { health = '正常'; healthRank = 2; }
    }

    const linkedTasks = activeTasks.filter(t => {
      const uids = Array.isArray(t.conditionUnitIds) ? t.conditionUnitIds.map(text) : [];
      const ctags = Array.isArray(t.componentTags) ? t.componentTags.map(text) : [];
      const aids = Array.isArray(t.assetIds) ? t.assetIds.map(text) : [];
      if (unitId && (uids.includes(unitId) || ctags.includes(unitId))) return true;
      if (Array.isArray(t.returns) && t.returns.some(r => r && text(r.cmlName) === name)) return true;
      if (!uids.length && !ctags.length && assetId && aids.includes(assetId)) return true;
      return false;
    }).map(t => ({
      id: text(t.id),
      dm: text(t.dm),
      type: text(t.taskType) || '测厚任务',
      status: text(t.status),
      dueDate: text(t.dueDate),
      loopId: text(t.loopId) || loopId
    }));

    return {
      name,
      desc: text(c.desc),
      assetId,
      assetName: text(asset ? (asset.short || asset.name || asset.id) : assetId),
      isPipe,
      unitId,
      partName,
      position: text(c.position),
      drawing: text(c.drawing),
      method: text(c.method) || '超声测厚',
      loopId,
      nom,
      tmin,
      renewalEstimated: Boolean(c.renewalEstimated),
      allowance,
      threshold,
      lastDate: text(c.lastDate),
      measured,
      seriesBySource,
      latestBySource,
      countBySource,
      coveredSources,
      totalReturns,
      spread,
      hasCrossSpread,
      worst,
      maxRate,
      maxRateSource,
      badActors: cmlBad,
      linkedTasks,
      health,
      healthRank
    };
  });

  return {
    allLoops,
    loops,
    scope: resolvedScope,
    isAll,
    rows,
    badActors
  };
}

function computeCmlMetrics(rows = [], badActors = []) {
  const list = Array.isArray(rows) ? rows : [];
  const bad = Array.isArray(badActors) ? badActors : [];
  const vessel = list.filter(c => !c.isPipe).length;
  const pipe = list.filter(c => c.isPipe).length;
  const measured = list.filter(c => c.measured).length;
  const unmeasured = list.length - measured;
  const badCmlCount = new Set(bad.map(b => b.cml)).size;
  const nearTminCount = bad.filter(b => Array.isArray(b.types) && b.types.includes('逼近 Tmin')).length;
  const hasHigh = bad.some(b => b.severity === '高危');
  return {
    total: list.length,
    vessel,
    pipe,
    measured,
    unmeasured,
    badCount: bad.length,
    badCmlCount,
    nearTminCount,
    hasHigh
  };
}

function filterCmlRegister(rows = [], {
  kind = 'ALL',
  status = 'ALL',
  position = 'ALL',
  query = ''
} = {}) {
  const q = text(query).toLowerCase();
  return (Array.isArray(rows) ? rows : []).filter(c => {
    if (kind === 'vessel' && c.isPipe) return false;
    if (kind === 'pipe' && !c.isPipe) return false;
    if (status === 'abnormal' && !c.badActors.length) return false;
    if (status === 'measured' && !c.measured) return false;
    if (status === 'unmeasured' && c.measured) return false;
    if (position !== 'ALL' && c.position !== position) return false;
    if (q) {
      const hay = [
        c.name, c.desc, c.assetId, c.assetName,
        c.partName, c.position, c.drawing, c.loopId
      ].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }).sort((a, b) => {
    if (a.healthRank !== b.healthRank) return a.healthRank - b.healthRank;
    if (a.isPipe !== b.isPipe) return a.isPipe ? 1 : -1;
    return a.name.localeCompare(b.name);
  });
}

function filterCmlBadActors(badActors = [], {
  source = '全部来源',
  type = '全部类型',
  severity = '全部',
  query = ''
} = {}) {
  const q = text(query).toLowerCase();
  return (Array.isArray(badActors) ? badActors : []).filter(b => {
    if (source !== '全部来源' && b.source !== source) return false;
    if (type !== '全部类型' && !(Array.isArray(b.types) && b.types.includes(type))) return false;
    if (severity !== '全部' && b.severity !== severity) return false;
    if (q) {
      const hay = `${b.cml} ${b.unitLabel} ${b.assetId} ${b.assetName} ${b.loopId} ${b.verdict}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }).sort((a, b) => {
    const s = (a.severity === '高危' ? 0 : 1) - (b.severity === '高危' ? 0 : 1);
    if (s) return s;
    const am = a.margin == null ? Infinity : a.margin;
    const bm = b.margin == null ? Infinity : b.margin;
    return am - bm;
  });
}

export {
  buildCmlRegistry,
  computeCmlMetrics,
  filterCmlRegister,
  filterCmlBadActors
};
