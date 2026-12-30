/* iow-trends —— 工艺 IOW 近 4 个完整自然周趋势纯数据模型 + 纯 SVG 范围条图（无 DOM、无外部依赖） */
import { evaluateIowMonthly4Weeks, nearestRankPercentile } from './corrosion-alerts.js';

function text(value) {
  return String(value == null ? '' : value).trim();
}

function toFinite(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function escapeXml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

function coord(value) {
  if (!Number.isFinite(value)) return '0';
  return String(Number(value.toFixed(2)));
}

function fmtNum(value) {
  if (!Number.isFinite(value)) return '—';
  const rounded = Number(value.toFixed(2));
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0$/, '');
}

function formatRangePair(low, high, unit) {
  const lo = toFinite(low);
  const hi = toFinite(high);
  const u = text(unit) ? ` ${text(unit)}` : '';
  if (lo != null && hi != null) return `${fmtNum(lo)}–${fmtNum(hi)}${u}`;
  if (lo != null) return `≥ ${fmtNum(lo)}${u}`;
  if (hi != null) return `≤ ${fmtNum(hi)}${u}`;
  return '';
}

function formatSeriesLimits(series) {
  const unit = text(series && series.unit);
  const parts = [];
  const integrity = formatRangePair(series && series.iMin, series && series.iMax, unit);
  const target = formatRangePair(series && series.tMin, series && series.tMax, unit);
  if (integrity) parts.push(`完整性 ${integrity}`);
  if (target) parts.push(`目标 ${target}`);
  return parts.length ? parts.join(' / ') : '待配置限值';
}

function normalizeRealWeek(w, index) {
  if (!w || typeof w !== 'object') {
    return {
      label: `W${49 + index}`,
      span: '',
      valid: false,
      hasExcursion: false,
      rawLow: null,
      rawHigh: null,
      robustLow: null,
      robustHigh: null,
      sampleCount: 0
    };
  }
  let rawLow = toFinite(w.rawMin ?? w.rawLow);
  let rawHigh = toFinite(w.rawMax ?? w.rawHigh);
  let robustLow = toFinite(w.robustLow);
  let robustHigh = toFinite(w.robustHigh);
  let sampleCount = toFinite(w.sampleCount);

  if (Array.isArray(w.samples)) {
    const nums = w.samples.map(toFinite).filter(v => v != null).sort((a, b) => a - b);
    sampleCount = nums.length;
    if (nums.length > 0) {
      if (rawLow == null) rawLow = nums[0];
      if (rawHigh == null) rawHigh = nums[nums.length - 1];
      if (nums.length >= 20) {
        if (robustLow == null) robustLow = nearestRankPercentile(nums, 5);
        if (robustHigh == null) robustHigh = nearestRankPercentile(nums, 95);
      } else {
        if (robustLow == null) robustLow = nums[0];
        if (robustHigh == null) robustHigh = nums[nums.length - 1];
      }
    }
  }
  if (rawLow == null && robustLow != null) rawLow = robustLow;
  if (rawHigh == null && robustHigh != null) rawHigh = robustHigh;
  if (robustLow == null && rawLow != null) robustLow = rawLow;
  if (robustHigh == null && rawHigh != null) robustHigh = rawHigh;
  if (rawLow != null && rawHigh != null && rawHigh < rawLow) {
    const tmp = rawLow;
    rawLow = rawHigh;
    rawHigh = tmp;
  }

  const explicitInvalid = w.valid === false;
  const valid = !explicitInvalid && rawLow != null && rawHigh != null;

  return {
    label: text(w.label || w.week || `W${49 + index}`),
    span: text(w.span || w.dateRange || ''),
    valid,
    hasExcursion: valid && Boolean(w.hasExcursion),
    rawLow: valid ? rawLow : null,
    rawHigh: valid ? rawHigh : null,
    robustLow: valid ? robustLow : null,
    robustHigh: valid ? robustHigh : null,
    sampleCount: sampleCount != null && sampleCount >= 0 ? Math.floor(sampleCount) : 0
  };
}

