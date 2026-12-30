/* corrosion-alerts —— 腐蚀异常与预警中心纯数据计算引擎（无 DOM，供腐蚀管理 / 腐蚀回路 / 部件 / 监测点 / 检验计划复用） */
import { THICKNESS_TREND_SOURCES } from './thickness-trends.js';
import { isIsoCalendarDate } from './task-state.js';
import { activeConditionUnitsForAsset } from './contact-surfaces.js';
import {
  isConditionConfirmed,
  validRecognitionOf,
  candidateItemsFromRecognition
} from './condition-review.js';
import { sameMechanism, resolveMechanism } from './mechanisms.js';

const SOURCE_CLASS_MAP = Object.freeze({
  '日常巡检': 'src-daily',
  '大修': 'src-ta',
  '定检': 'src-reg',
  '年度测厚': 'src-ann'
});

const ALERT_SOURCES = Object.freeze(
  THICKNESS_TREND_SOURCES.map(src => Object.freeze({
    name: src.name,
    color: src.color,
    cls: SOURCE_CLASS_MAP[src.name] || 'src-daily'
  }))
);

const ALERT_SOURCE_NAMES = new Set(ALERT_SOURCES.map(s => s.name));
const ALERT_SOURCE_MAP = new Map(ALERT_SOURCES.map(s => [s.name, s]));

const NEAR_TMIN_MM = 0.80;
const NEAR_TMIN_RATIO = 0.15;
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

function compareReturnPoints(a, b) {
  const d = a.date.localeCompare(b.date);
  if (d) return d;
  const r = a.recordedAt.localeCompare(b.recordedAt);
  if (r) return r;
  if (a.returnSuffix !== b.returnSuffix) return a.returnSuffix - b.returnSuffix;
  const rid = a.returnId.localeCompare(b.returnId);
  if (rid) return rid;
  return a.index - b.index;
}

function getAllLoopsFromMap(loopDataMap, loopLedger) {
  if (loopDataMap && typeof loopDataMap === 'object' && Object.keys(loopDataMap).length) {
    return Object.values(loopDataMap).filter(Boolean);
  }
  if (loopLedger && loopLedger.id) return [loopLedger];
  return [];
}

function getScopedLoops(loopDataMap, loopLedger, scope = 'ALL') {
  const all = getAllLoopsFromMap(loopDataMap, loopLedger);
  const s = text(scope) || 'ALL';
  if (s === 'ALL') return { allLoops: all, loops: all, scope: 'ALL', isAll: true };
  const found = all.filter(lp => lp && text(lp.id) === s);
  if (found.length) return { allLoops: all, loops: found, scope: s, isAll: false };
  return { allLoops: all, loops: all, scope: 'ALL', isAll: true };
}

function assetsForLoopScope(equipment, loops, isAll) {
  const list = Array.isArray(equipment) ? equipment : [];
  if (isAll) return list;
  const loopIds = new Set((Array.isArray(loops) ? loops : []).map(lp => text(lp && lp.id)).filter(Boolean));
  const memberIds = new Set();
  (Array.isArray(loops) ? loops : []).forEach(lp => {
    (Array.isArray(lp && lp.members) ? lp.members : []).forEach(m => {
      if (!m || typeof m !== 'object') return;
      const aid = text(m.assetId);
      const tag = text(m.tag);
      if (aid) memberIds.add(aid);
      if (tag) memberIds.add(tag);
    });
  });
  return list.filter(eq => {
    if (!eq || typeof eq !== 'object') return false;
    const id = text(eq.id);
    if (id && memberIds.has(id)) return true;
    if (Array.isArray(eq.loopIds) && eq.loopIds.some(lid => loopIds.has(text(lid)))) return true;
    if (eq.loopId && loopIds.has(text(eq.loopId))) return true;
    return false;
  });
}

function resolveAssetLoopId(asset, loops) {
  if (!asset || typeof asset !== 'object') return '';
  const aid = text(asset.id);
  if (Array.isArray(asset.loopIds) && asset.loopIds.length) return text(asset.loopIds[0]);
  if (asset.loopId) return text(asset.loopId);
  const hit = (Array.isArray(loops) ? loops : []).find(lp =>
    lp && (lp.members || []).some(m => m && (text(m.assetId) === aid || text(m.tag) === aid))
  );
  return hit ? text(hit.id) : '';
}

