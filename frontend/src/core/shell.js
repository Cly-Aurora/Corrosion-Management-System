/* 应用外壳：顶栏、一级导航、左侧结构 */
import DB from '../data/db.js';
import { esc } from './ui.js';

const NAV = [
  { id: 'home', label: '驾驶舱', hash: '#/home' },
  { id: 'cmf', label: '腐蚀管理', hash: '#/cmf' },
  { id: 'loops', label: '腐蚀回路', hash: '#/loops' },
  { id: 'equipment', label: '设备', hash: '#/equipment' },
  { id: 'components', label: '部件', hash: '#/components' },
  { id: 'cml', label: '监测点', hash: '#/cml' },
  { id: 'schedules', label: '检验计划', hash: '#/schedules' },
  { id: 'reports', label: '自定义报表', hash: '#/reports' },
  { id: 'kb', label: '知识库', hash: '#/kb' }
];


/* ---------------- 工具函数 ---------------- */

function shellHTML(activeId) {
  const nav = NAV.map(n => `<a href="${n.hash}" class="${n.id === activeId ? 'active' : ''}">${n.label}</a>`).join('');
  return `
  <header class="topbar">
    <div class="logo">${logoShell()}</div>
    <div class="brand">完整性管理系统</div>
    <span class="badge">测试站点</span>
    <div class="spacer"></div>
    <div class="utilities">
      <span>单位制：公制</span>
      <span class="sep"></span>
      <span>GB/T 30579-2022 第 5 章</span>
      <span class="sep"></span>
      <span class="user"><span class="ico">◉</span>${esc(DB.user)}</span>
    </div>
  </header>
  <nav class="mainnav">${nav}</nav>
  <div class="shell">
    <main class="view" id="view"></main>
  </div>`;
}

function logoShell() {
  return `<svg viewBox="0 0 24 24" fill="none"><path d="M12 3c4 0 6.5 2.2 6.5 5.2 0 2.6-2 4.4-4.6 4.4-1.8 0-3.1-1-3.1-2.4 0-1.2 1-2 2.2-2" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/><path d="M5.6 8.2c-.7 1-1.1 2.2-1.1 3.5C4.5 16.4 8 20 12.6 20c3.6 0 6.2-1.6 7.4-4" stroke="#fff" stroke-width="1.3" stroke-linecap="round" opacity=".85"/></svg>`;
}

/* ---------------- 页面框架 ---------------- */

export { NAV, shellHTML, logoShell };
