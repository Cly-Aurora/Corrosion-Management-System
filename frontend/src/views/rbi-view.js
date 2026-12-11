/* rbi-view —— 从 app.js 拆出的视图域 */
import { esc } from '../core/ui.js';

function rbiOverviewBody() {
  const queries = [
    ['部件', '回路有测量但未分配监测点（0）。检验结果与评估不一致的部件（0）。'],
    ['计划范围', '已做风险评估但未关联计划（173072）。'],
    ['执行风险评估', '未设置「执行风险评估」但有风险评估部件（3）。风险评估未完成（13073）。风险评估继承已设置（3214）。可移动设备未做风险评估（0）。'],
    ['剩余寿命已通过', '剩余寿命已通过的设备（9330）。剩余寿命已通过的部件（9660）。'],
    ['CCAM 优先级 2', '有风险评估（0）。无风险评估（0）。']
  ];
  const stat = [
    ['建筑', 0, 0, 0, 0], ['管束', 1, 0, 0, 0], ['换热器', 1, 0, 0, 0],
    ['管道', 15, 0, 0, 1], ['储罐', 0, 0, 0, 1], ['容器', 1, 0, 0, 0]
  ];
  const quant = [
    ['腐蚀回路', 3, 0, 0], ['设备', 0, 0, 0], ['回路', 2, 0, 0], ['风险评估', 7, 0, 0]
  ];
  const missing = [
    ['腐蚀回路', 1, 3, 3, 2], ['设备', 1, 0, 3, 0], ['回路', 2, 0, 3, 0],
    ['风险评估', 0, 2, 0, 0], ['检验计划', 2, 0, 0, 0]
  ];
  return `
  <div class="home rbiview">
    <div class="rbimain">
    <div class="block">
      <h3>快捷入口 <span style="font-weight:400;color:#5b6672">（风险评估）</span></h3>
      <ul class="shortcuts">
        <li><a href="javascript:void 0" data-action="modal" data-modal="newLoop">新建腐蚀回路</a></li>
        <li><a href="javascript:void 0" data-action="modal" data-modal="newComponent">新建部件</a></li>
        <li><a href="javascript:void 0" data-action="toast" data-msg="原型未包含导入向导">导入数据</a></li>
      </ul>
    </div>

    <div class="block">
      <h3>推荐查询</h3>
      <table class="plain" style="max-width:960px">
        <tr><th style="width:190px">部件</th><th></th></tr>
        ${queries.map(([name, desc], i) => `<tr><td>${name}</td><td>${esc(desc)} <span class="qcount">${[0, 173072, 13073, 9330, 0][i]}</span></td></tr>`).join('')}
      </table>
    </div>

    <div class="block">
      <h3>统计</h3>
      <table class="plain" style="max-width:640px">
        <tr><th style="width:170px">最差关键度</th><th class="num">空</th><th class="num">N</th><th class="num">L</th><th class="num">M</th><th class="num">MH</th></tr>
        <tr><td><b>设备类别</b></td><td></td><td></td><td></td><td></td><td></td></tr>
        ${stat.map(r => `<tr><td>${r[0]}</td><td class="num">${r[1]}</td><td class="num">${r[2]}</td><td class="num">${r[3]}</td><td class="num">${r[4]}</td><td class="num">0</td></tr>`).join('')}
        <tr><td><b>合计</b></td><td class="num">18</td><td class="num">0</td><td class="num">0</td><td class="num">1</td><td class="num">1</td></tr>
      </table>
    </div>

    <div class="block">
      <h3>数据完整度</h3>
      <table class="plain" style="max-width:560px">
        <tr><th style="width:170px">完整度</th><th class="num">基数</th><th class="num"><span class="sq red"></span></th><th class="num"><span class="sq amber"></span></th><th class="num"><span class="sq yellow"></span></th></tr>
        ${quant.map(r => `<tr><td>${r[0]}</td><td class="num">◔ ${r[1]}</td><td class="num">◔ ${r[2]}</td><td class="num">◔ ${r[3]}</td><td class="num">◔ 0</td></tr>`).join('')}
      </table>
    </div>

    <div class="block">
      <h3>缺失项</h3>
      <table class="plain" style="max-width:760px">
        <tr><th style="width:170px">完整度</th><th class="num">基数</th><th style="width:220px">策略</th><th style="width:110px">描述</th><th style="width:110px">降级机制</th><th>工艺数据</th></tr>
        ${missing.map(r => `<tr><td>${r[0]}</td><td class="num">◔ ${r[1]}</td><td>◔ ${r[2]}</td><td>◔ ${r[3]}</td><td>◔ ${r[4]}</td><td>◔ 0</td></tr>`).join('')}
      </table>
    </div>
    </div>

    <div class="rbiside">
      <div class="block">
        <h3>我的活动</h3>
        <table class="plain">
          <tr><td>审批状态</td><td class="num qcount">0</td></tr>
          <tr><td>实际项目</td><td class="num">0</td></tr>
          <tr><td>逾期</td><td class="num">0</td></tr>
          <tr><td>未来 7 天</td><td class="num">0</td></tr>
          <tr><td>未排期</td><td class="num">0</td></tr>
          <tr><td>其他</td><td class="num">0</td></tr>
        </table>
      </div>

      <div class="block">
        <h3>查询</h3>
        <div class="qlist">
          ${[
            ['0000 mia aggregation one entity', 0], ['0001 mse test', 1],
            ['D&IP R6 - 待处理 MP ≥ 80 天的计划', 2], ['监测点实测厚度 < 更新厚度', 2],
            ['GCR 2087', 1], ['ADB-1945', 1], ['RBI 检验历史', 1], ['Test save!（库）', 3]
          ].map(([n, c]) => `<div class="qrow"><span class="dot ${c ? 'blue' : 'grey'}"></span><span>${esc(n)}</span><span class="num">${c}</span></div>`).join('')}
        </div>
        <div class="small" style="margin-top:4px"><a href="javascript:void 0">显示更多</a></div>
      </div>

      <div class="block">
        <h3>关键度</h3>
        <div class="critmatrix">
          ${[
            ['#7cb342', 63], ['#e8a33d', 82], ['#e8d64a', 64], ['#d9534f', 87], ['#6f5ba7', 86],
            ['#e8d64a', 85], ['#e8a33d', 84], ['#7cb342', 80], ['#6f5ba7', 88], ['#d9534f', 66],
            ['#7cb342', 83], ['#2b7cd3', 82], ['#7cb342', 84], ['#2b7cd3', 88], ['#2b7cd3', 86]
          ].map(([c, n]) => `<div class="critcell" style="background:${c}">${n}</div>`).join('')}
        </div>
        <div class="critlegend">${['N', 'L', 'M', 'H', 'E'].map(x => `<span>${x}</span>`).join('')}</div>
      </div>
    </div>
  </div>`;
}

/* ---------------- 设备列表 ---------------- */

export { rbiOverviewBody };