function resolveUnitByCml(cml, equipment) {
  const list = Array.isArray(equipment) ? equipment : [];
  const cmlAssetId = text(cml && cml.assetId);
  const cmlUnitId = text(cml && cml.conditionUnitId);
  const cmlPartName = text(cml && cml.partName);
  const asset = list.find(eq => eq && text(eq.id) === cmlAssetId) || null;
  if (!asset) return { asset: null, unit: null };
  const units = activeConditionUnitsForAsset(asset);
  if (cmlUnitId) {
    const exact = units.find(u => u && text(u.unitId) === cmlUnitId);
    if (exact) return { asset, unit: exact };
  }
  if (cmlPartName) {
    const byName = units.find(u => u && text(u.partName) === cmlPartName);
    if (byName) return { asset, unit: byName };
  }
  return { asset, unit: units[0] || null };
}

function taskMatchesUnit(task, { assetId = '', unitId = '', cmlName = '' } = {}) {
  if (!task || typeof task !== 'object' || task.status === '已驳回') return false;
  const uids = Array.isArray(task.conditionUnitIds) ? task.conditionUnitIds.map(text) : [];
  const ctags = Array.isArray(task.componentTags) ? task.componentTags.map(text) : [];
  const aids = Array.isArray(task.assetIds) ? task.assetIds.map(text) : [];
  if (unitId && (uids.includes(unitId) || ctags.includes(unitId))) return true;
  if (cmlName && Array.isArray(task.returns) && task.returns.some(r => r && text(r.cmlName) === cmlName)) return true;
  if (!uids.length && !ctags.length && assetId && aids.includes(assetId)) return true;
  return false;
}

function formatLinkedTasksSummary(tasks) {
  const list = Array.isArray(tasks) ? tasks.filter(Boolean) : [];
  if (!list.length) return '待建复测任务';
  const sorted = list.slice().sort((a, b) => {
    const rank = st => (st === '超期' ? 0 : st === '在期' ? 1 : st === '待确认' ? 2 : 3);
    return rank(a.status) - rank(b.status);
  });
  return sorted.slice(0, 2).map(t => `${text(t.id)} ${text(t.status)}`).join(' · ');
}

/**
 * 四来源严格隔离的测厚异常 Bad Actors 计算：
 * 绝不读取台账字段 CML.maxCr 或 CML.lastValue 作为实测数据或腐蚀速率。
 */
