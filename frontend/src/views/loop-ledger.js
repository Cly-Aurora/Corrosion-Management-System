/* loop-ledger —— 从 app.js 拆出的视图域 */
import DB from '../data/db.js';
import { esc, statusChip, crumbs, pageHead, section } from '../core/ui.js';
import { defRows } from './shared.js';

function c005MechList() {
  const map = new Map();
  DB.loopLedger.members.forEach(m => {
    (m.mech || '').split(/[\s，,、;；]+/).filter(Boolean).forEach(x => map.set(x, (map.get(x) || 0) + 1));
  });
  return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
}

function c005Uniq(field) {
  return Array.from(new Set(DB.loopLedger.members.map(m => m[field]).filter(Boolean)));
}

function viewLedgerLoop(l) {
  const d = DB.loopLedger;
  const items = ['详情', '回路描述', '工艺描述', '腐蚀描述', '运行历史', '降级历史', '潜在降级机制', '操作窗口', '降级管理', '部件/风险评估', '建议', '附件'];
  const riskCount = {};
  d.members.forEach(m => { if (m.riskEval) riskCount[m.riskEval] = (riskCount[m.riskEval] || 0) + 1; });
  const mechs = c005MechList();
  const missing = (t) => `<div class="empty" style="padding:22px 12px;text-align:center">
      <div style="font-size:12px;color:#4a5560;margin-bottom:4px">台账未提供「${esc(t)}」数据</div>
      <div class="small">本页数据直接来自《原版腐蚀回路台账》C005 行，未做推算或补全。</div></div>`;

  const part = {};

  part['详情'] = section('回路标识', defRows([
    { k: '腐蚀回路编号', v: `<b>${esc(d.id)}</b>` },
    { k: '腐蚀回路名称', v: esc(d.name) },
    { k: '台账编号', v: esc(d.seq) },
    { k: '装置 / 工序', v: `${esc(d.plant)} / ${esc(d.process)}` },
    { k: 'PFD 物料节点', v: esc(d.pfd) },
    { k: '风险等级（评价）', v: Object.keys(riskCount).map(k => `${esc(k)}：${riskCount[k]} 项`).join(' · ') },
    { k: '回路成员', v: `${d.members.length} 项（设备 + 管道）` },
    { k: '回路材质', v: esc(c005Uniq('material').join('；')) },
    { k: '操作温度 ℃', v: esc(c005Uniq('temp').join('；')) },
    { k: '数据来源', v: '原版腐蚀回路台账 · C005（万华宁波造气装置）' }
  ]), { meta: '台账导入', key: 'c005-details' })
  + `<div class="msg info" style="margin:8px 0 4px"><span class="icon">ⓘ</span><span>本回路目前只导入台账信息。降级管理（机理速率/屏障/指标）、操作窗口（变量与限值）、RBI 结果台账未提供，对应区块显示为空。</span></div>`;

  part['回路描述'] = section('回路范围', `
      <div class="defRows">
        <div class="row"><span class="k">起始 → 终止</span><span class="v">${esc(d.name)}</span></div>
        <div class="row"><span class="k">PFD 节点</span><span class="v">${esc(d.pfd)}</span></div>
        <div class="row"><span class="k">装置 / 工序</span><span class="v">${esc(d.plant)} / ${esc(d.process)}</span></div>
      </div>`, { meta: '台账原文', key: 'c005-range' })
    + section('回路成员（' + d.members.length + '）', `
      <div class="gridwrap"><div class="grid-scroll"><table class="grid" style="min-width:900px">
        <thead><tr><th style="width:38px">#</th><th>位号 / 节点</th><th>名称</th><th>材质</th><th class="num">操作温度 ℃</th><th>风险等级</th></tr></thead>
        <tbody>${d.members.map((m, i) => `<tr>
          <td class="num">${i + 1}</td><td>${esc(m.tag)}</td><td>${esc(m.name)}</td>
          <td class="small">${esc(m.material)}</td><td class="num">${esc(m.temp)}</td>
          <td>${m.riskEval ? statusChip('风险 ' + m.riskEval) : '—'}</td></tr>`).join('')}</tbody>
      </table></div></div>`, { meta: '设备 + 管道', key: 'c005-members' });

  const temps = {};
  d.members.forEach(m => { if (m.temp) temps[m.temp] = (temps[m.temp] || 0) + 1; });
  part['工艺描述'] = section('台账可提供的工艺信息', `
      <div class="gridwrap"><table class="grid" style="max-width:560px">
        <thead><tr><th>操作温度 ℃</th><th class="num">成员数</th></tr></thead>
        <tbody>${Object.keys(temps).map(t => `<tr><td>${esc(t)}</td><td class="num">${temps[t]}</td></tr>`).join('')}</tbody>
      </table></div>
      <div class="msg warn" style="margin-top:8px"><span class="icon">⚠</span><span>台账没有工艺叙述：正常/异常/历史工况、工艺步骤、腐蚀前驱物、介质组分都需要工艺专业补充。</span></div>`,
  { meta: '台账字段：操作温度', key: 'c005-process' });

  part['腐蚀描述'] = section('腐蚀 / 损伤机理（台账原文）', `
      <div class="gridwrap"><table class="grid" style="max-width:640px">
        <thead><tr><th>机理</th><th class="num">涉及成员数</th></tr></thead>
        <tbody>${mechs.map(([n, c]) => `<tr><td>${esc(n)}</td><td class="num">${c}</td></tr>`).join('')}</tbody>
      </table></div>`, { meta: mechs.length + ' 类', key: 'c005-mech' })
    + section('IOW 工艺控制（台账原文）', `
      <div class="gridwrap"><table class="grid"><thead><tr><th>成员</th><th>控制措施</th></tr></thead>
        <tbody>${d.members.filter(m => m.iow).map(m => `<tr><td>${esc(m.tag)}</td><td>${esc(m.iow)}</td></tr>`).join('')}</tbody>
      </table></div>
      <div class="msg warn" style="margin-top:8px"><span class="icon">⚠</span><span>台账没有材料与腐蚀工程师的叙述：预期/实测降级现象、腐蚀速率、最可能检验部位。</span></div>`,
  { meta: '工艺侧屏障线索', key: 'c005-iow' });

  part['运行历史'] = section('运行历史', missing('运行历史'), { key: 'c005-ops' });

  const cases = d.members.filter(m => m.caseTime || m.caseIssue);
  part['降级历史'] = section('腐蚀案例库（台账）', cases.length ? `
      <div class="gridwrap"><table class="grid"><thead><tr><th>时间</th><th>成员</th><th>问题描述</th><th>处理方案</th></tr></thead>
        <tbody>${cases.map(m => `<tr><td>${esc(m.caseTime)}</td><td>${esc(m.tag)}</td><td>${esc(m.caseIssue)}</td><td>${esc(m.caseFix)}</td></tr>`).join('')}</tbody>
      </table></div>` : missing('降级历史'), { meta: cases.length + ' 条', key: 'c005-history' });

  part['潜在降级机制'] = section('台账列出的机理', `
      <div class="gridwrap"><table class="grid"><thead><tr><th>机理名称</th><th class="num">涉及成员</th><th>台账给出</th></tr></thead>
        <tbody>${mechs.map(([n, c]) => `<tr><td>${esc(n)}</td><td class="num">${c}</td><td class="small">仅名称，无代码/类型/速率</td></tr>`).join('')}</tbody>
      </table></div>
      <div class="msg warn" style="margin-top:8px"><span class="icon">⚠</span><span>这些机理是台账里的中文自由文本，尚未映射为 IMS 的 DM（缺 Type、Morphology、速率、屏障）。</span></div>`,
  { meta: '未编码', key: 'c005-pdm' });

  part['操作窗口'] = section('台账里的 IOW 线索', `
      <div class="gridwrap"><table class="grid"><thead><tr><th>成员</th><th>控制措施</th></tr></thead>
        <tbody>${d.members.filter(m => m.iow).map(m => `<tr><td>${esc(m.tag)}</td><td>${esc(m.iow)}</td></tr>`).join('')}</tbody>
      </table></div>
      <div class="msg warn" style="margin-top:8px"><span class="icon">⚠</span><span>台账只有"前端灰水 pH 控制、Cl⁻ 控制"这类方向，缺变量、单位、PI 位号、目标/完整性上下限、频率与分级。</span></div>`,
  { meta: '仅控制方向', key: 'c005-iow-tab' });

  part['降级管理'] = section('可映射为 DM 的机理候选', `
      <div class="gridwrap"><table class="grid"><thead><tr><th>机理</th><th class="num">成员数</th><th>缺什么</th></tr></thead>
        <tbody>${mechs.map(([n, c]) => `<tr><td>${esc(n)}</td><td class="num">${c}</td>
          <td class="small">代码、AR/NAR/SB、Mitigated/Unmitigated CR、MII、屏障与指标</td></tr>`).join('')}</tbody>
      </table></div>
      <div class="msg warn" style="margin-top:8px"><span class="icon">⚠</span><span>降级管理需要速率与屏障数据，台账没有；这里只把机理名称列出来，便于下一步人工映射。</span></div>`,
  { meta: '仅名称', key: 'c005-dm' });

  part['部件/风险评估'] = section('成员与台账风险等级', `
      <div class="gridwrap"><table class="grid"><thead><tr><th>位号 / 节点</th><th>名称</th><th>风险等级（评价）</th><th>台账备注</th></tr></thead>
        <tbody>${d.members.map(m => `<tr><td>${esc(m.tag)}</td><td>${esc(m.name)}</td>
          <td>${m.riskEval ? statusChip('风险 ' + m.riskEval) : '—'}</td><td class="small">${esc(m.note)}</td></tr>`).join('')}</tbody>
      </table></div>
      <div class="msg warn" style="margin-top:8px"><span class="icon">⚠</span><span>"风险等级 Ⅲ/Ⅳ"是台账的定性分级，不是 RBI 结果；部件拆分、COF/POF、RL/NID 台账均无。</span></div>`,
  { meta: '定性分级', key: 'c005-comp' });

  const notes = d.members.filter(m => m.note || m.startup);
  part['建议'] = section('台账备注与开停车注意事项', notes.length ? `
      <div class="gridwrap"><table class="grid"><thead><tr><th>成员</th><th>备注</th><th>开停车注意事项</th></tr></thead>
        <tbody>${notes.map(m => `<tr><td>${esc(m.tag)}</td><td>${esc(m.note)}</td><td>${esc(m.startup)}</td></tr>`).join('')}</tbody>
      </table></div>` : missing('建议'), { meta: notes.length + ' 条', key: 'c005-rec' });

  part['附件'] = section('附件', missing('附件'), { key: 'c005-att' });

  const nav = items.map((t, i) => `<a href="javascript:void 0" class="${i === 0 ? 'active' : ''}" data-action="loop-jump" data-target="sec-${i}" data-idx="${i}">${t}</a>`).join('');
  const blocks = items.map((t, i) => `<div class="secblock" id="sec-${i}" data-name="${esc(t)}"><div class="pad">${part[t]}</div></div>`).join('');

  return `${crumbs('腐蚀回路清单', ['万华化学（宁波）', d.plant, d.process, l.id])}
    ${pageHead(`腐蚀回路详情：${l.id}`, { print: true, extra: `<span class="chip amber">台账导入</span>` })}
    <div class="tabs loopanchor" id="loop-anchors">${nav}</div>
    <div class="loopscroll">${blocks}</div>`;
}

export { c005MechList, c005Uniq, viewLedgerLoop };
