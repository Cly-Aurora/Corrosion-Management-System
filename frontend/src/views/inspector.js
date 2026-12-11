/* inspector —— 从 app.js 拆出的视图域 */
import { esc, section } from '../core/ui.js';

function inspectorBody() {
  const cats = ['检验 1 类', '检验 2 类', '检验 3 类', '腐蚀 1 类', '腐蚀 2 类', '腐蚀 3 类', '修复 1 类', '修复 2 类', '修复 3 类', 'RBI 复评', '默认', '全部', '专项（节能 / PMP）'];
  const row = (name, vals, cls = '') => `<tr class="${cls}"><td>${name}</td>${vals.map(v => `<td class="num">${v}</td>`).join('')}</tr>`;
  const pem = [
    ['测量集超过 12 个月未完成', 1], ['负荷 / 泄漏率', 1], ['壁厚增长异常', 30], ['在役设备但无计划', 85],
    ['保温层下腐蚀', 2], ['重复', 1], ['停用设备', 80], ['设备关联但无泄漏', 88],
    ['WIP 计划', 1], ['设备移位但仍有泄漏', 88], ['腐蚀速率 > 0.1mm/年 的回路', 88], ['是否为临时修复？', 2],
    ['在建设备', 88], ['腐蚀速率 > 允许值且剩余寿命 < 1 年', 88], ['SAP 类型不匹配', 13], ['临时修复超过 12 个月', 88]
  ];
  return `<div style="padding:10px 12px 24px">
    <div style="display:grid;grid-template-columns:1fr 300px;gap:14px;align-items:start">
      <div>
        ${section('检验计划', `
          <div class="small" style="margin-bottom:6px">所有逾期、在役设备的实际计划（0）</div>
          <div class="gridwrap"><div class="grid-scroll"><table class="grid" style="min-width:980px">
            <thead><tr><th style="width:110px"></th>${cats.map(c => `<th class="num" style="white-space:normal;line-height:1.2">${c}</th>`).join('')}</tr></thead>
            <tbody>
              ${row('全部', [80, 85, 88, 80, 88, 88, 80, 88, 88, 88, 88, 88, 88])}
              ${row('O/S', [80, 85, 88, 80, 88, 88, 80, 88, 88, 88, 88, 88, 88])}
            </tbody>
          </table></div></div>`, { meta: '', key: 'insp-1' })}

        ${section('待审批', `
          <div class="flexline" style="margin-bottom:6px"><span class="chip green">10 条计划</span></div>
          <div class="gridwrap"><table class="grid">
            <thead><tr><th style="width:190px"></th><th class="num">0-30 天</th><th class="num">30-60 天</th><th class="num">60-90 天</th><th class="num">90-180 天</th><th class="num">&gt; 180 天</th></tr></thead>
            <tbody>
              <tr><td>腐蚀历史</td><td class="num" style="background:#fbdcdc">10</td><td class="num">85</td><td class="num">85</td><td class="num">85</td><td class="num">85</td></tr>
              <tr><td>腐蚀总体情况</td><td class="num">85</td><td class="num">85</td><td class="num">85</td><td class="num">85</td><td class="num">85</td></tr>
              <tr><td>计划</td><td class="num">85</td><td class="num">85</td><td class="num">85</td><td class="num">85</td><td class="num">85</td></tr>
            </tbody></table></div>`, { meta: '', key: 'insp-2' })}

        ${section('PEM 项目', `
          <div class="pemgrid">
            ${pem.map(([name, n]) => `<div class="pemitem"><span>${esc(name)}</span><b>${n}</b></div>`).join('')}
          </div>`, { key: 'insp-3' })}

        ${section('计划统计', `
          <div class="gridwrap"><div class="grid-scroll"><table class="grid" style="min-width:980px">
            <thead><tr><th style="width:74px">计划类型</th><th style="width:90px">设备类别</th><th class="num">检验 1 类</th><th class="num">检验 2 类</th><th class="num">检验 3 类</th><th class="num">腐蚀 1 类</th><th class="num">腐蚀 2 类</th><th class="num">腐蚀 3 类</th><th class="num">RBI 复评</th><th class="num">默认</th><th class="num">全部</th></tr></thead>
            <tbody><tr><td>——</td><td>——</td><td class="num">85</td><td class="num">85</td><td class="num">85</td><td class="num">85</td><td class="num">85</td><td class="num">85</td><td class="num">85</td><td class="num">85</td><td class="num">85</td></tr></tbody>
          </table></div></div>`, { key: 'insp-4' })}

        ${section('站点热门查询', `
          <table class="plain" style="max-width:620px">
            <tr><td>AR-02</td><td class="num">—</td></tr>
            <tr><td>计划间隔小于 MP 周期的计划</td><td class="num">2</td></tr>
            <tr><td>目视检验</td><td class="num">1100</td></tr>
          </table>`, { key: 'insp-5' })}
      </div>

      <div>
        ${section('新建数据 / 快捷入口', `
          <div class="quickgrid">
            ${[['新建 ECH', '条件历史'], ['新建计划', '检验计划'], ['新建测量集', '测量'], ['导入数据', '导入']].map(([t, s]) => `<button class="quickbtn" data-action="toast" data-msg="原型未包含「${t}」"><b>${t}</b><span>${s}</span></button>`).join('')}
          </div>`, { key: 'insp-q' })}
        <div class="msg info"><span class="ic">ⓘ</span><span>该视图对应视频中的 Inspector 看板：按检验类别统计计划、待审批分布与 PEM 提醒。</span></div>
      </div>
    </div>
  </div>`;
}
/* ---------------- 腐蚀管理（框架清单） ---------------- */

export { inspectorBody };