function buildBadActors({ loops = [], equipment = [], cmls = [], tasks = [], scope = 'ALL' } = {}) {
  const loopList = Array.isArray(loops) ? loops.filter(Boolean) : [];
  const scopeId = text(scope) || 'ALL';
  const isAll = scopeId === 'ALL';
  const activeLoopIds = new Set(loopList.map(lp => text(lp.id)).filter(Boolean));
  const cmlMap = new Map();
  (Array.isArray(cmls) ? cmls : []).forEach(c => {
    if (c && text(c.name)) cmlMap.set(text(c.name), c);
  });

  const scopedTasks = (Array.isArray(tasks) ? tasks : []).filter(t => {
    if (!t || typeof t !== 'object') return false;
    if (isAll) return true;
    return activeLoopIds.has(text(t.loopId));
  });

  const byCml = new Map();
  scopedTasks.forEach(task => {
    const returns = Array.isArray(task.returns) ? task.returns : [];
    returns.forEach((rec, index) => {
      if (!rec || typeof rec !== 'object') return;
      const source = text(rec.thicknessSource);
      if (!ALERT_SOURCE_NAMES.has(source)) return;
      const cmlName = text(rec.cmlName);
      if (!cmlName) return;
      if (!isIsoCalendarDate(rec.doneDate)) return;
      const thk = toPositive(rec.measuredThickness);
      if (thk == null) return;
      if (!byCml.has(cmlName)) byCml.set(cmlName, new Map());
      const srcMap = byCml.get(cmlName);
      if (!srcMap.has(source)) srcMap.set(source, []);
      srcMap.get(source).push({
        date: rec.doneDate,
        thk,
        rate: toFinite(rec.currentRate),
        recordedAt: text(rec.recordedAt),
        returnId: text(rec.returnId),
        returnSuffix: numericSuffix(rec.returnId),
        taskId: text(task.id),
        loopId: text(task.loopId),
        ech: text(rec.ech),
        index
      });
    });
  });

  const rows = [];
  byCml.forEach((srcMap, cmlName) => {
    const cml = cmlMap.get(cmlName) || null;
    const { asset, unit } = resolveUnitByCml(cml, equipment);
    const assetId = text(unit ? unit.assetId : (asset ? asset.id : (cml ? cml.assetId : '')));
    const assetName = text(asset ? (asset.short || asset.name || asset.id) : assetId);
    const unitId = text(unit ? unit.unitId : (cml ? (cml.conditionUnitId || assetId) : ''));
    const unitLabel = unit
      ? (unit.isPart && unit.name && !String(unit.name).startsWith(assetId) ? `${assetId}-${unit.name}` : (unit.unitId || assetId))
      : (cml && cml.partName ? `${assetId}-${text(cml.partName)}` : (assetId || cmlName));

    const seriesBySource = {};
    const latestPerSource = {};
    let fallbackLoopId = '';

    ALERT_SOURCES.forEach(src => {
      const pts = (srcMap.get(src.name) || []).slice().sort(compareReturnPoints);
      if (!pts.length) return;
      seriesBySource[src.name] = pts.map(p => ({
        date: p.date,
        thk: p.thk,
        rate: p.rate,
        taskId: p.taskId,
        ech: p.ech
      }));
      const latest = pts[pts.length - 1];
      latestPerSource[src.name] = latest;
      if (!fallbackLoopId && latest.loopId) fallbackLoopId = latest.loopId;
    });

    const latestValues = Object.values(latestPerSource).map(p => p.thk);
    const spread = latestValues.length >= 2
      ? Number((Math.max(...latestValues) - Math.min(...latestValues)).toFixed(2))
      : 0;
    const hasCrossSpread = spread >= CROSS_SPREAD_MM;

    const unitVals = unit && unit.conditionReview && unit.conditionReview.values
      ? unit.conditionReview.values
      : {};
    const partObj = unit && unit.part && typeof unit.part === 'object' ? unit.part : null;
    const nom = toPositive(cml && cml.charTk) ?? toPositive(partObj && partObj.nominalTk) ?? toPositive(asset && asset.nominalTk);
    const tmin = toPositive(cml && cml.renewal) ?? toPositive(partObj && partObj.minThk) ?? toPositive(asset && asset.minThk);
    const allowance = (nom != null && tmin != null && nom > tmin) ? Number((nom - tmin).toFixed(2)) : null;
    const ca = toPositive(unitVals.corrosionAllowanceMm) ?? toPositive(partObj && partObj.ca) ?? allowance;
    const designLife = toPositive(unitVals.designLifeYears) ?? 10;
    const threshold = (ca != null && designLife > 0)
      ? Number((ca / designLife).toFixed(3))
      : DEFAULT_RATE_THRESHOLD;

    const loopId = resolveAssetLoopId(asset, loopList) || fallbackLoopId;
    const linkedTasks = scopedTasks.filter(t => taskMatchesUnit(t, { assetId, unitId, cmlName }));
    const taskLabel = formatLinkedTasksSummary(linkedTasks);
    const hasOpenTask = linkedTasks.some(t => t.status === '在期' || t.status === '超期' || t.status === '待确认');

    ALERT_SOURCES.forEach(src => {
      const pts = (srcMap.get(src.name) || []).slice().sort(compareReturnPoints);
      if (!pts.length) return;
      const latest = pts[pts.length - 1];

      // 严格同源速率计算：优先用最新同源点 currentRate，其次同源前序日期点计算，绝不跨源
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
      const nearTmin = margin != null && (margin <= NEAR_TMIN_MM || (allowance != null && margin / allowance <= NEAR_TMIN_RATIO));
      const rateOver = rate != null && rate > threshold;

      const types = [];
      const verdictParts = [];
      if (nearTmin) {
        types.push('逼近 Tmin');
        const sign = margin >= 0 ? '+' : '';
        verdictParts.push(`逼近 Tmin (${sign}${margin.toFixed(2)} mm)`);
      }
      if (rateOver) {
        types.push('速率超阈值');
        verdictParts.push(`速率超阈 ${(rate / threshold).toFixed(1)}×`);
      }
      if (hasCrossSpread) {
        types.push('跨源离散');
        verdictParts.push(`跨源偏差 ${spread.toFixed(2)} mm`);
      }
      if (!types.length) return;

      const severity = (
        (margin != null && margin <= NEAR_TMIN_MM)
        || (rate != null && rate >= threshold * 2)
      ) ? '高危' : '预警';

      rows.push({
        id: `${cmlName}::${src.name}`,
        severity,
        assetId,
        assetName,
        unitId,
        unitLabel,
        cml: cmlName,
        loopId,
        source: src.name,
        sourceCls: src.cls,
        sourceColor: src.color,
        latest: latest.thk,
        latestDate: latest.date,
        nom,
        tmin,
        allowance,
        margin,
        rate,
        threshold,
        spread,
        types,
        verdict: verdictParts.join(' · '),
        linkedTasks,
        taskLabel,
        hasOpenTask,
        seriesBySource
      });
    });
  });

  rows.sort((a, b) => {
    const sCmp = (a.severity === '高危' ? 0 : 1) - (b.severity === '高危' ? 0 : 1);
    if (sCmp) return sCmp;
    const am = a.margin == null ? Infinity : a.margin;
    const bm = b.margin == null ? Infinity : b.margin;
    if (am !== bm) return am - bm;
    const ar = a.rate != null ? a.rate / a.threshold : 0;
    const br = b.rate != null ? b.rate / b.threshold : 0;
    return br - ar;
  });

  return rows;
}

