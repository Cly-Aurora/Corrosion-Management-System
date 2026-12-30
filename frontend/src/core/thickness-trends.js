/* thickness-trends —— 四来源测厚趋势纯数据模型 + 纯 SVG 范围条（无 DOM、无外部依赖） */
import { THICKNESS_SOURCE_OPTIONS, isIsoCalendarDate } from './task-state.js';

const THICKNESS_TREND_SOURCES = Object.freeze([
  Object.freeze({ name: '日常巡检', color: '#d94a4a' }),
  Object.freeze({ name: '大修', color: '#2f6fed' }),
  Object.freeze({ name: '定检', color: '#e08a1e' }),
  Object.freeze({ name: '年度测厚', color: '#2e9e6b' })
]);

const SOURCE_NAMES = new Set(THICKNESS_SOURCE_OPTIONS);
const SOURCE_INDEX = new Map(THICKNESS_TREND_SOURCES.map((item, index) => [item.name, index]));
const SOURCE_COLORS = new Map(THICKNESS_TREND_SOURCES.map(item => [item.name, item.color]));

function text(value) {
  return String(value == null ? '' : value).trim();
}

function toFinite(value) {
  if (value == null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function escapeXml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

function defaultYDomain() {
  return { min: 0, max: 1 };
}

function computeYDomain(values) {
  if (!values.length) return defaultYDomain();
  let min = Infinity;
  let max = -Infinity;
  values.forEach(value => {
    if (value < min) min = value;
    if (value > max) max = value;
  });
  if (!Number.isFinite(min) || !Number.isFinite(max)) return defaultYDomain();
  if (min === max) return { min: min - 0.5, max: max + 0.5 };
  const pad = Math.max(0.1, (max - min) * 0.1);
  const lowRaw = min - pad;
  const highRaw = max + pad;
  const low = Math.floor(lowRaw * 10 + 1e-9) / 10;
  const high = Math.ceil(highRaw * 10 - 1e-9) / 10;
  if (!Number.isFinite(low) || !Number.isFinite(high) || high <= low) {
    return { min: min - pad, max: max + pad };
  }
  return { min: low, max: high };
}

function physicalParts(equipment) {
  if (!equipment || typeof equipment !== 'object' || equipment.isPipe) return [];
  const parts = Array.isArray(equipment.parts) ? equipment.parts : [];
  return parts
    .filter(part => part && typeof part === 'object')
    .map(part => ({
      id: text(part.id),
      label: text(part.partName || part.name || part.id) || text(part.id),
      partName: text(part.partName || part.name),
      raw: part
    }))
    .filter(part => part.id);
}

function thicknessTrendTargets(equipment) {
  const isPipe = Boolean(equipment && typeof equipment === 'object' && equipment.isPipe);
  const parts = physicalParts(equipment);
  if (isPipe || !parts.length) return { parts: [], hasParts: false, isPipe };
  return {
    parts: parts.map(part => ({ id: part.id, label: part.label })),
    hasParts: true,
    isPipe: false
  };
}

function resolveTarget(equipment, partId) {
  const e = equipment && typeof equipment === 'object' ? equipment : {};
  const equipmentId = text(e.id);
  const targets = thicknessTrendTargets(e);
  if (targets.hasParts) {
    const parts = physicalParts(e);
    const wanted = text(partId);
    const picked = parts.find(part => part.id === wanted) || parts[0];
    return {
      targets,
      target: { kind: 'part', id: picked.id, label: picked.label, equipmentId },
      part: picked
    };
  }
  return {
    targets,
    target: {
      kind: 'asset',
      id: equipmentId,
      label: text(e.short || e.name || e.id) || '未命名设备',
      equipmentId
    },
    part: null
  };
}

function cmlBelongsToTarget(cml, { equipment, equipmentId, target, part, allPartIds }) {
  if (!cml || typeof cml !== 'object') return false;
  const cmlAsset = text(cml.assetId);
  const unitId = text(cml.conditionUnitId);
  if (target.kind === 'part') {
    if (unitId) {
      if (unitId !== target.id) return false;
      return !cmlAsset || !equipmentId || cmlAsset === equipmentId;
    }
    if (!equipmentId || cmlAsset !== equipmentId) return false;
    const targetPartName = part ? text(part.partName) : '';
    const cmlPartName = text(cml.partName);
    return Boolean(targetPartName && cmlPartName && targetPartName === cmlPartName);
  }
  if (!equipmentId || cmlAsset !== equipmentId) return false;
  if (unitId && allPartIds.has(unitId)) return false;
  if (unitId && unitId !== equipmentId) return false;
  return true;
}

function compareChain(a, b) {
  const dateCmp = a.doneDate.localeCompare(b.doneDate);
  if (dateCmp) return dateCmp;
  const recordedCmp = a.recordedAt.localeCompare(b.recordedAt);
  if (recordedCmp) return recordedCmp;
  if (a.returnSuffix !== b.returnSuffix) return a.returnSuffix - b.returnSuffix;
  const idCmp = a.returnId.localeCompare(b.returnId);
  if (idCmp) return idCmp;
  return a.index - b.index;
}

function numericSuffix(returnId) {
  const matched = String(returnId == null ? '' : returnId).match(/(\d+)(?!.*\d)/);
  return matched ? Number(matched[1]) : -1;
}

function sourcePreviousMeasurement({ tasks = [], cmlName = '', source = '' } = {}) {
  const wantedCml = text(cmlName);
  const wantedSource = text(source);
  if (!wantedCml || !SOURCE_NAMES.has(wantedSource)) return null;
  const list = Array.isArray(tasks) ? tasks : [];
  const candidates = [];
  list.forEach(task => {
    if (!task || typeof task !== 'object') return;
    const returns = Array.isArray(task.returns) ? task.returns : [];
    returns.forEach((record, index) => {
      if (!record || typeof record !== 'object') return;
      if (text(record.cmlName) !== wantedCml) return;
      if (text(record.thicknessSource) !== wantedSource) return;
      if (!isIsoCalendarDate(record.doneDate)) return;
      const value = toFinite(record.measuredThickness);
      if (value == null || value <= 0) return;
      candidates.push({
        measuredThickness: value,
        doneDate: record.doneDate,
        returnId: text(record.returnId),
        recordedAt: text(record.recordedAt),
        returnSuffix: numericSuffix(record.returnId),
        index
      });
    });
  });
  if (!candidates.length) return null;
  candidates.sort(compareChain);
  const latest = candidates[candidates.length - 1];
  return {
    measuredThickness: latest.measuredThickness,
    doneDate: latest.doneDate,
    returnId: latest.returnId
  };
}

function thicknessCmlOptionText(name, source, previous) {
  const cmlName = text(name);
  const selectedSource = text(source);
  if (!selectedSource) return `${cmlName}（选择来源后显示该来源上次值）`;
  if (previous && Number.isFinite(Number(previous.measuredThickness))) {
    return `${cmlName}（该来源上次 ${String(Number(previous.measuredThickness))} mm · ${text(previous.doneDate)}）`;
  }
  return `${cmlName}（该来源暂无上次记录）`;
}

function buildThicknessTrend({ equipment, partId, cmls, tasks } = {}) {
  const e = equipment && typeof equipment === 'object' ? equipment : {};
  const equipmentId = text(e.id);
  const { targets, target, part } = resolveTarget(e, partId);
  const allParts = physicalParts(e);
  const allPartIds = new Set(allParts.map(item => item.id));
  const cmlList = Array.isArray(cmls) ? cmls : [];
  const related = cmlList.filter(cml => cmlBelongsToTarget(cml, {
    equipment: e, equipmentId, target, part, allPartIds
  }));
  const cmlNames = [];
  const cmlNameSet = new Set();
  related.forEach(cml => {
    const name = text(cml.name);
    if (!name || cmlNameSet.has(name)) return;
    cmlNameSet.add(name);
    cmlNames.push(name);
  });

  const groups = new Map();
  if (cmlNames.length) {
    const taskList = Array.isArray(tasks) ? tasks : [];
    taskList.forEach(task => {
      if (!task || typeof task !== 'object') return;
      const returns = Array.isArray(task.returns) ? task.returns : [];
      returns.forEach(record => {
        if (!record || typeof record !== 'object') return;
        const source = text(record.thicknessSource);
        if (!SOURCE_NAMES.has(source)) return;
        const cmlName = text(record.cmlName);
        if (!cmlNameSet.has(cmlName)) return;
        if (!isIsoCalendarDate(record.doneDate)) return;
        const value = toFinite(record.measuredThickness);
        if (value == null || value <= 0) return;
        const key = `${record.doneDate}\u0000${source}`;
        let group = groups.get(key);
        if (!group) {
          group = { date: record.doneDate, source, readings: [] };
          groups.set(key, group);
        }
        group.readings.push({
          value,
          cmlName,
          taskId: text(task.id != null ? task.id : record.taskId),
          returnId: text(record.returnId),
          ech: text(record.ech)
        });
      });
    });
  }

  const dates = Array.from(new Set(Array.from(groups.values()).map(group => group.date))).sort();
  const bars = [];
  dates.forEach(date => {
    THICKNESS_TREND_SOURCES.forEach(item => {
      const group = groups.get(`${date}\u0000${item.name}`);
      if (!group || !group.readings.length) return;
      let min = Infinity;
      let max = -Infinity;
      group.readings.forEach(reading => {
        if (reading.value < min) min = reading.value;
        if (reading.value > max) max = reading.value;
      });
      bars.push({
        date,
        source: item.name,
        color: item.color,
        min,
        max,
        count: group.readings.length,
        readings: group.readings.map(reading => ({ ...reading }))
      });
    });
  });

  const values = [];
  bars.forEach(bar => {
    bar.readings.forEach(reading => values.push(reading.value));
  });
  const yDomain = computeYDomain(values);
  let emptyReason = '';
  if (!cmlNames.length) emptyReason = 'no-cml';
  else if (!bars.length) emptyReason = 'no-data';

  return {
    target,
    parts: targets.parts.map(item => ({ ...item })),
    cmlNames,
    dates,
    bars,
    yDomain,
    emptyReason
  };
}

function format2(value) {
  return Number.isFinite(value) ? value.toFixed(2) : '—';
}

function coord(value) {
  if (!Number.isFinite(value)) return '0';
  return String(Number(value.toFixed(2)));
}

function attrNumber(value) {
  if (!Number.isFinite(value)) return '';
  return String(Number(value.toFixed(6)));
}

function utcDays(date) {
  const [year, month, day] = date.split('-').map(Number);
  return Date.UTC(year, month - 1, day) / 86400000;
}

function svgShell(width, height, aria, inner) {
  return `<svg class="eqd-thickness-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="${escapeXml(aria)}">${inner}</svg>`;
}

function resolveMinTmin(model, cmls) {
  const cmlNameSet = new Set(Array.isArray(model && model.cmlNames) ? model.cmlNames : []);
  if (!cmlNameSet.size) return null;
  let minTmin = null;
  (Array.isArray(cmls) ? cmls : []).forEach(cml => {
    if (!cml || typeof cml !== 'object' || !cmlNameSet.has(text(cml.name))) return;
    // 仅读台账最小所需壁厚参考字段，绝不读 lastValue / maxCr
    const candidate = toFinite(cml.renewal) ?? toFinite(cml.minTk);
    if (candidate != null && candidate > 0 && (minTmin == null || candidate < minTmin)) {
      minTmin = candidate;
    }
  });
  return minTmin;
}

function buildSourceLatestSummary(model, cmls, tasks) {
  const m = model && typeof model === 'object' ? model : {};
  const bars = Array.isArray(m.bars) ? m.bars : [];
  const cmlNameSet = new Set(Array.isArray(m.cmlNames) ? m.cmlNames : []);
  const minTmin = resolveMinTmin(m, cmls);

  const returnsBySource = new Map();
  (Array.isArray(tasks) ? tasks : []).forEach(task => {
    if (!task || typeof task !== 'object' || !Array.isArray(task.returns)) return;
    task.returns.forEach((record, index) => {
      if (!record || typeof record !== 'object') return;
      const source = text(record.thicknessSource);
      if (!SOURCE_NAMES.has(source)) return;
      if (!cmlNameSet.has(text(record.cmlName))) return;
      if (!isIsoCalendarDate(record.doneDate)) return;
      const value = toFinite(record.measuredThickness);
      if (value == null || value <= 0) return;
      if (!returnsBySource.has(source)) returnsBySource.set(source, []);
      returnsBySource.get(source).push({
        doneDate: record.doneDate,
        recordedAt: text(record.recordedAt),
        returnId: text(record.returnId),
        returnSuffix: numericSuffix(record.returnId),
        rate: toFinite(record.currentRate),
        index
      });
    });
  });

  return THICKNESS_TREND_SOURCES.map(item => {
    const srcBars = bars.filter(bar => bar && bar.source === item.name).sort((a, b) => a.date.localeCompare(b.date));
    const count = srcBars.reduce((sum, bar) => sum + (Number.isFinite(bar.count) ? bar.count : 0), 0);
    const latestBar = srcBars.length ? srcBars[srcBars.length - 1] : null;
    const latestValue = latestBar ? toFinite(latestBar.min) : null;
    const latestDate = latestBar ? latestBar.date : '';
    const margin = (latestValue != null && minTmin != null) ? (latestValue - minTmin) : null;

    const srcReturns = (returnsBySource.get(item.name) || []).slice().sort(compareChain);
    const latestWithRate = srcReturns.length ? srcReturns[srcReturns.length - 1] : null;
    const latestRate = latestWithRate && latestWithRate.doneDate === latestDate ? latestWithRate.rate : null;

    return {
      name: item.name,
      color: item.color,
      count,
      latestDate,
      latestValue,
      minTmin,
      margin,
      latestRate
    };
  });
}

function renderThicknessTrendSvg(model, options = {}) {
  const m = model && typeof model === 'object' ? model : {};
  const opt = options && typeof options === 'object' ? options : {};
  const rawWidth = toFinite(opt.width);
  const rawHeight = toFinite(opt.height);
  const width = rawWidth != null && rawWidth > 0 ? rawWidth : 960;
  const height = rawHeight != null && rawHeight > 0 ? rawHeight : 360;
  const target = m.target && typeof m.target === 'object' ? m.target : {};
  const aria = `设备 ${text(target.equipmentId) || '—'} · 目标 ${text(target.label || target.id) || '—'} · 测厚点位及趋势（mm）`;

  const inputBars = Array.isArray(m.bars) ? m.bars : [];
  const bars = [];
  inputBars.forEach(bar => {
    if (!bar || typeof bar !== 'object') return;
    if (!isIsoCalendarDate(bar.date)) return;
    const min = toFinite(bar.min);
    const max = toFinite(bar.max);
    if (min == null || max == null || max < min) return;
    bars.push({
      date: bar.date,
      source: text(bar.source),
      color: SOURCE_COLORS.get(text(bar.source)) || text(bar.color) || '#8a95a1',
      min,
      max,
      count: (() => {
        const count = toFinite(bar.count);
        if (count != null && count > 0) return Math.floor(count);
        return Array.isArray(bar.readings) && bar.readings.length ? bar.readings.length : 1;
      })()
    });
  });
  if (!bars.length) {
    const inner = `<text x="${coord(width / 2)}" y="${coord(height / 2)}" text-anchor="middle" font-size="13" fill="#6b7a88">暂无已标明来源的测厚数据</text>`;
    return svgShell(width, height, aria, inner);
  }

  const dateSet = new Set();
  bars.forEach(bar => dateSet.add(bar.date));
  if (Array.isArray(m.dates)) m.dates.forEach(date => { if (isIsoCalendarDate(date)) dateSet.add(date); });
  const dates = Array.from(dateSet).sort();
  const days = dates.map(utcDays);
  const minDays = Math.min(...days);
  const maxDays = Math.max(...days);

  // 网格/坐标轴横跨 [axisL, axisR]；数据点中心对称分布在 [plotL, plotR]（中点严格 width/2），避免首日条形与纵轴刻度重叠
  const axisL = 68;
  const axisR = width - 24;
  const sideInset = Math.round(Math.max(124, Math.min(156, width * 0.125)));
  const plotL = sideInset;
  const plotR = width - sideInset;
  const padT = 40;
  const padB = 54;
  const plotW = Math.max(1, plotR - plotL);
  const plotH = Math.max(1, height - padT - padB);
  const singleDate = dates.length === 1 || minDays === maxDays;
  const xOf = date => (
    singleDate
      ? plotL + plotW / 2
      : plotL + ((utcDays(date) - minDays) / (maxDays - minDays)) * plotW
  );

  let yMin = toFinite(m.yDomain && m.yDomain.min);
  let yMax = toFinite(m.yDomain && m.yDomain.max);
  if (yMin == null || yMax == null || yMax <= yMin) {
    const computed = computeYDomain(bars.flatMap(bar => [bar.min, bar.max]));
    yMin = computed.min;
    yMax = computed.max;
  }
  const yOf = value => padT + ((yMax - value) / (yMax - yMin)) * plotH;

  const partsOut = [];
  partsOut.push(`<text x="12" y="18" font-size="12" fill="#5c6a77">厚度（mm）</text>`);
  for (let i = 0; i <= 4; i += 1) {
    const tickValue = yMax - ((yMax - yMin) * i) / 4;
    const y = padT + (plotH * i) / 4;
    partsOut.push(`<line x1="${coord(axisL)}" y1="${coord(y)}" x2="${coord(axisR)}" y2="${coord(y)}" stroke="${i === 4 ? '#cbd5de' : '#edf0f3'}" stroke-width="1"/>`);
    partsOut.push(`<text x="${coord(axisL - 8)}" y="${coord(y + 4)}" text-anchor="end" font-size="12" fill="#6b7a88">${escapeXml(tickValue.toFixed(2))}</text>`);
  }
  partsOut.push(`<line x1="${coord(axisL)}" y1="${coord(padT)}" x2="${coord(axisL)}" y2="${coord(padT + plotH)}" stroke="#e3e8ee" stroke-width="1"/>`);

  // 按日期绘制柔和的竖向虚线对齐辅助与底部刻度线
  dates.forEach(date => {
    const dx = xOf(date);
    partsOut.push(`<line x1="${coord(dx)}" y1="${coord(padT)}" x2="${coord(dx)}" y2="${coord(padT + plotH)}" stroke="#e8edf2" stroke-width="1" stroke-dasharray="3 3"/>`);
    partsOut.push(`<line x1="${coord(dx)}" y1="${coord(padT + plotH)}" x2="${coord(dx)}" y2="${coord(padT + plotH + 6)}" stroke="#b8c4cf" stroke-width="1"/>`);
  });

  const byDate = new Map();
  bars.forEach((bar, index) => {
    if (!byDate.has(bar.date)) byDate.set(bar.date, []);
    byDate.get(bar.date).push({ ...bar, index });
  });
  byDate.forEach(list => {
    list.sort((a, b) => {
      const ia = SOURCE_INDEX.has(a.source) ? SOURCE_INDEX.get(a.source) : 999;
      const ib = SOURCE_INDEX.has(b.source) ? SOURCE_INDEX.get(b.source) : 999;
      if (ia !== ib) return ia - ib;
      return a.index - b.index;
    });
  });

  const maxPerDay = Math.max(...Array.from(byDate.values()).map(list => list.length), 1);
  let minDateSpacing = plotW;
  if (dates.length > 1) {
    minDateSpacing = Infinity;
    for (let i = 1; i < dates.length; i += 1) {
      const d = xOf(dates[i]) - xOf(dates[i - 1]);
      if (d > 0 && d < minDateSpacing) minDateSpacing = d;
    }
    if (!Number.isFinite(minDateSpacing)) minDateSpacing = plotW;
  }
  const maxGroupBudget = width >= 1100 ? 152 : 116;
  const maxBarW = width >= 1100 ? 15 : 11;
  const maxGap = width >= 1100 ? 28 : 18;
  const groupBudget = dates.length === 1
    ? maxGroupBudget
    : Math.min(maxGroupBudget, Math.max(44, minDateSpacing * 0.78));
  const barW = Math.max(4, Math.min(maxBarW, groupBudget / (maxPerDay * 2.4)));
  const gap = maxPerDay > 1
    ? Math.max(3, Math.min(maxGap, (groupBudget - maxPerDay * barW) / (maxPerDay - 1)))
    : 0;

  const rawLabels = [];
  const barRects = [];

  dates.forEach(date => {
    const list = byDate.get(date) || [];
    if (!list.length) return;
    const x = xOf(date);
    const totalWidth = list.length * barW + Math.max(0, list.length - 1) * gap;
    const left = x - totalWidth / 2;
    list.forEach((bar, index) => {
      const barX = left + index * (barW + gap);
      const isSingle = bar.min === bar.max;
      let top = yOf(bar.max);
      let bottom = yOf(bar.min);
      const minH = isSingle ? 7 : 6;
      if (bottom - top < minH) {
        const center = (top + bottom) / 2;
        top = center - minH / 2;
        bottom = center + minH / 2;
      }
      const barHeight = Math.max(minH, bottom - top);
      const selectedBar = opt.selectedBar && typeof opt.selectedBar === 'object' ? opt.selectedBar : null;
      const isSelected = Boolean(selectedBar && selectedBar.source === bar.source && selectedBar.date === bar.date);
      const classAttr = isSelected ? ' class="is-selected"' : '';
      const title = `${bar.source} ${bar.date}：最厚 ${format2(bar.max)} mm，最薄 ${format2(bar.min)} mm，共 ${bar.count} 条`;
      barRects.push(`<rect data-thickness-bar${classAttr} x="${coord(barX)}" y="${coord(top)}" width="${coord(barW)}" height="${coord(barHeight)}" fill="${escapeXml(bar.color)}" rx="${isSingle ? '3.5' : '3'}" data-date="${escapeXml(bar.date)}" data-source="${escapeXml(bar.source)}" data-min="${escapeXml(attrNumber(bar.min))}" data-max="${escapeXml(attrNumber(bar.max))}" data-count="${bar.count}"><title>${escapeXml(title)}</title></rect>`);
      if (!isSingle) {
        barRects.push(`<line x1="${coord(barX - 2)}" y1="${coord(top)}" x2="${coord(barX + barW + 2)}" y2="${coord(top)}" stroke="${escapeXml(bar.color)}" stroke-width="1.5" stroke-linecap="round"/>`);
        barRects.push(`<line x1="${coord(barX - 2)}" y1="${coord(bottom)}" x2="${coord(barX + barW + 2)}" y2="${coord(bottom)}" stroke="${escapeXml(bar.color)}" stroke-width="1.5" stroke-linecap="round"/>`);
      }

      const labelX = barX + barW / 2;
      const barKey = `${date}\u0000${bar.source}\u0000${index}`;
      if (isSingle) {
        rawLabels.push({
          barKey, kind: 'single', date: bar.date, source: bar.source,
          x: labelX, y: Math.max(18, top - 7), anchorY: top - 7, barTop: top, barBottom: bottom,
          text: format2(bar.max)
        });
      } else {
        rawLabels.push({
          barKey, kind: 'max', date: bar.date, source: bar.source,
          x: labelX, y: Math.max(18, top - 7), anchorY: top - 7, barTop: top, barBottom: bottom,
          text: format2(bar.max)
        });
        rawLabels.push({
          barKey, kind: 'min', date: bar.date, source: bar.source,
          x: labelX, y: Math.min(padT + plotH - 4, bottom + 15), anchorY: bottom + 15, barTop: top, barBottom: bottom,
          text: format2(bar.min)
        });
      }
    });
  });

  // 确定性二维标签防重叠：优先上移 single/max、下移 min，并严格维持 max.y < min.y
  const COLLIDE_X = 34;
  const COLLIDE_Y = 14;
  const MIN_LABEL_Y = 16;
  const MAX_LABEL_Y = padT + plotH - 4;
  const placed = [];
  const sortedLabels = rawLabels.slice().sort((a, b) => (a.x - b.x) || (a.y - b.y));
  sortedLabels.forEach(lbl => {
    const collides = yVal => placed.some(p => Math.abs(p.x - lbl.x) < COLLIDE_X && Math.abs(p.y - yVal) < COLLIDE_Y);
    if (collides(lbl.y)) {
      let resolved = null;
      if (lbl.kind === 'min') {
        for (let step = 1; step <= 8; step += 1) {
          const cand = lbl.anchorY + step * 14;
          if (cand <= MAX_LABEL_Y && !collides(cand)) { resolved = cand; break; }
        }
        if (resolved == null) {
          for (let step = 1; step <= 8; step += 1) {
            const cand = lbl.anchorY - step * 14;
            if (cand >= MIN_LABEL_Y && !collides(cand)) { resolved = cand; break; }
          }
        }
      } else {
        for (let step = 1; step <= 8; step += 1) {
          const cand = lbl.anchorY - step * 14;
          if (cand >= MIN_LABEL_Y && !collides(cand)) { resolved = cand; break; }
        }
        if (resolved == null) {
          for (let step = 1; step <= 8; step += 1) {
            const cand = lbl.barBottom + 15 + (step - 1) * 14;
            if (cand <= MAX_LABEL_Y && !collides(cand)) { resolved = cand; break; }
          }
        }
      }
      if (resolved != null) lbl.y = resolved;
    }
    placed.push(lbl);
  });

  // 兜底保证每个范围条 max.y < min.y
  const labelByKey = new Map();
  sortedLabels.forEach(lbl => {
    if (!labelByKey.has(lbl.barKey)) labelByKey.set(lbl.barKey, {});
    labelByKey.get(lbl.barKey)[lbl.kind] = lbl;
  });
  labelByKey.forEach(pair => {
    if (pair.max && pair.min && pair.max.y >= pair.min.y) {
      pair.max.y = Math.max(MIN_LABEL_Y, pair.barTop ? pair.barTop - 7 : pair.min.y - 14);
      if (pair.max.y >= pair.min.y) {
        pair.min.y = Math.min(MAX_LABEL_Y, pair.max.y + 14);
      }
    }
  });

  partsOut.push(...barRects);
  sortedLabels.forEach(lbl => {
    partsOut.push(`<text x="${coord(lbl.x)}" y="${coord(lbl.y)}" text-anchor="middle" font-size="11.5" font-weight="500" fill="#3d4a56" data-date="${escapeXml(lbl.date)}" data-source="${escapeXml(lbl.source)}" data-range-label="${lbl.kind}">${escapeXml(lbl.text)}</text>`);
  });

  dates.forEach(date => {
    partsOut.push(`<text data-axis-date="${escapeXml(date)}" x="${coord(xOf(date))}" y="${coord(height - 22)}" text-anchor="middle" font-size="12" fill="#5c6a77">${escapeXml(date)}</text>`);
  });

  return svgShell(width, height, aria, partsOut.join(''));
}

export {
  THICKNESS_TREND_SOURCES,
  thicknessTrendTargets,
  buildThicknessTrend,
  buildSourceLatestSummary,
  resolveMinTmin,
  renderThicknessTrendSvg,
  sourcePreviousMeasurement,
  thicknessCmlOptionText
};
