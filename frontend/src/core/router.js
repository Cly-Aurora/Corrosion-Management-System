/* hash 路由 + 视图注册表 */
import { state, ui } from './store.js';
import { shellHTML } from './shell.js';
import { $ } from './ui.js';

const routes = Object.create(null);
let lastRouteHash = '';
let wasDrawerOpen = false;

/* 视图模块在导入时注册：key -> (parts) => html */
function registerRoutes(map) {
  Object.assign(routes, map);
}

function routeInfo() {
  const raw = (location.hash || '#/home').replace(/^#\/?/, '').split('?')[0];
  const parts = raw.split('/').filter(Boolean);
  return { parts, raw };
}

function activeNav(parts) {
  const p = parts[0] || 'home';
  if (p === 'loop') return 'loops';
  if (p === 'circuit' || p === 'eva') return 'circuits';
  if (p === 'mobile') return 'mobile';
  if (p === 'forms') return 'forms';
  return p;
}

function tabKeyFor(parts) {
  if (parts[0] === 'equipment') return 'eq:' + parts[1];
  if (parts[0] === 'circuit') return 'circ:' + parts[1];
  if (parts[0] === 'eva') return 'eva:' + parts[1];
  if (parts[0] === 'loop') return 'loop:' + parts[1];
  return null;
}

function render() {
  const curHash = location.hash || '#/home';
  const { parts } = routeInfo();
  const qs = curHash.split('?')[1] || '';
  const tp = new URLSearchParams(qs).get('tab');
  const tk = tabKeyFor(parts);
  if (tp && tk) state.tab[tk] = tp;
  if (curHash !== lastRouteHash) {
    if (parts[0] === 'schedules') {
      const params = new URLSearchParams(qs);
      const tabParam = params.get('tab');
      if (params.has('status') || params.has('q')) {
        ui.schedFilter = params.get('status') || '全部';
        ui.schedQuery = params.get('q') || '';
        if (ui.schedulesView) ui.schedulesView.activeTab = 'tasks';
      } else if (tabParam && ['tasks', 'gaps', 'audit'].includes(tabParam)) {
        if (ui.schedulesView) ui.schedulesView.activeTab = tabParam;
      } else if (lastRouteHash.startsWith('#/schedules?') && curHash === '#/schedules') {
        ui.schedFilter = '全部';
        ui.schedQuery = '';
        if (ui.schedulesView) ui.schedulesView.activeTab = 'tasks';
      }
    }
    lastRouteHash = curHash;
  }
  const root = document.getElementById('app');
  root.innerHTML = shellHTML(activeNav(parts));
  const view = $('#view');
  const head = parts[0] || 'home';
  const handler = routes[head] || routes.__default;
  view.innerHTML = handler ? handler(parts) : '<div class="pad"><div class="empty">页面不存在</div></div>';
  const hasQuery = view && typeof view.querySelector === 'function';
  const drawerEl = hasQuery ? view.querySelector('.cmf-drawer, .comp-drawer') : null;
  const backdropEl = hasQuery ? view.querySelector('.cmf-backdrop, .comp-backdrop') : null;
  if (drawerEl && !wasDrawerOpen) {
    if (drawerEl.classList) drawerEl.classList.add('is-entering');
    if (backdropEl && backdropEl.classList) backdropEl.classList.add('is-entering');
  }
  wasDrawerOpen = Boolean(drawerEl);
  if (typeof document !== 'undefined' && document.body && document.body.classList) {
    document.body.classList.toggle('drawer-open', wasDrawerOpen);
  }
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', render);

export { registerRoutes, routeInfo, activeNav, tabKeyFor, render };