function formatRangePair(low, high, unit) {
  const lo = text(low);
  const hi = text(high);
  const u = unit ? ` ${unit}` : '';
  if (lo && hi) return `${lo}–${hi}${u}`;
  if (lo) return `≥ ${lo}${u}`;
  if (hi) return `≤ ${hi}${u}`;
  return '';
}

function formatIowLimits(iow) {
  const unit = text(iow && iow.unit);
  const parts = [];
  const integrity = formatRangePair(iow && iow.iMin, iow && iow.iMax, unit);
  const target = formatRangePair(iow && iow.tMin, iow && iow.tMax, unit);
  if (integrity) parts.push(`完整性 ${integrity}`);
  if (target) parts.push(`目标 ${target}`);
  return parts.length ? parts.join(' / ') : '待配置限值';
}

function normalizeIowStatus(iow) {
  const raw = text(iow && iow.status);
  const hasValue = text(iow && iow.value) !== '';
  if (raw === '越界') return '越界';
  if (raw === '偏离') return '偏离';
  if (raw === '正常') return '正常';
  if (!hasValue || raw === '未知' || !raw) return '未接 PI';
  return raw;
}

/**
 * nearest-rank 分位数（p 取 0~100）：用于样本 >= 20 时的去毛刺稳健极值（P95 / P5）。
 */
function nearestRankPercentile(values, p) {
  const nums = (Array.isArray(values) ? values : [])
    .map(toFinite)
    .filter(v => v != null)
    .sort((a, b) => a - b);
  if (!nums.length) return null;
  const pct = Math.max(0, Math.min(100, Number(p)));
  const rank = Math.max(1, Math.ceil((pct / 100) * nums.length));
  return nums[Math.min(nums.length - 1, rank - 1)];
}

function normalizeWeekBucket(w) {
  if (!w || typeof w !== 'object') return { valid: false, hasExcursion: false, robustHigh: null, robustLow: null };
  let robustHigh = toFinite(w.robustHigh ?? w.rawMax);
  let robustLow = toFinite(w.robustLow ?? w.rawMin);
  if (Array.isArray(w.samples)) {
    const nums = w.samples.map(toFinite).filter(v => v != null).sort((a, b) => a - b);
    if (nums.length >= 20) {
      robustHigh = nearestRankPercentile(nums, 95);
      robustLow = nearestRankPercentile(nums, 5);
    } else if (nums.length > 0) {
      robustHigh = nums[nums.length - 1];
      robustLow = nums[0];
    } else {
      robustHigh = null;
      robustLow = null;
    }
  }
  const explicitInvalid = w.valid === false;
  const valid = !explicitInvalid && (robustHigh != null || robustLow != null || Boolean(w.hasExcursion));
  return {
    valid,
    hasExcursion: valid && Boolean(w.hasExcursion),
    robustHigh,
    robustLow
  };
}

