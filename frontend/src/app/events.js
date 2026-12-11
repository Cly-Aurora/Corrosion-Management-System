/* 全局事件：弹窗、标签页、下拉、表格过滤等 */
import DB from '../data/db.js';
import { state } from '../core/store.js';
import { render } from '../core/router.js';
import { $, $$, toast, modalHTML } from '../core/ui.js';

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;

  if (action === 'noop') return;
  if (action === 'go') { location.hash = el.dataset.hash; return; }
  if (action === 'reload') { render(); toast('视图已刷新'); return; }
  if (action === 'print') { window.print(); return; }
  if (action === 'toast') { toast(el.dataset.msg || '完成'); return; }

  if (action === 'collapse') {
    const sec = el.closest('.section');
    if (!sec) return;
    sec.classList.toggle('collapsed');
    return;
  }
  if (action === 'tab') {
    e.preventDefault();
    state.tab[el.dataset.key] = el.dataset.tab;
    render();
    return;
  }
  if (action === 'modal') {
    state.modal = el.dataset.modal;
    state.modalCtx = el.dataset;
    const host = document.createElement('div');
    host.id = 'modal-host';
    host.innerHTML = modalHTML(state.modal);
    document.body.appendChild(host);
    return;
  }
  if (action === 'close-modal') {
    if (e.target.closest('[data-stop]') && !e.target.closest('.x') && !e.target.closest('[data-action="close-modal"]')) return;
    const host = document.getElementById('modal-host');
    if (host) host.remove();
    return;
  }
  if (action === 'modal-save') {
    const name = el.dataset.modal;
    const host = document.getElementById('modal-host');
    if (host) host.remove();
    if (typeof use('flowModalSave') === 'function' && use('flowModalSave')(name)) return;
    if (name === 'addBarrier') {
      DB.barriers.push({ dm: 'CUI-CS', type: '涂层与涂装', indicator: '检验发现', status: 'green', consequence: '中', likelihood: '低', nextUpdate: '2026-06-01', material: '碳钢' });
      toast('屏障已添加 — 指标与行动计划已更新');
      render();
      return;
    }
    if (name === 'newLoop') { toast('腐蚀回路已创建（模拟）'); location.hash = '#/loop/INPEXS4-CEMD'; return; }
    if (name === 'newEch') { toast('条件历史已创建 — 草稿'); render(); return; }
    toast('已保存');
    return;
  }
  if (action === 'toggle-chk') {
    el.classList.toggle('on');
    return;
  }
  if (action === 'dash') {
    state.dash = el.dataset.dash;
    state.dashMenu = false;
    render();
    return;
  }
  if (action === 'dash-menu') {
    state.dashMenu = !state.dashMenu;
    render();
    return;
  }
  if (action === 'dash-pick') {
    const id = el.dataset.dash;
    state.dash = id;
    state.dashMenu = false;
    const target = '#/home?view=' + encodeURIComponent(id);
    if (location.hash === target) render(); else location.hash = target;
    return;
  }
  if (action === 'cmf-filter') {
    state.cmfFilter = el.dataset.filterBy;
    render();
    return;
  }
  if (action === 'eva-calc') {
    if (state.busy) return;
    state.busy = true;
    el.textContent = '计算中…';
    toast('EVA 计算已启动 — 共 2 个分层');
    setTimeout(() => {
      state.busy = false;
      DB.eva.results[0].calc = '2026-12-10 11:20';
      toast('EVA 计算完成 — 结果已更新');
      render();
    }, 1400);
    return;
  }
});

/* 点击遮罩关闭弹窗 */

document.addEventListener('click', e => {
  if (e.target.classList && e.target.classList.contains('modal-mask')) {
    const host = document.getElementById('modal-host');
    if (host) host.remove();
  }
});

/* 点击下拉以外区域关闭视图菜单 */

document.addEventListener('click', e => {
  if (!state.dashMenu) return;
  if (e.target.closest('.dashsel-wrap')) return;
  state.dashMenu = false;
  render();
});

/* 表格关键字过滤 */

document.addEventListener('input', e => {
  const id = e.target.dataset.filter;
  if (!id) return;
  const q = e.target.value.toLowerCase();
  if (id === 'dashitems') {
    $$('#dashitems .dmitem').forEach(el => {
      el.style.display = el.textContent.toLowerCase().includes(q) ? '' : 'none';
    });
    return;
  }
  const table = document.getElementById(id);
  if (!table) return;
  $$('tbody tr', table).forEach(tr => {
    tr.style.display = tr.textContent.toLowerCase().includes(q) ? '' : 'none';
  });
});

