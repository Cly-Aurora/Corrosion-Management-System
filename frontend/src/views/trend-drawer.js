/* trend-drawer —— 可复用的四来源独立测厚趋势滑出抽屉（纯 HTML/SVG，无直接 DOM 绑定） */
import { ALERT_SOURCES } from '../core/corrosion-alerts.js';
import { esc } from '../core/ui.js';

function buildBadActorTrendSvg(seriesBySource, tmin, hiddenSources = {}) {
  const data = seriesBySource && typeof seriesBySource === 'object' ? seriesBySource : {};
  const W = 540;
  const H = 230;
  const padL = 48;
  const padR = 16;
  const padT = 18;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const allDates = [];
  const visibleValues = [];
  ALERT_SOURCES.forEach(src => {
    const pts = Array.isArray(data[src.name]) ? data[src.name] : [];
    pts.forEach(p => {
      const ts = Date.parse(p.date);
      if (Number.isFinite(ts)) allDates.push(ts);
      if (!hiddenSources[src.name] && Number.isFinite(Number(p.thk))) {
        visibleValues.push(Number(p.thk));
      }
    });
  });

  if (tmin != null && Number.isFinite(Number(tmin))) {
    visibleValues.push(Number(tmin));
  }
  if (!allDates.length || !visibleValues.length) {
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="四来源独立测厚趋势"><text x="${W / 2}" y="${H / 2}" text-anchor="middle" font-size="13" fill="#6b7a88">暂无可展示的同源测厚曲线</text></svg>`;
  }

  const minV = Math.min(...visibleValues);
  const maxV = Math.max(...visibleValues);
  const padV = Math.max(0.25, (maxV - minV) * 0.16);
  const yMin = minV - padV;
  const yMax = maxV + padV;

  const tMin = Math.min(...allDates);
  const tMax = Math.max(...allDates);
  const singleDate = tMin === tMax;
  const xOf = dateStr => (
    singleDate
      ? padL + plotW / 2
      : padL + ((Date.parse(dateStr) - tMin) / Math.max(1, tMax - tMin)) * plotW
  );
  const yOf = val => padT + plotH - ((Number(val) - yMin) / Math.max(0.01, yMax - yMin)) * plotH;

  let grid = '';
  const steps = 4;
  for (let i = 0; i <= steps; i += 1) {
    const val = yMin + ((yMax - yMin) / steps) * i;
    const y = yOf(val);
    grid += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#edf1f5" stroke-dasharray="${i === 0 ? '' : '3,3'}"/>`
      + `<text x="${padL - 6}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#6b7a88" font-family="Consolas,monospace">${val.toFixed(2)}</text>`;
  }

  const uniqDates = Array.from(new Set(
    ALERT_SOURCES.flatMap(src => (Array.isArray(data[src.name]) ? data[src.name] : []).map(p => p.date))
  )).sort();
  const xTicks = uniqDates.length <= 5
    ? uniqDates
    : [uniqDates[0], uniqDates[Math.floor(uniqDates.length / 2)], uniqDates[uniqDates.length - 1]];
  xTicks.forEach(d => {
    grid += `<text x="${xOf(d).toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="11" fill="#6b7a88" font-family="Consolas,monospace">${esc(d)}</text>`;
  });

  let tminLine = '';
  if (tmin != null && Number.isFinite(Number(tmin))) {
    const ty = yOf(Number(tmin));
    tminLine = `<line data-tmin-line x1="${padL}" y1="${ty.toFixed(1)}" x2="${W - padR}" y2="${ty.toFixed(1)}" stroke="#d9534f" stroke-width="1.5" stroke-dasharray="5,4"/>`
      + `<text x="${W - padR - 2}" y="${(ty - 4).toFixed(1)}" text-anchor="end" font-size="11" font-weight="600" fill="#b63e3a" font-family="Consolas,monospace">Tmin ${Number(tmin).toFixed(2)} mm</text>`;
  }

  let paths = '';
  let dots = '';
  ALERT_SOURCES.forEach(src => {
    if (hiddenSources[src.name]) return;
    const pts = Array.isArray(data[src.name]) ? data[src.name] : [];
    if (!pts.length) return;
    const dAttr = pts.map((p, idx) =>
      `${idx === 0 ? 'M' : 'L'}${xOf(p.date).toFixed(1)},${yOf(p.thk).toFixed(1)}`
    ).join(' ');
    paths += `<path data-trend-source="${esc(src.name)}" d="${dAttr}" fill="none" stroke="${src.color}" stroke-width="2" stroke-linejoin="round"/>`;
    pts.forEach(p => {
      const rateTxt = p.rate != null ? `${Number(p.rate).toFixed(3)} mm/y` : '基线';
      const tip = `${src.name} · ${p.date} · ${Number(p.thk).toFixed(2)} mm · ${rateTxt}`;
      dots += `<circle cx="${xOf(p.date).toFixed(1)}" cy="${yOf(p.thk).toFixed(1)}" r="4.2" fill="#fff" stroke="${src.color}" stroke-width="2"><title>${esc(tip)}</title></circle>`;
    });
  });

  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="四来源独立测厚趋势">${grid}${tminLine}${paths}${dots}</svg>`;
}

function renderTrendDrawerHTML(row, hiddenSources = {}) {
  if (!row || typeof row !== 'object') return '';
  const nomTxt = row.nom != null ? `${Number(row.nom).toFixed(2)} mm` : '—';
  const tminTxt = row.tmin != null ? `${Number(row.tmin).toFixed(2)} mm` : '—';
  const marginTxt = row.margin != null
    ? `${row.margin >= 0 ? '+' : ''}${Number(row.margin).toFixed(2)} mm`
    : '—';
  const marginCls = row.margin != null && row.margin <= 0.8 ? 'red' : row.margin != null && row.margin <= 1.2 ? 'amber' : '';
  const rateTxt = row.rate != null ? Number(row.rate).toFixed(3) : '—';
  const rateCls = row.rate != null && row.rate > row.threshold ? 'red' : '';
  const sevCls = row.severity === '高危' ? 'red' : 'amber';

  const legends = ALERT_SOURCES.map(src => {
    const hasPts = Array.isArray(row.seriesBySource && row.seriesBySource[src.name]) && row.seriesBySource[src.name].length > 0;
    const off = Boolean(hiddenSources[src.name]) || !hasPts;
    return `<button type="button" class="cmf-legend-btn ${off ? 'off' : ''}" data-action="cmf-drawer-toggle-src" data-src="${esc(src.name)}"${hasPts ? '' : ' disabled'}>
      <span class="cmf-legend-line" style="background:${src.color}"></span>${esc(src.name)}
    </button>`;
  }).join('');

  const summaryRows = ALERT_SOURCES.map(src => {
    const pts = Array.isArray(row.seriesBySource && row.seriesBySource[src.name]) ? row.seriesBySource[src.name] : [];
    if (!pts.length) return '';
    const latest = pts[pts.length - 1];
    const m = row.tmin != null ? Number(latest.thk) - Number(row.tmin) : null;
    const mTxt = m != null ? `${m >= 0 ? '+' : ''}${m.toFixed(2)} mm` : '—';
    const mCls = m != null && m <= 0.8 ? 'cmf-val-danger' : m != null && m <= 1.2 ? 'cmf-val-warn' : '';
    const rTxt = latest.rate != null ? `${Number(latest.rate).toFixed(3)} mm/y` : '—';
    const rOver = latest.rate != null && Number(latest.rate) > Number(row.threshold);
    return `<tr>
      <td><span class="cmf-src-pill ${src.cls}"><span class="cmf-src-dot"></span>${esc(src.name)}</span></td>
      <td class="cmf-mono">${esc(latest.date)}</td>
      <td class="cmf-mono"><b>${Number(latest.thk).toFixed(2)} mm</b></td>
      <td class="cmf-mono ${mCls}">${mTxt}</td>
      <td class="cmf-mono ${rOver ? 'cmf-val-danger' : ''}">${rTxt}</td>
    </tr>`;
  }).join('');

  const equipBtn = row.assetId
    ? `<button type="button" class="btn" data-action="go" data-hash="#/equipment/${esc(row.assetId)}">查看设备详情 →</button>`
    : '';
  const taskLoop = row.loopId || 'C005';

  return `
    <div class="cmf-backdrop open" data-action="cmf-drawer-close"></div>
    <aside class="cmf-drawer open" role="dialog" aria-modal="true" aria-label="四来源测厚趋势与处置">
      <div class="cmf-drawer-head">
        <div class="cmf-drawer-head-main">
          <h2 class="cmf-drawer-title">${esc(row.unitLabel)} <span class="chip ${sevCls}">${esc(row.severity)}</span></h2>
          <div class="cmf-drawer-sub">${esc(row.loopId || '—')} · ${esc(row.cml)} · 名义 ${nomTxt} · Tmin ${tminTxt}</div>
        </div>
        <button type="button" class="cmf-drawer-close" data-action="cmf-drawer-close" title="关闭 (Esc)">×</button>
      </div>
      <div class="cmf-drawer-body">
        <div class="cmf-metric-row">
          <div class="cmf-metric-card"><div class="k">${esc(row.source)} 最新壁厚</div><div class="v red">${Number(row.latest).toFixed(2)} mm</div></div>
          <div class="cmf-metric-card"><div class="k">距最小所需 Tmin</div><div class="v ${marginCls}">${marginTxt}</div></div>
          <div class="cmf-metric-card"><div class="k">同源速率 / 阈值</div><div class="v ${rateCls}">${rateTxt} <span class="cmf-metric-sub">/ ${Number(row.threshold).toFixed(3)}</span></div></div>
        </div>
        <div class="cmf-chart-box">
          <div class="cmf-chart-head">
            <h4>四来源独立测厚趋势</h4>
            <div class="cmf-legend-bar">${legends}</div>
          </div>
          <div class="cmf-svg-wrap">
            ${buildBadActorTrendSvg(row.seriesBySource, row.tmin, hiddenSources)}
          </div>
        </div>
        <div class="cmf-panel">
          <table class="grid">
            <thead><tr><th>来源</th><th>最新日期</th><th>实测壁厚</th><th>距 Tmin 余量</th><th>同源速率</th></tr></thead>
            <tbody>${summaryRows}</tbody>
          </table>
        </div>
      </div>
      <div class="cmf-drawer-foot">
        ${equipBtn}
        <button type="button" class="btn primary" data-action="modal" data-modal="addTask" data-loop="${esc(taskLoop)}">发起检验 / 复测任务</button>
      </div>
    </aside>`;
}

export { buildBadActorTrendSvg, renderTrendDrawerHTML };