/**
 * 周粒度 / 月度评估（近 4 个完整自然周，Asia/Shanghai，不含本周）：
 * - A1：近 4 周有效周 >= 3 且越限周 >= 3（月评，A 类待审批任务）
 * - A2：末尾连续 2 个完整自然周均有效且每天/每周最坏稳健值超限 >= 10%（周评即时触发，A 类待审批任务）
 * - B1：末尾连续 3 个有效周严格递增/递减、累计变幅 >= 限值 5%、最新逼近 90%/110%（月评，仅进 B 类预警）
 * - A 覆盖 B：同时命中时仅触发 A，B1 标记为 SUPERSEDED
 */
function evaluateIowMonthly4Weeks(iow) {
  const rawList = Array.isArray(iow && iow.weeklySeries)
    ? iow.weeklySeries
    : (Array.isArray(iow && iow.weeks) ? iow.weeks : []);
  if (!rawList.length && iow && iow.monthlyEval && typeof iow.monthlyEval === 'object' && typeof iow.monthlyEval.badge === 'string') {
    return { ...iow.monthlyEval };
  }
  const complete = rawList.filter(w => w && !w.inProgress).slice(-4);
  const buckets = complete.map(normalizeWeekBucket);
  const validBuckets = buckets.filter(b => b.valid);
  const validWeeks = validBuckets.length;
  const excursionWeeks = validBuckets.filter(b => b.hasExcursion).length;

  const iMax = toFinite(iow && iow.iMax);
  const iMin = toFinite(iow && iow.iMin);
  const status = normalizeIowStatus(iow);

  // A1：近 4 个完整自然周中越限周 >= 3（且至少 3 个有效周）
  const a1 = validWeeks >= 3 && excursionWeeks >= 3;

  const EPS = 1e-9;

  // A2：末尾连续 2 个完整自然周均有效且稳健最坏值超限 >= 10%
  let a2 = false;
  if (buckets.length >= 2) {
    const w1 = buckets[buckets.length - 2];
    const w2 = buckets[buckets.length - 1];
    if (w1.valid && w2.valid) {
      const upperHit = iMax != null && w1.robustLow != null && w2.robustLow != null
        && w1.robustLow + EPS >= iMax * 1.10 && w2.robustLow + EPS >= iMax * 1.10;
      const lowerHit = iMin != null && w1.robustHigh != null && w2.robustHigh != null
        && w1.robustHigh - EPS <= iMin * 0.90 && w2.robustHigh - EPS <= iMin * 0.90;
      a2 = upperHit || lowerHit;
    }
  }

  // B1：末尾连续 3 个自然周均有效、严格单调、变幅 >= 5%、最新逼近 90%/110%
  let b1 = false;
  if (buckets.length >= 3) {
    const [b0, b1w, b2] = buckets.slice(-3);
    if (b0.valid && b1w.valid && b2.valid) {
      const upperTrend = iMax != null && iMax > 0
        && b0.robustHigh != null && b1w.robustHigh != null && b2.robustHigh != null
        && b0.robustHigh < b1w.robustHigh && b1w.robustHigh < b2.robustHigh
        && (b2.robustHigh - b0.robustHigh) + EPS >= iMax * 0.05
        && b2.robustHigh + EPS >= iMax * 0.90;
      const lowerTrend = iMin != null && iMin > 0
        && b0.robustLow != null && b1w.robustLow != null && b2.robustLow != null
        && b0.robustLow > b1w.robustLow && b1w.robustLow > b2.robustLow
        && (b0.robustLow - b2.robustLow) + EPS >= iMin * 0.05
        && b2.robustLow - EPS <= iMin * 1.10;
      b1 = upperTrend || lowerTrend;
    }
  }

  const hasA = a1 || a2;
  const ruleClass = hasA ? 'A' : (b1 ? 'B' : 'NONE');
  const activeRule = a2 ? 'A2' : (a1 ? 'A1' : (b1 ? 'B1' : ''));
  const b1Status = b1 ? (hasA ? 'SUPERSEDED' : 'ACTIVE') : 'NONE';
  const superseded = hasA && b1;

  let summary = `${excursionWeeks}/4 周`;
  let badge = '正常';
  let badgeTone = 'green';
  let sub = `有效 ${validWeeks}/4 周 · 月评正常`;

  if (validWeeks === 0) {
    summary = '0/4 周';
    if (status === '未接 PI') {
      badge = '待接入';
      badgeTone = 'grey';
      sub = '待接 PI 时序';
    } else {
      badge = '手工评估';
      badgeTone = status === '越界' ? 'red' : status === '偏离' ? 'amber' : 'blue';
      sub = '未接 4 周时序';
    }
  } else if (a2) {
    summary = '连2周严超';
    badge = 'A2 严重超限';
    badgeTone = 'red';
    sub = `${excursionWeeks}/4 周 · A类待审${superseded ? ' · B1已覆盖' : ''}`;
  } else if (a1) {
    summary = `${excursionWeeks}/4 周`;
    badge = 'A1 越限';
    badgeTone = 'red';
    sub = `月评命中 · A类待审${superseded ? ' · B1已覆盖' : ''}`;
  } else if (b1) {
    summary = `${excursionWeeks}/4 周`;
    badge = 'B1 末3周趋势';
    badgeTone = 'amber';
    sub = 'B类预警 · 可转任务';
  } else if (validWeeks < 3) {
    summary = `${excursionWeeks}/4 周`;
    badge = '有效周不足';
    badgeTone = 'grey';
    sub = `有效 ${validWeeks}/4 周`;
  }

  return {
    validWeeks,
    excursionWeeks,
    a1,
    a2,
    b1,
    ruleClass,
    activeRule,
    b1Status,
    superseded,
    summary,
    badge,
    badgeTone,
    sub
  };
}

