/* generic —— 从 app.js 拆出的视图域 */
import DB from '../data/db.js';
import { esc, crumbs, pageHead } from '../core/ui.js';
import { registerRoutes } from '../core/router.js';

function genericList(kind) {
  const map = {
    floc: { title: '功能区', cols: ['功能区', '描述', '上级', '类型', '状态'], rows: [['常减压装置', '常压蒸馏装置', '培训装置', '装置', '启用'], ['100 单元', '预热系统', '常减压装置', '单元', '启用'], ['200 单元', '塔顶系统', '常减压装置', '单元', '启用'], ['罐区', '储罐区', '培训装置', '区域', '启用']] },
    cml: { title: '监测点', cols: ['监测点', '描述', '回路', '类型', '上次测量', '状态'], rows: DB.cmls.slice(0, 12).map(c => [c.name, c.desc, 'C-000199-A', c.type, c.lastDate, '已测量']) },
    components: { title: '部件', cols: ['部件', '回路', '失效模式', '关键度', '风险评估'], rows: DB.components.map(c => [c.name, c.loop, c.fm, c.critical, c.rbi]) },
    schedules: { title: '检验计划', cols: ['计划号', '类型', '下次检验', '说明', '状态'], rows: DB.schedules.map(s => [s.id, s.type, s.next, s.desc, s.status]) },
    condition: { title: '条件历史', cols: ['条件历史编号', '日期', '事件', '说明', '状态'], rows: DB.conditionHistory.map(c => [c.id, c.date, c.event, c.desc, c.status]) },
    rbi: { title: '风险评估', cols: ['评估编号', '部件', '回路', '间隔', '状态'], rows: DB.rbi.map(r => [r.assessment, r.component, r.loop, r.interval, r.status]) },
    reports: { title: '自定义报表', cols: ['报表', '描述', '负责人', '上次运行'], rows: [['按回路统计屏障状态', '腐蚀管理指标导出', '古罗塔', '2026-12-01'], ['EVA 结果', '全部极值分析计算', '德弗里斯', '2026-11-18'], ['2027 年检验计划', '次年到期计划', '巴克尔', '2026-10-30']] }
  };
  const m = map[kind];
  if (!m) return `${crumbs('未找到页面', DB.orgPath, false)}<div class="pad"><div class="empty">页面「${esc(kind)}」不存在或已移除。<a href="#/home">返回仪表板</a></div></div>`;
  return `${crumbs(m.title, DB.orgPath)}
  ${pageHead(m.title, { close: false })}
  <div class="pad"><div class="gridwrap"><table class="grid">
    <thead><tr>${m.cols.map(c => `<th>${c}</th>`).join('')}</tr></thead>
    <tbody>${m.rows.map(r => `<tr>${m.cols.map((c, j) => {
      if (j === 0 && kind === 'condition') return `<td><span class="lnk" data-action="go" data-hash="#/ech/${esc(r[j])}">${esc(r[j])}</span></td>`;
      return `<td>${j === 0 ? `<span class="lnk">${esc(r[j])}</span>` : esc(r[j])}</td>`;
    }).join('')}</tr>`).join('')}</tbody>
  </table><div class="gridfoot"><span>每页条数</span><span class="pager"><b>25</b> ▾</span></div></div></div>`;
}

/* ---------------- 测量集容器（被回路视图调用） ---------------- */

registerRoutes({ __default: p => genericList(p[0]) });