function buildMockIowSpec(raw, variable, unit) {
  const realIMin = toFinite(raw && raw.iMin);
  const realIMax = toFinite(raw && raw.iMax);
  const realTMin = toFinite(raw && raw.tMin);
  const realTMax = toFinite(raw && raw.tMax);
  const spans = ['11-30~12-06', '12-07~12-13', '12-14~12-20', '12-21~12-27'];

  if (/ph/i.test(variable)) {
    const iMin = realIMin != null ? realIMin : 6.0;
    const iMax = realIMax != null ? realIMax : 9.0;
    const tMin = realTMin != null ? realTMin : 6.5;
    const tMax = realTMax != null ? realTMax : 8.5;
    return {
      unit: unit || 'pH',
      iMin, iMax, tMin, tMax,
      weeks: [
        { label: 'W49', span: spans[0], valid: true, hasExcursion: false, rawLow: 6.9, rawHigh: 7.8, robustLow: 7.0, robustHigh: 7.7, sampleCount: 168 },
        { label: 'W50', span: spans[1], valid: true, hasExcursion: false, rawLow: 6.7, rawHigh: 7.5, robustLow: 6.8, robustHigh: 7.4, sampleCount: 168 },
        { label: 'W51', span: spans[2], valid: true, hasExcursion: false, rawLow: 6.2, rawHigh: 7.1, robustLow: 6.3, robustHigh: 7.0, sampleCount: 168 },
        { label: 'W52', span: spans[3], valid: true, hasExcursion: true, rawLow: 5.5, rawHigh: 6.4, robustLow: 5.6, robustHigh: 6.3, sampleCount: 168 }
      ]
    };
  }

  if (/cl|氯/i.test(variable)) {
    const iMax = realIMax != null ? realIMax : 50;
    const tMax = realTMax != null ? realTMax : 35;
    const scale = iMax > 0 ? iMax / 50 : 1;
    const r = v => Number((v * scale).toFixed(2));
    return {
      unit: unit || 'mg/L',
      iMin: realIMin, iMax, tMin: realTMin, tMax,
      weeks: [
        { label: 'W49', span: spans[0], valid: true, hasExcursion: false, rawLow: r(18), rawHigh: r(34), robustLow: r(20), robustHigh: r(32), sampleCount: 168 },
        { label: 'W50', span: spans[1], valid: true, hasExcursion: true, rawLow: r(38), rawHigh: r(56), robustLow: r(40), robustHigh: r(54), sampleCount: 168 },
        { label: 'W51', span: spans[2], valid: true, hasExcursion: true, rawLow: r(42), rawHigh: r(61), robustLow: r(44), robustHigh: r(58), sampleCount: 168 },
        { label: 'W52', span: spans[3], valid: true, hasExcursion: true, rawLow: r(46), rawHigh: r(68), robustLow: r(48), robustHigh: r(65), sampleCount: 168 }
      ]
    };
  }

  const iMax = realIMax != null ? realIMax : 100;
  const tMax = realTMax != null ? realTMax : Number((iMax * 0.85).toFixed(2));
  const scale = iMax > 0 ? iMax / 100 : 1;
  const r = v => Number((v * scale).toFixed(2));
  return {
    unit,
    iMin: realIMin, iMax, tMin: realTMin, tMax,
    weeks: [
      { label: 'W49', span: spans[0], valid: false, hasExcursion: false },
      { label: 'W50', span: spans[1], valid: true, hasExcursion: false, rawLow: r(60), rawHigh: r(76), robustLow: r(62), robustHigh: r(74), sampleCount: 168 },
      { label: 'W51', span: spans[2], valid: true, hasExcursion: false, rawLow: r(68), rawHigh: r(84), robustLow: r(70), robustHigh: r(82), sampleCount: 168 },
      { label: 'W52', span: spans[3], valid: true, hasExcursion: false, rawLow: r(75), rawHigh: r(94), robustLow: r(78), robustHigh: r(92), sampleCount: 168 }
    ]
  };
}