function renderIowMonthlyCellHTML(weeklyEval, escFn) {
  const e = typeof escFn === 'function' ? escFn : (s => String(s == null ? '' : s));
  const ev = weeklyEval || { summary: '0/4 周', badge: '待接入', badgeTone: 'grey', sub: '待接 PI 时序' };
  return `<span class="cmf-mono">${e(ev.summary)}</span> <span class="chip ${e(ev.badgeTone)}">${e(ev.badge)}</span><div class="cmf-cell-sub">${e(ev.sub)}</div>`;
}

function buildIowAlertsAndAudit({ loops = [], tasks = [], scope = 'ALL' } = {}) {
  const loopList = Array.isArray(loops) ? loops.filter(Boolean) : [];
  const scopeId = text(scope) || 'ALL';
  const isAll = scopeId === 'ALL';
  const activeLoopIds = new Set(loopList.map(lp => text(lp.id)).filter(Boolean));

  const iows = [];
  const iowWarnings = [];
  loopList.forEach(lp => {
    const lid = text(lp.id);
    if (!isAll && !activeLoopIds.has(lid)) return;
    (Array.isArray(lp.iows) ? lp.iows : []).forEach(item => {
      if (!item || typeof item !== 'object') return;
      const status = normalizeIowStatus(item);
      const val = text(item.value);
      const linkedDms = Array.isArray(item.linkedDms) ? item.linkedDms.map(text).filter(Boolean) : [];
      const warnings = Array.isArray(item.warnings) ? item.warnings.filter(w => w && typeof w === 'object') : [];
      warnings.forEach(w => iowWarnings.push({ ...w, loopId: w.loopId || lid, iowId: w.iowId || text(item.id) }));
      iows.push({
        id: text(item.id),
        loopId: lid,
        variable: text(item.variable) || text(item.id),
        tag: text(item.tag),
        unit: text(item.unit),
        value: val,
        status,
        severity: status === '越界' ? '高危' : status === '偏离' ? '预警' : '正常',
        limitText: formatIowLimits(item),
        linkedDms,
        linkedDmsText: linkedDms.length ? linkedDms.join('、') : '整条回路',
        cumHours: text(item.cumHours) || '0 小时',
        exceedCount: Number.isFinite(Number(item.exceedCount)) ? Number(item.exceedCount) : 0,
        weeklyEval: evaluateIowMonthly4Weeks(item),
        warnings,
        source: text(item.source),
        raw: item
      });
    });
  });

  const statusOrder = { '越界': 0, '偏离': 1, '未接 PI': 2, '正常': 3 };
  iows.sort((a, b) => (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9));

  const auditRows = [];
  const scopedTasks = (Array.isArray(tasks) ? tasks : []).filter(t => {
    if (!t || typeof t !== 'object') return false;
    return isAll || activeLoopIds.has(text(t.loopId));
  });

  scopedTasks.forEach(task => {
    const history = Array.isArray(task.dueDateHistory) ? task.dueDateHistory : [];
    const targetText = (Array.isArray(task.componentTags) && task.componentTags.length
      ? task.componentTags
      : (Array.isArray(task.assetIds) ? task.assetIds : [])).map(text).filter(Boolean).join('、') || '—';
    history.forEach((h, idx) => {
      if (!h || typeof h !== 'object') return;
      const from = text(h.from || h.oldDueDate || h.oldDue);
      const to = text(h.to || h.newDueDate || h.newDue);
      const at = text(h.changedAt || h.at || h.timestamp || '');
      const source = text(h.source || h.reason || '人工调整');
      const changedBy = text(h.changedBy || h.operator || '');
      let shiftDays = null;
      if (isIsoCalendarDate(from) && isIsoCalendarDate(to)) {
        shiftDays = Math.round(utcDays(to) - utcDays(from));
      }
      auditRows.push({
        id: `${text(task.id)}::${idx}`,
        taskId: text(task.id),
        loopId: text(task.loopId),
        target: `${text(task.loopId) || '—'} · ${targetText}`,
        source,
        from: from || '—',
        to: to || '—',
        shiftDays,
        changedBy,
        at: at || '—'
      });
    });
  });

  auditRows.sort((a, b) => String(b.at).localeCompare(String(a.at)));

  return {
    iows,
    iowWarnings,
    auditRows,
    counts: {
      total: iows.length,
      exceed: iows.filter(x => x.status === '越界').length,
      deviate: iows.filter(x => x.status === '偏离').length,
      unknown: iows.filter(x => x.status === '未接 PI').length,
      normal: iows.filter(x => x.status === '正常').length,
      alertTotal: iows.filter(x => x.status === '越界' || x.status === '偏离').length,
      warningActive: iowWarnings.filter(w => w.status === 'ACTIVE').length
    }
  };
}

