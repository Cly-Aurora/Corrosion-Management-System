/* cmf —— 从 app.js 拆出的视图域 */
import DB from '../data/db.js';
import { state } from '../core/store.js';
import { statusChip, crumbs, pageHead } from '../core/ui.js';
import { registerRoutes } from '../core/router.js';

function viewCmfList() {
  const f = state.cmfFilter || '全部';
  const rows = DB.dash.cmfList.filter(c => f === '全部' || c.barrier === f || (f === '红色' && c.red > 0) || (f === '琥珀色' && c.amber > 0));
  return `${crumbs('腐蚀管理', DB.orgPath)}
  ${pageHead('腐蚀管理', { close: false, extra: `<button class="btn ghost-blue" data-action="go" data-hash="#/barriers">屏障清单</button><button class="btn primary" data-action="modal" data-modal="newLoop">＋ 新建腐蚀回路</button>` })}
  <div style="padding:10px 12px;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:8px;flex-wrap:wrap">
    <span class="kv">按屏障风险筛选</span>
    ${['全部', '红色', '琥珀色', '绿色'].map(k => `<button class="dashbtn ${f === k ? 'active' : ''}" data-action="cmf-filter" data-filter-by="${k}">${k}</button>`).join('')}
    <span class="right small">共 ${DB.loops.length} 个腐蚀回路 · 5 个框架</span>
  </div>
  <div class="pad">
    <div class="gridwrap"><table class="grid">
      <thead><tr><th>回路</th><th>名称</th><th class="num">降级机制</th><th class="num">屏障</th><th class="num">红色</th><th class="num">琥珀色</th><th class="num">黄色</th><th class="num">绿色</th><th class="num">蓝色</th><th>最差屏障</th></tr></thead>
      <tbody>${rows.map(c => {
        const loop = DB.loops.find(l => l.id === c.loop) || { dms: 0, barriers: 0 };
        return `<tr>
          <td><span class="lnk" data-action="go" data-hash="#/loop/${c.loop}">${c.loop}</span></td>
          <td>${c.name}</td><td class="num">${loop.dms}</td><td class="num">${loop.barriers}</td>
          <td class="num">${c.red}</td><td class="num">${c.amber}</td><td class="num">${c.yellow}</td><td class="num">${c.green}</td><td class="num">${c.blue}</td>
          <td>${statusChip(c.barrier)}</td></tr>`;
      }).join('') || '<tr><td colspan="10" class="empty">没有符合筛选条件的回路</td></tr>'}</tbody>
    </table><div class="gridfoot"><span>每页条数</span><span class="pager"><b>25</b> ▾</span></div></div>
    <div class="msg info" style="margin-top:10px"><span class="ic">ⓘ</span><span>进入某个回路后可打开「降级管理」，查看降级机制、屏障与完整性操作窗口。</span></div>
  </div>`;
}

/* ---------------- 知识库（占位页） ---------------- */

registerRoutes({ cmf: () => viewCmfList() });