function resolveIowChartSeries(iowRow) {
  const row = iowRow && typeof iowRow === 'object' ? iowRow : {};
  const raw = row.raw && typeof row.raw === 'object' ? row.raw : row;
  const id = text(row.id || raw.id);
  const variable = text(row.variable || raw.variable || id);
  const unit = text(row.unit || raw.unit);
  const realValue = text(row.value != null ? row.value : raw.value);
  const realStatus = text(row.status || raw.status || '未接 PI');

  const rawList = Array.isArray(raw.weeklySeries)
    ? raw.weeklySeries
    : (Array.isArray(raw.weeks) ? raw.weeks : []);
  const completeRaw = rawList.filter(w => w && !w.inProgress).slice(-4);
  const normalizedReal = completeRaw.map(normalizeRealWeek);
  const hasRealContent = normalizedReal.some(w => w.valid);

  if (hasRealContent) {
    const iMin = toFinite(raw.iMin);
    const iMax = toFinite(raw.iMax);
    const tMin = toFinite(raw.tMin);
    const tMax = toFinite(raw.tMax);
    const evalResult = evaluateIowMonthly4Weeks(raw);
    const weeks = normalizedReal;
    return {
      isMock: false,
      id,
      variable,
      unit,
      iMin, iMax, tMin, tMax,
      limitText: formatSeriesLimits({ unit, iMin, iMax, tMin, tMax }),
      weeks,
      evalResult,
      realValue,
      realStatus
    };
  }

  // 方式 A：未接 PI 时序前使用明确标注的 PI-模拟 近 4 个完整自然周预览数据，仍经真实 evaluateIowMonthly4Weeks 计算判定
  const spec = buildMockIowSpec(raw, variable, unit);
  const evalResult = evaluateIowMonthly4Weeks({
    ...raw,
    iMin: spec.iMin,
    iMax: spec.iMax,
    tMin: spec.tMin,
    tMax: spec.tMax,
    weeklySeries: spec.weeks
  });
  return {
    isMock: true,
    id,
    variable,
    unit: spec.unit,
    iMin: spec.iMin,
    iMax: spec.iMax,
    tMin: spec.tMin,
    tMax: spec.tMax,
    limitText: formatSeriesLimits(spec),
    weeks: spec.weeks.map((w, idx) => normalizeRealWeek(w, idx)),
    evalResult,
    realValue,
    realStatus
  };
}

function computeIowYDomain(series) {
  const vals = [];
  (Array.isArray(series.weeks) ? series.weeks : []).forEach(w => {
    if (w && w.valid) {
      if (w.rawLow != null) vals.push(w.rawLow);
      if (w.rawHigh != null) vals.push(w.rawHigh);
    }
  });
  const iMax = toFinite(series.iMax);
  const iMin = toFinite(series.iMin);
  const tMax = toFinite(series.tMax);
  const tMin = toFinite(series.tMin);
  if (iMax != null) { vals.push(iMax); vals.push(iMax * 1.10); }
  if (iMin != null) { vals.push(iMin); vals.push(iMin * 0.90); }
  if (tMax != null) vals.push(tMax);
  if (tMin != null) vals.push(tMin);

  if (!vals.length) return { min: 0, max: 100 };
  let min = Math.min(...vals);
  let max = Math.max(...vals);
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: 0, max: 100 };
  if (min === max) return { min: min - 1, max: max + 1 };
  const pad = Math.max(0.15, (max - min) * 0.12);
  return { min: min - pad, max: max + pad };
}