/**
 * 生效机理覆盖缺口：严格只统计已确认工况且指纹有效的「人工 + 确定/疑似」生效机理。
 * 忽略引擎「推荐」项以及人工「潜在 / 排除」项。
 */
function buildEffectiveCoverageGaps({ loops = [], equipment = [], tasks = [], catalog = [], aliases = {}, scope = 'ALL' } = {}) {
  const loopList = Array.isArray(loops) ? loops.filter(Boolean) : [];
  const scopeId = text(scope) || 'ALL';
  const isAll = scopeId === 'ALL';
  const activeLoopIds = new Set(loopList.map(lp => text(lp.id)).filter(Boolean));
  const assets = assetsForLoopScope(equipment, loopList, isAll);
  const scopedTasks = (Array.isArray(tasks) ? tasks : []).filter(t => {
    if (!t || typeof t !== 'object' || t.status === '已驳回') return false;
    return isAll || activeLoopIds.has(text(t.loopId));
  });

  const gaps = [];
  assets.forEach(asset => {
    if (!asset || typeof asset !== 'object') return;
    const loopId = resolveAssetLoopId(asset, loopList);
    activeConditionUnitsForAsset(asset).forEach(unit => {
      const valid = validRecognitionOf(unit);
      if (!valid || !Array.isArray(valid.mechanisms)) return;
      valid.mechanisms.forEach(m => {
        if (!m || typeof m !== 'object') return;
        if (text(m.source) !== '人工') return;
        const st = text(m.status);
        if (st !== '确定' && st !== '疑似') return;

        const code = text(m.code);
        const name = text(m.name);
        const mechLabel = code && name ? `${code} ${name}` : (name || code);
        const matched = scopedTasks.filter(t =>
          taskMatchesUnit(t, { assetId: unit.assetId, unitId: unit.unitId })
          && (sameMechanism(t.dm, name, catalog, aliases) || (code && sameMechanism(t.dm, code, catalog, aliases)))
        );

        let gapStatus = '';
        let severity = '预警';
        if (!matched.length) {
          gapStatus = '未覆盖';
          severity = '高危';
        } else if (matched.some(t => t.status === '超期')) {
          gapStatus = '超期';
          severity = '预警';
        } else if (!matched.some(t => t.status === '在期' || t.status === '已闭环')) {
          gapStatus = '待确认';
          severity = '预警';
        }
        if (!gapStatus) return;

        const catItem = resolveMechanism(code || name, catalog);
        const ndt = text(m.recommendedNdt) || text(catItem && catItem.recommendedNdt) || '超声测厚 / 目视检测';
        gaps.push({
          id: `${unit.unitId}::${code || name}`,
          gapStatus,
          severity,
          assetId: unit.assetId,
          unitId: unit.unitId,
          unitLabel: unit.isPart ? (unit.unitId || unit.name) : unit.assetId,
          loopId,
          code,
          name,
          mechLabel,
          adjudication: `人工${st}`,
          ndt,
          matchedCount: matched.length
        });
      });
    });
  });

  const order = { '未覆盖': 0, '超期': 1, '待确认': 2 };
  gaps.sort((a, b) => (order[a.gapStatus] ?? 9) - (order[b.gapStatus] ?? 9));
  return gaps;
}

