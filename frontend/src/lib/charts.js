/* ============================================================
   Minimal SVG chart helpers (no external dependencies)
   ============================================================ */
const Charts = (() => {
  const NS = 'http://www.w3.org/2000/svg';

  function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  /** Vertical stacked bars. series: [{name,color,values[]}] */
  function stackedBar(labels, series, opt = {}) {
    const w = opt.width || 640, h = opt.height || 220;
    const pad = { l: 40, r: 10, t: 12, b: opt.rotate ? 96 : 30 };
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    const max = opt.max || Math.max(1, ...labels.map((_, i) => series.reduce((a, s) => a + (s.values[i] || 0), 0)));
    const ceilMax = Math.max(1, Math.ceil(max));
    const steps = ceilMax <= 4 ? ceilMax : 4;
    const axisMax = ceilMax <= 4 ? ceilMax : Math.ceil(ceilMax / steps) * steps;
    const bw = iw / labels.length;
    const barW = Math.max(3, bw * 0.62);
    let out = `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" preserveAspectRatio="none" role="img">`;
    // gridlines
    for (let i = 0; i <= steps; i++) {
      const y = pad.t + ih - (ih * i / steps);
      out += `<line x1="${pad.l}" y1="${y}" x2="${w - pad.r}" y2="${y}" stroke="#eef1f4" stroke-width="1"/>`;
      out += `<text x="${pad.l - 7}" y="${y + 4}" text-anchor="end" font-size="11.5" fill="#5c6a77">${Math.round(axisMax * i / steps)}</text>`;
    }
    labels.forEach((lab, i) => {
      let acc = 0;
      const x = pad.l + bw * i + (bw - barW) / 2;
      series.forEach(s => {
        const v = s.values[i] || 0;
        if (!v) return;
        const bh = ih * v / axisMax;
        const y = pad.t + ih - (ih * (acc + v) / axisMax);
        out += `<rect x="${x}" y="${y}" width="${barW}" height="${Math.max(1, bh)}" fill="${s.color}"><title>${esc(lab)} · ${esc(s.name)}: ${v}</title></rect>`;
        acc += v;
      });
      if (opt.rotate) {
        out += `<text transform="translate(${pad.l + bw * i + bw / 2},${h - pad.b + 14}) rotate(-52)" font-size="11.5" fill="#5c6a77" text-anchor="end">${esc(lab)}</text>`;
      } else {
        out += `<text x="${pad.l + bw * i + bw / 2}" y="${h - pad.b + 16}" font-size="11.5" fill="#5c6a77" text-anchor="middle">${esc(lab)}</text>`;
      }
    });
    out += `<line x1="${pad.l}" y1="${pad.t + ih}" x2="${w - pad.r}" y2="${pad.t + ih}" stroke="#dfe4e8"/>`;
    out += '</svg>';
    return out;
  }

  /** Area / line chart */
  function area(values, opt = {}) {
    const w = opt.width || 640, h = opt.height || 200;
    const pad = { l: 40, r: 10, t: 12, b: 28 };
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    const max = opt.max || Math.max(...values) * 1.08;
    const min = opt.min || 0;
    const step = iw / (values.length - 1 || 1);
    const pts = values.map((v, i) => [pad.l + step * i, pad.t + ih - ih * (v - min) / (max - min)]);
    const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
    const areaPath = line + ` L${pts[pts.length - 1][0].toFixed(1)} ${pad.t + ih} L${pad.l} ${pad.t + ih} Z`;
    let out = `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" preserveAspectRatio="none">`;
    for (let i = 0; i <= 3; i++) {
      const y = pad.t + ih - ih * i / 3;
      out += `<line x1="${pad.l}" y1="${y}" x2="${w - pad.r}" y2="${y}" stroke="#eef1f4"/>`;
      out += `<text x="${pad.l - 7}" y="${y + 4}" text-anchor="end" font-size="11.5" fill="#5c6a77">${Math.round(min + (max - min) * i / 3)}</text>`;
    }
    out += `<path d="${areaPath}" fill="${opt.fill || 'rgba(91,155,213,.20)'}"/>`;
    out += `<path d="${line}" fill="none" stroke="${opt.color || '#5b9bd5'}" stroke-width="1.6"/>`;
    (opt.marks || []).forEach(m => {
      const i = m.index, p = pts[i];
      out += `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="${opt.color || '#5b9bd5'}" stroke="#fff"/>`;
      if (m.label) out += `<text x="${p[0]}" y="${p[1] - 8}" font-size="11.5" fill="#5c6a77" text-anchor="middle">${esc(m.label)}</text>`;
    });
    out += '</svg>';
    return out;
  }

  /** Horizontal bars for a single series */
  function barsH(items, opt = {}) {
    const w = opt.width || 360, rowH = opt.rowH || 26, h = items.length * rowH + 10;
    const max = Math.max(...items.map(i => i.value)) || 1;
    const labelW = opt.labelW || 116;
    let out = `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}">`;
    items.forEach((it, i) => {
      const y = i * rowH + 4;
      const bw = (w - labelW - 44) * it.value / max;
      out += `<text x="0" y="${y + 14}" font-size="12" fill="#4a5560">${esc(it.label)}</text>`;
      out += `<rect x="${labelW}" y="${y + 4}" width="${Math.max(1, bw)}" height="13" fill="${it.color || '#5b9bd5'}"/>`;
      out += `<text x="${labelW + bw + 6}" y="${y + 14}" font-size="11.5" fill="#5c6a77">${it.value}</text>`;
    });
    out += '</svg>';
    return out;
  }

  /** Scatter (for EVA probability plot) */
  function scatter(points, opt = {}) {
    const w = opt.width || 460, h = opt.height || 260;
    const pad = 34;
    const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const sx = x => pad + (w - pad * 1.4) * (x - minX) / (maxX - minX || 1);
    const sy = y => h - pad - (h - pad * 1.6) * (y - minY) / (maxY - minY || 1);
    let out = `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}">`;
    out += `<rect x="${pad}" y="10" width="${w - pad * 1.4}" height="${h - pad * 1.6}" fill="#fcfdfe" stroke="#e6eaee"/>`;
    // fit line
    out += `<line x1="${sx(minX)}" y1="${sy(minY)}" x2="${sx(maxX)}" y2="${sy(maxY)}" stroke="#c0504d" stroke-width="1.2" stroke-dasharray="4 3"/>`;
    points.forEach(p => { out += `<circle cx="${sx(p[0])}" cy="${sy(p[1])}" r="2.4" fill="#3f7fb8"/>`; });
    out += `<text x="${w / 2}" y="${h - 6}" font-size="12" fill="#5c6a77" text-anchor="middle">${esc(opt.xLabel || '')}</text>`;
    out += `<text x="12" y="${h / 2}" font-size="12" fill="#5c6a77" transform="rotate(-90 12 ${h / 2})" text-anchor="middle">${esc(opt.yLabel || '')}</text>`;
    out += '</svg>';
    return out;
  }

  /** Histogram */
  function histogram(values, opt = {}) {
    const w = opt.width || 460, h = opt.height || 240, pad = 30;
    const bins = opt.bins || 8;
    const min = Math.min(...values), max = Math.max(...values);
    const bw = (max - min) / bins || 1;
    const counts = new Array(bins).fill(0);
    values.forEach(v => { let i = Math.floor((v - min) / bw); if (i >= bins) i = bins - 1; if (i < 0) i = 0; counts[i]++; });
    const cmax = Math.max(...counts);
    const iw = w - pad * 1.4, ih = h - pad * 1.8;
    const barW = iw / bins;
    let out = `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}">`;
    counts.forEach((c, i) => {
      const bh = ih * c / (cmax || 1);
      out += `<rect x="${pad + i * barW + 2}" y="${h - pad - bh}" width="${barW - 4}" height="${bh}" fill="#7fa9cf" stroke="#5b8fbd"/>`;
    });
    out += `<line x1="${pad}" y1="${h - pad}" x2="${w - 10}" y2="${h - pad}" stroke="#cfd6dc"/>`;
    out += `<text x="${pad}" y="${h - pad + 14}" font-size="11.5" fill="#5c6a77">${min.toFixed(2)}</text>`;
    out += `<text x="${w - 12}" y="${h - pad + 14}" font-size="11.5" fill="#5c6a77" text-anchor="end">${max.toFixed(2)}</text>`;
    out += '</svg>';
    return out;
  }

  return { stackedBar, area, barsH, scatter, histogram };
})();

export default Charts;