function isTargetBreached(w, series) {
  if (!w || !w.valid) return false;
  const tMax = toFinite(series.tMax);
  const tMin = toFinite(series.tMin);
  if (tMax != null && w.rawHigh != null && w.rawHigh > tMax) return true;
  if (tMin != null && w.rawLow != null && w.rawLow < tMin) return true;
  return false;
}

function renderIowTrendSvg(series, options = {}) {
  const s = series && typeof series === 'object' ? series : {};
  const opt = options && typeof options === 'object' ? options : {};
  const rawW = toFinite(opt.width);
  const rawH = toFinite(opt.height);
  const width = rawW != null && rawW > 0 ? rawW : 1280;
  const height = rawH != null && rawH > 0 ? rawH : 340;
  const unit = text(s.unit) || '数值';
  const aria = `工艺 IOW ${text(s.id) || '—'} · ${text(s.variable) || '参数'} · 近 4 周趋势（${unit}）`;

  const weeks = Array.isArray(s.weeks) ? s.weeks.slice(-4) : [];
  if (!weeks.length) {
    return `<svg class="eqd-iow-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="${escapeXml(aria)}"><text x="${coord(width / 2)}" y="${coord(height / 2)}" text-anchor="middle" font-size="13" fill="#6b7a88">暂无近 4 周时序数据</text></svg>`;
  }

  const axisL = 72;
  const axisR = width - 98;
  const padT = 36;
  const padB = 64;
  const plotH = Math.max(1, height - padT - padB);
  const plotW = Math.max(1, axisR - axisL);
  const colW = plotW / weeks.length;

  const { min: yMin, max: yMax } = computeIowYDomain(s);
  const yOf = val => padT + ((yMax - val) / (yMax - yMin)) * plotH;
  const clampY = y => Math.max(padT, Math.min(padT + plotH, y));

  const out = [];
  out.push(`<text x="14" y="20" font-size="12" fill="#5c6a77">${escapeXml(unit)}</text>`);

  // 越限侧淡红阴影带
  const iMax = toFinite(s.iMax);
  const iMin = toFinite(s.iMin);
  const tMax = toFinite(s.tMax);
  const tMin = toFinite(s.tMin);
  if (iMax != null) {
    const yTop = clampY(yOf(iMax));
    if (yTop > padT) {
      out.push(`<rect x="${coord(axisL)}" y="${coord(padT)}" width="${coord(plotW)}" height="${coord(yTop - padT)}" fill="#d9534f" fill-opacity="0.07"/>`);
    }
  }
  if (iMin != null) {
    const yBot = clampY(yOf(iMin));
    if (padT + plotH > yBot) {
      out.push(`<rect x="${coord(axisL)}" y="${coord(yBot)}" width="${coord(plotW)}" height="${coord(padT + plotH - yBot)}" fill="#d9534f" fill-opacity="0.07"/>`);
    }
  }

  // 横向网格与纵轴刻度
  for (let i = 0; i <= 4; i += 1) {
    const val = yMax - ((yMax - yMin) * i) / 4;
    const y = padT + (plotH * i) / 4;
    out.push(`<line x1="${coord(axisL)}" y1="${coord(y)}" x2="${coord(axisR)}" y2="${coord(y)}" stroke="${i === 4 ? '#cbd5de' : '#edf0f3'}" stroke-width="1"/>`);
    out.push(`<text x="${coord(axisL - 10)}" y="${coord(y + 4)}" text-anchor="end" font-size="12" fill="#6b7a88">${escapeXml(val.toFixed(2))}</text>`);
  }
  out.push(`<line x1="${coord(axisL)}" y1="${coord(padT)}" x2="${coord(axisL)}" y2="${coord(padT + plotH)}" stroke="#e3e8ee" stroke-width="1"/>`);

  // 限值虚线与右侧标签
  const limitLines = [];
  if (iMax != null) {
    limitLines.push({ y: yOf(iMax), color: '#d9534f', dash: '6 4', width: 1.5, label: `完整性上限 ${fmtNum(iMax)}`, kind: 'iMax' });
    limitLines.push({ y: yOf(iMax * 1.10), color: '#e59a98', dash: '2 4', width: 1, label: `A2 +10% ${fmtNum(iMax * 1.10)}`, kind: 'a2Max' });
  }
  if (tMax != null) {
    limitLines.push({ y: yOf(tMax), color: '#e08a1e', dash: '5 4', width: 1.2, label: `目标上限 ${fmtNum(tMax)}`, kind: 'tMax' });
  }
  if (tMin != null) {
    limitLines.push({ y: yOf(tMin), color: '#e08a1e', dash: '5 4', width: 1.2, label: `目标下限 ${fmtNum(tMin)}`, kind: 'tMin' });
  }
  if (iMin != null) {
    limitLines.push({ y: yOf(iMin), color: '#d9534f', dash: '6 4', width: 1.5, label: `完整性下限 ${fmtNum(iMin)}`, kind: 'iMin' });
    limitLines.push({ y: yOf(iMin * 0.90), color: '#e59a98', dash: '2 4', width: 1, label: `A2 -10% ${fmtNum(iMin * 0.90)}`, kind: 'a2Min' });
  }

  const placedLimitLabelYs = [];
  limitLines.sort((a, b) => a.y - b.y).forEach(line => {
    if (line.y < padT - 1 || line.y > padT + plotH + 1) return;
    out.push(`<line data-limit-line="${line.kind}" x1="${coord(axisL)}" y1="${coord(line.y)}" x2="${coord(axisR)}" y2="${coord(line.y)}" stroke="${line.color}" stroke-width="${line.width}" stroke-dasharray="${line.dash}"/>`);
    let ly = line.y + 4;
    placedLimitLabelYs.forEach(py => {
      if (Math.abs(ly - py) < 13) ly = py + 13;
    });
    ly = Math.max(padT + 8, Math.min(padT + plotH + 4, ly));
    placedLimitLabelYs.push(ly);
    out.push(`<text x="${coord(axisR + 6)}" y="${coord(ly)}" font-size="10.5" fill="${line.color}" font-weight="500">${escapeXml(line.label)}</text>`);
  });

  // 4 周范围条 / 缺数据留空（绝不补 0）
  const barW = 28;
  weeks.forEach((w, idx) => {
    const cx = axisL + colW * (idx + 0.5);

    if (!w.valid) {
      out.push(`<text data-week-missing="${escapeXml(w.label)}" x="${coord(cx)}" y="${coord(padT + plotH / 2)}" text-anchor="middle" font-size="12" fill="#8b98a5">缺数据</text>`);
    } else {
      const targetHit = isTargetBreached(w, s);
      const color = w.hasExcursion ? '#d9534f' : (targetHit ? '#e08a1e' : '#2b7cd3');
      let top = yOf(w.rawHigh);
      let bottom = yOf(w.rawLow);
      if (bottom - top < 8) {
        const mid = (top + bottom) / 2;
        top = mid - 4;
        bottom = mid + 4;
      }
      const bh = Math.max(8, bottom - top);
      const statusText = w.hasExcursion ? '越限' : (targetHit ? '超目标' : '正常');
      const tip = [
        `${w.label}${w.span ? `（${w.span}）` : ''} · ${statusText}`,
        `原始范围：${fmtNum(w.rawLow)}–${fmtNum(w.rawHigh)} ${unit}`,
        w.robustLow != null && w.robustHigh != null ? `稳健值 P5/P95：${fmtNum(w.robustLow)}–${fmtNum(w.robustHigh)} ${unit}` : '',
        w.sampleCount ? `样本数：${w.sampleCount}` : ''
      ].filter(Boolean).join(' · ');

      out.push(`<rect data-iow-bar="${escapeXml(w.label)}" x="${coord(cx - barW / 2)}" y="${coord(top)}" width="${barW}" height="${coord(bh)}" fill="${color}" rx="4" data-excursion="${w.hasExcursion ? 'true' : 'false'}"><title>${escapeXml(tip)}</title></rect>`);
      out.push(`<line x1="${coord(cx - barW / 2 - 4)}" y1="${coord(top)}" x2="${coord(cx + barW / 2 + 4)}" y2="${coord(top)}" stroke="${color}" stroke-width="2" stroke-linecap="round"/>`);
      out.push(`<line x1="${coord(cx - barW / 2 - 4)}" y1="${coord(bottom)}" x2="${coord(cx + barW / 2 + 4)}" y2="${coord(bottom)}" stroke="${color}" stroke-width="2" stroke-linecap="round"/>`);
      // P95 / P5 稳健值刻度
      if (w.robustHigh != null && w.robustHigh < w.rawHigh && w.robustHigh > w.rawLow) {
        const ry = yOf(w.robustHigh);
        out.push(`<line x1="${coord(cx - barW / 2 + 3)}" y1="${coord(ry)}" x2="${coord(cx + barW / 2 - 3)}" y2="${coord(ry)}" stroke="#ffffff" stroke-opacity="0.85" stroke-width="1.5"/>`);
      }
      if (w.robustLow != null && w.robustLow > w.rawLow && w.robustLow < w.rawHigh) {
        const ry = yOf(w.robustLow);
        out.push(`<line x1="${coord(cx - barW / 2 + 3)}" y1="${coord(ry)}" x2="${coord(cx + barW / 2 - 3)}" y2="${coord(ry)}" stroke="#ffffff" stroke-opacity="0.85" stroke-width="1.5"/>`);
      }

      const hiY = Math.max(padT + 11, top - 8);
      const loY = Math.min(padT + plotH - 4, bottom + 16);
      out.push(`<text x="${coord(cx)}" y="${coord(hiY)}" text-anchor="middle" font-size="11.5" font-weight="600" fill="#2c3b49">${escapeXml(fmtNum(w.rawHigh))}</text>`);
      if (Math.abs(loY - hiY) >= 16) {
        out.push(`<text x="${coord(cx)}" y="${coord(loY)}" text-anchor="middle" font-size="11.5" font-weight="500" fill="#4a5866">${escapeXml(fmtNum(w.rawLow))}</text>`);
      }
    }

    // 底部周刻度与状态
    out.push(`<line x1="${coord(cx)}" y1="${coord(padT + plotH)}" x2="${coord(cx)}" y2="${coord(padT + plotH + 6)}" stroke="#b8c4cf" stroke-width="1"/>`);
    out.push(`<text data-iow-week="${escapeXml(w.label)}" x="${coord(cx)}" y="${coord(height - 38)}" text-anchor="middle" font-size="12" font-weight="600" fill="#3a4956">${escapeXml(w.label)}</text>`);
    if (w.span) {
      out.push(`<text x="${coord(cx)}" y="${coord(height - 23)}" text-anchor="middle" font-size="11" fill="#6b7a88">${escapeXml(w.span)}</text>`);
    }
    const badgeText = !w.valid ? '缺数据' : (w.hasExcursion ? '越限' : (isTargetBreached(w, s) ? '超目标' : '正常'));
    const badgeColor = !w.valid ? '#8b98a5' : (w.hasExcursion ? '#b63e3a' : (isTargetBreached(w, s) ? '#9d6506' : '#4a7d20'));
    out.push(`<text x="${coord(cx)}" y="${coord(height - 7)}" text-anchor="middle" font-size="11" font-weight="600" fill="${badgeColor}">${escapeXml(badgeText)}</text>`);
  });

  return `<svg class="eqd-iow-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="${escapeXml(aria)}">${out.join('')}</svg>`;
}

export { resolveIowChartSeries, renderIowTrendSvg, computeIowYDomain };
