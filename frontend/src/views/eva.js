/* eva —— 从 app.js 拆出的视图域 */
import DB from '../data/db.js';
import Charts from '../lib/charts.js';
import { state } from '../core/store.js';
import { esc, statusChip, crumbs, pageHead, tabsHTML, section, grid } from '../core/ui.js';
import { registerRoutes } from '../core/router.js';

function ledgerNumber(value, digits) {
  if (value == null || value === '') return '—';
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(digits) : '—';
}

function viewEva(cid) {
  const c = DB.circuits.find(x => x.id === cid) || DB.circuits[0];
  const key = 'eva:' + cid;
  const active = state.tab[key] || '极值分析结果';
  const ev = DB.eva;
  const tabs = ['汇总', '分层', '测量', '极值分析结果'];
  let body = '';
  if (active === '汇总') body = evaSummary();
  else if (active === '分层') body = evaStratification();
  else if (active === '测量') body = evaMeasurement();
  else body = evaResults();

  return `${pageHead(`极值分析（EVA）`, { back: { label: `回路详情（${c.id}）`, hash: `#/circuit/${c.id}` }, edit: false, close: false, extra: `<button class="btn primary" data-action="eva-calc">${state.busy ? '计算中…' : '计算'}</button>` })}
  ${section('详情', `
    <div class="flexline" style="gap:20px;flex-wrap:wrap;padding:2px 0 8px;border-bottom:1px solid var(--line-2)">
      <span class="kv">检验事件</span><span>${esc(ev.inspectionEvent)}</span>
      <span class="kv">测量集</span><span class="tag-y">${ev.measurementSet}</span>
      <span class="right small">最小壁厚（mm）</span>
    </div>
    <div style="display:grid;grid-template-columns:420px 1fr;gap:24px;margin-top:10px">
      <table class="plain eva-mini">
        <tr><th style="width:40%">监测点描述</th><th>最近台账日期</th><th class="n">公称壁厚</th><th class="n">台账参考最小</th></tr>
        ${(Array.isArray(DB.cmls) ? DB.cmls : []).slice(0, 5).map(c2 => `<tr><td>${esc(c2.desc || '—')}</td><td>${esc(c2.lastDate || '—')}</td><td class="n">${ledgerNumber(c2.charTk, 2)}</td><td class="n">${ledgerNumber(c2.lastValue, 3)}</td></tr>`).join('')}
        <tr><td>1 号管线</td><td>2020-01-05</td><td class="n">7.06</td><td class="n">6.921</td></tr>
        <tr><td>支架 G3</td><td>2020-01-05</td><td class="n">7.06</td><td class="n">6.870</td></tr>
        <tr><td>弯头</td><td>2020-01-05</td><td class="n">7.06</td><td class="n">6.912</td></tr>
        <tr><td>三通</td><td>2020-01-05</td><td class="n">7.06</td><td class="n">6.902</td></tr>
      </table>
      <div>
        <div class="msg warn" style="margin-top:0"><span class="ic">⚠</span><span>警告：至少有 8 个监测点从未测量</span></div>
        <div class="banner ok" style="justify-content:space-between"><span>${ev.commission}</span><span>${ev.commissionStatus}</span></div>
        <table class="plain eva-mini" style="margin-top:8px">
          <tr><td class="kv" style="width:110px">复评日期</td><td><span class="tag-y">${ev.reassessment}</span></td>
              <td class="kv" style="width:150px">最大允许腐蚀速率</td><td>自动计算</td></tr>
          <tr><td class="kv">显著性限值</td><td>${ev.sigLimit}</td><td class="kv">风险评估</td><td>完整性系数</td></tr>
        </table>
      </div>
    </div>`, { tools: '<span class="tool">⤢</span>' })}
  ${tabsHTML(tabs, active, key)}
  <div style="padding:8px 12px 0"><div class="msg info" data-eva-ledger-note style="margin:0"><span class="ic">ⓘ</span><span>EVA 演示值，采用台账参考值，不代表四来源实测；来源化测厚见设备详情→测厚点位及趋势。</span></div></div>
  <div style="padding:8px 0 0">${body}</div>`;
}

function evaSummary() {
  return `<div class="pad">
    <div class="banner"><span>ⓘ</span><span>该回路已启用 EVA · 20 个监测点 · 已定义 2 个分层。有效计算至少需要 20 个监测点。</span></div>
    ${section('计算汇总', `<div class="gridwrap"><table class="grid">
      <thead><tr><th>方案</th><th>腐蚀速率（mm/年）</th><th>最小剩余壁厚（mm）</th><th>下次检验</th><th>状态</th><th>驱动项</th></tr></thead>
      <tbody>
        <tr><td>IMS 标准法</td><td class="num">0.120</td><td class="num">6.720</td><td>2025-08-21</td><td>${statusChip('已批准')}</td><td>—</td></tr>
        <tr class="selected"><td>EVA 分层 1</td><td class="num">0.124</td><td class="num">6.720</td><td>2025-02-14</td><td>${statusChip('已计算')}</td><td><span class="chip green">驱动</span></td></tr>
        <tr><td>EVA 分层 2</td><td class="num">0.101</td><td class="num">6.810</td><td>2025-11-02</td><td>${statusChip('已计算')}</td><td>—</td></tr>
      </tbody></table></div>`)}
    <div class="msg info"><span class="ic">ⓘ</span><span>修改 EVA 设置只会触发 EVA 重算，不会自动写入计算汇总；需单独重算计算汇总后新值才会生效。</span></div>
  </div>`;
}

function evaStratification() {
  return `<div class="pad">
    <div class="flexline" style="margin-bottom:6px">
      <span class="small">在管板总览或监测点网格中按住 Ctrl 多选，即可建立分层。</span>
    </div>
    ${grid({
      id: 'strata',
      columns: [{ label: '', w: '26px' }, { label: '分层' }, { label: '监测点数量', filter: true }, { label: '占比' }, { label: '平均壁厚', filter: true }, { label: '失效模式' }, { label: '创建人' }, { label: '日期' }],
      rows: DB.eva.strata.map(s => `<tr>
        <td><span class="pen">✎</span></td><td><span class="lnk">${s.name}</span></td><td class="num">${s.cmls}</td><td class="num">${s.pct}%</td><td class="num">${s.mw}</td><td>${s.looks}</td><td>${s.by}</td><td>${s.date}</td>
      </tr>`),
      tools: false
    })}
  </div>`;
}

function evaMeasurement() {
  return `<div class="pad">
    <div class="banner"><span>ⓘ</span><span>测量集 <b>SE1198M15739</b> · 20 个监测点 · 上次计算 2020-01-22 09:10:42 · 台账参考读数（历史演示）</span></div>
    ${grid({
      id: 'meas',
      columns: [{ label: '监测点' }, { label: '日期' }, { label: '台账参考读数 (mm)' }, { label: '温度 (°C)' }, { label: '方法' }, { label: '技术员' }, { label: '状态' }],
      rows: (Array.isArray(DB.cmls) ? DB.cmls : []).map(c => `<tr>
        <td>${esc(c.name || '—')}</td><td>2020-01-22</td><td class="num editable" contenteditable="true">${ledgerNumber(c.lastValue, 3)}</td><td class="num">118</td><td>超声测厚</td><td>维尔梅尔</td><td>${statusChip(c.status || '—')}</td>
      </tr>`),
      tools: false
    })}
  </div>`;
}

function evaResults() {
  const ev = DB.eva;
  const ledgerValues = (Array.isArray(DB.cmls) ? DB.cmls : [])
    .map((c, index) => ({ raw: c && c.lastValue, index }))
    .filter(item => item.raw != null && item.raw !== '' && Number.isFinite(Number(item.raw)))
    .map(item => ({ value: Number(item.raw), index: item.index }));
  const rows = ev.results.map(x => `<tr class="${x.driving ? 'selected' : ''}">
    <td>${esc(x.stratum)}</td><td>${x.calc}</td><td>${x.by}</td>
    <td class="num">${x.loc.toFixed(3)}</td><td class="num">${x.scale.toFixed(3)}</td>
    <td class="num">${x.ks.toFixed(3)}</td><td class="num">${x.ad.toFixed(3)}</td>
    <td class="num">${x.d99.toFixed(3)}</td><td class="num">${x.d95.toFixed(3)}</td><td class="num">${x.d90.toFixed(3)}</td><td class="num">${x.d80.toFixed(3)}</td>
    <td class="num">${x.q99.toFixed(3)}</td><td class="num">${x.q95.toFixed(3)}</td><td class="num">${x.q90.toFixed(3)}</td><td class="num">${x.q80.toFixed(3)}</td>
    <td class="num">${x.minRem.toFixed(3)}</td>
    <td class="num">${x.cr99.toFixed(3)}</td><td class="num">${x.cr95.toFixed(3)}</td><td class="num">${x.cr90.toFixed(3)}</td><td class="num">${x.cr80.toFixed(3)}</td>
    <td class="num">${x.cl.toFixed(3)}</td><td class="num">${x.most.toFixed(3)}</td>
  </tr>`).join('');
  const charts = `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:10px 0">
      <div class="chartcard"><h4>置信区间 — 腐蚀速率</h4><div class="sub">99 / 95 / 90 / 80% 置信上界 + 最可能值</div>
        ${Charts.stackedBar(ev.charts.labels, [{ name: '腐蚀速率', color: '#5b9bd5', values: ev.charts.corr.map(v => +(v * 1000).toFixed(0)) }], { width: 420, height: 190, max: 140 })}</div>
      <div class="chartcard"><h4>最小剩余壁厚</h4><div class="sub">Delta 法与分位法对比</div>
        ${Charts.area(ev.charts.minRem.map(v => +(v * 100).toFixed(0)), { width: 420, height: 190, min: 640, max: 700, color: '#c0504d', fill: 'rgba(192,80,77,.12)' })}</div>
      <div class="chartcard"><h4>Gumbel 极值分布图（台账参考）</h4><div class="sub">外推分布法 · 台账参考值（历史演示）</div>
        ${ledgerValues.length
          ? Charts.scatter(ledgerValues.map((item, i) => [item.value, 6.9 + (i % 5) * 0.02]), { width: 420, height: 190, xLabel: '壁厚（mm，台账参考）', yLabel: '约化变量' })
          : '<div class="empty" data-eva-chart-empty="scatter">暂无有效台账参考壁厚，无法绘制极值分布图</div>'}</div>
      <div class="chartcard"><h4>台账参考值直方图</h4><div class="sub">分层 1 的全部监测点 · 台账参考值（历史演示）</div>
        ${ledgerValues.length
          ? Charts.histogram(ledgerValues.map(item => item.value), { width: 420, height: 190, bins: 9 })
          : '<div class="empty" data-eva-chart-empty="histogram">暂无有效台账参考壁厚，无法绘制直方图</div>'}</div>
    </div>`;
  return `<div class="pad" style="padding-top:0">
    <div class="flexline" style="margin:6px 0"><span class="kv">结果按分层分别给出 · 置信区间单位为 mm</span>
      <span class="right small">已计算 ${ev.results.length} 个分层</span></div>
    <div class="gridwrap"><div class="grid-scroll">
      <table class="grid" style="min-width:1500px">
        <thead>
          <tr>
            <th rowspan="2">分层</th><th rowspan="2">计算时间</th><th rowspan="2">计算人</th>
            <th colspan="2" style="text-align:center">模型参数</th><th colspan="2" style="text-align:center">拟合优度</th>
            <th colspan="4" style="text-align:center">Delta 法 — 最小剩余壁厚</th>
            <th colspan="4" style="text-align:center">分位法 — 最小剩余壁厚</th>
            <th rowspan="2">最小剩余壁厚</th>
            <th colspan="4" style="text-align:center">腐蚀速率</th>
            <th rowspan="2">CL</th><th rowspan="2">最可能值</th>
          </tr>
          <tr>
            <th>位置</th><th>尺度</th><th>KS</th><th>AD</th>
            <th>99%</th><th>95%</th><th>90%</th><th>80%</th>
            <th>99%</th><th>95%</th><th>90%</th><th>80%</th>
            <th>99%</th><th>95%</th><th>90%</th><th>80%</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div><div class="gridfoot"><span>每页条数</span><span class="pager"><b>25</b> ▾</span></div></div>
    ${charts}
    <div class="flexline" style="justify-content:flex-end;gap:8px">
      <label class="small"><input type="checkbox" checked> 将 EVA 结果纳入比选（计算汇总）</label>
    </div>
  </div>`;
}

/* ---------------- 腐蚀回路 ---------------- */

registerRoutes({ eva: p => viewEva(p[1]) });
