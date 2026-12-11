/* knowledge —— 从 app.js 拆出的视图域 */
import DB from '../data/db.js';
import { crumbs, pageHead } from '../core/ui.js';
import { registerRoutes } from '../core/router.js';

function viewKnowledge() {
  return `${crumbs('知识库', DB.orgPath, false)}
  ${pageHead('知识库', { close: false })}
  <div class="pad">
    <div class="empty" style="padding:48px 16px;text-align:center">
      <div style="font-size:13px;color:#4a5560;margin-bottom:6px">知识库内容尚未配置</div>
      <div class="small">该页面为占位，后续用于汇总腐蚀案例、腐蚀调查报告、工艺防腐最佳实践与腐蚀控制文档（CCD）。</div>
    </div>
  </div>`;
}

/* ---------------- 通用列表 ---------------- */

registerRoutes({ kb: () => viewKnowledge() });