/**
 * 核认滞留盲区：按设备/管道聚合工况待核认单元与引擎推荐待人工裁定机理。
 */
function buildReviewBacklog({ loops = [], equipment = [], scope = 'ALL' } = {}) {
  const loopList = Array.isArray(loops) ? loops.filter(Boolean) : [];
  const isAll = (text(scope) || 'ALL') === 'ALL';
  const assets = assetsForLoopScope(equipment, loopList, isAll);

  const rows = [];
  let condPendingTotal = 0;
  let recPendingTotal = 0;

  assets.forEach(asset => {
    if (!asset || typeof asset !== 'object') return;
    const aid = text(asset.id);
    const loopId = resolveAssetLoopId(asset, loopList);
    let condPending = 0;
    let recPending = 0;
    const condNames = [];
    const recDetails = [];
    const codeSet = new Set();

    activeConditionUnitsForAsset(asset).forEach(unit => {
      if (!isConditionConfirmed(unit)) {
        condPending += 1;
        condNames.push(asset.isPipe ? '管道' : (text(unit.name) || text(unit.unitId)));
        return;
      }
      const valid = validRecognitionOf(unit);
      if (!valid) return;
      const pendItems = candidateItemsFromRecognition(valid).filter(m =>
        m && text(m.source) === '推荐' && (text(m.status) === '疑似' || text(m.status) === '潜在')
      );
      if (pendItems.length) {
        recPending += pendItems.length;
        const unitCodes = pendItems.map(m => text(m.code) || text(m.name)).filter(Boolean);
        unitCodes.forEach(c => codeSet.add(c));
        const label = asset.isPipe ? '管道' : (text(unit.name) || text(unit.unitId));
        recDetails.push(`${label}(${unitCodes.join(', ')})`);
      }
    });

    if (condPending === 0 && recPending === 0) return;
    condPendingTotal += condPending;
    recPendingTotal += recPending;

    const detailParts = [];
    if (recDetails.length) detailParts.push(recDetails.join(' · '));
    if (condNames.length) detailParts.push(`${condNames.join(' · ')}（工况待核认）`);

    rows.push({
      assetId: aid,
      assetName: text(asset.short || asset.name || aid),
      loopId,
      condPending,
      recPending,
      codes: Array.from(codeSet).sort(),
      detailText: detailParts.join(' · ')
    });
  });

  rows.sort((a, b) => {
    if (b.recPending !== a.recPending) return b.recPending - a.recPending;
    if (b.condPending !== a.condPending) return b.condPending - a.condPending;
    return a.assetId.localeCompare(b.assetId);
  });

  return {
    rows,
    condPendingTotal,
    recPendingTotal,
    total: condPendingTotal + recPendingTotal
  };
}

export {
  ALERT_SOURCES,
  ALERT_SOURCE_MAP,
  getScopedLoops,
  assetsForLoopScope,
  buildBadActors,
  buildIowAlertsAndAudit,
  nearestRankPercentile,
  evaluateIowMonthly4Weeks,
  renderIowMonthlyCellHTML,
  buildEffectiveCoverageGaps,
  buildReviewBacklog
};
