/* 全局事件：弹窗、标签页、下拉、表格过滤等 */
import DB from '../data/db.js';
import { state, ui } from '../core/store.js';
import { render } from '../core/router.js';
import { use } from '../core/registry.js';
import {
  $, $$, esc, toast, modalHTML, syncMechanismInput,
  commonTaskMechanisms, loopConditionUnitOptions, syncAddTaskMechanisms, addMemberTargetOptions,
  addMemberTargetAreaHTML,
  manualMemberPartInputsHTML, manualScopeOptionsHTML
} from '../core/ui.js';
import { hydrateWorkspace } from '../core/sync.js';
import { submitCloseTask, updateTaskDueDate, allTasks } from '../core/tasks.js';
import { resolveMechanism } from '../core/mechanisms.js';
import { isIsoCalendarDate, THICKNESS_SOURCE_OPTIONS, taskOwnedCmls } from '../core/task-state.js';
import { sourcePreviousMeasurement, thicknessCmlOptionText } from '../core/thickness-trends.js';
import { errorDetail, adjudicationFeedback } from '../core/condition-review.js';
import { parseTemperatureValue } from '../core/temperature-display.js';
import { buildImportToast } from '../core/import-feedback.js';
import { memberConditionUnitViews } from '../core/contact-surfaces.js';

let addMemberPending = false;

function syncAddMemberAsset(pickedId) {
  const setVal = (id, v) => { const el = document.getElementById(id); if (el && v != null) el.value = v; };
  const partHost = document.getElementById('m-mem-part-fields');
  if (!pickedId) {
    setVal('m-mem-tag', '');
    setVal('m-mem-name', '');
    if (partHost) partHost.innerHTML = '';
    return;
  }
  const asset = (DB.equipment || []).find(x => x.id === pickedId);
  if (!asset) return;
  setVal('m-mem-tag', asset.id || '');
  setVal('m-mem-name', asset.short || asset.description || asset.id || '');
  setVal('m-mem-ispipe', asset.isPipe ? 'true' : 'false');
  setVal('m-mem-group', asset.group || (asset.isPipe ? '工艺管道' : '容器类'));
  setVal('m-mem-mat', asset.material || '');
  setVal('m-mem-temp', asset.workT || asset.designT || '');
  const tk = asset.nominalTk != null ? asset.nominalTk
    : ((DB.cmls || []).find(c => c.assetId === asset.id || String(c.name || '').includes(asset.id))?.charTk);
  if (tk != null) setVal('m-mem-tk', String(tk));
  if (partHost) partHost.innerHTML = manualMemberPartInputsHTML(asset);
}

function syncAddMemberPart(partId) {
  const existingId = String(document.getElementById('m-mem-existing')?.value || '').trim();
  const asset = (DB.equipment || []).find(x => x.id === existingId);
  const part = asset && Array.isArray(asset.parts) ? asset.parts.find(p => p && String(p.id) === String(partId)) : null;
  const scope = document.getElementById('m-mem-scope');
  if (scope) scope.innerHTML = part ? manualScopeOptionsHTML(part) : '';
  return part || null;
}

function _memItemInputs() {
  return Array.from(document.querySelectorAll('input[name="m-mem-part-item"]') || []);
}

function syncAddMemberTargetArea(assetId) {
  const lid = (state.modalPayload && state.modalPayload.loopId) || 'C005';
  const area = document.getElementById('m-mem-target-area');
  if (!area) return;
  area.innerHTML = addMemberTargetAreaHTML(lid, assetId);
  syncAddMemberSelectAllState();
}

function syncAddMemberSelectAllState() {
  const inputs = _memItemInputs();
  if (!inputs.length) return;
  const enabled = inputs.filter(el => !el.disabled);
  const checkedCount = enabled.filter(el => el.checked).length;
  const selectAll = document.getElementById('m-mem-parts-select-all');
  if (selectAll) {
    selectAll.disabled = enabled.length === 0;
    selectAll.checked = enabled.length > 0 && checkedCount === enabled.length;
    selectAll.indeterminate = checkedCount > 0 && checkedCount < enabled.length;
  }
  const countEl = document.getElementById('m-mem-parts-count');
  if (countEl) {
    countEl.textContent = `已选 ${checkedCount} / ${enabled.length} 项`;
  }
}

function toggleAddMemberSelectAll(checked) {
  const inputs = _memItemInputs();
  if (!inputs.length) return;
  inputs.forEach(el => {
    if (!el.disabled) el.checked = Boolean(checked);
  });
  syncAddMemberSelectAllState();
}

async function handleRealModalSave(name) {
  const val = id => (document.getElementById(id)?.value || '').trim();
  const closeHost = () => {
    const host = document.getElementById('modal-host');
    if (host) host.remove();
  };

  if (name === 'newLoop') {
    const id = val('m-loop-id').toUpperCase();
    const loopName = val('m-loop-name');
    if (!id || !loopName) { toast('请填写回路编号和回路名称'); return true; }
    closeHost();
    const res = await fetch('/api/loops', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id,
        seq: val('m-loop-seq'),
        name: loopName,
        plant: val('m-loop-plant'),
        process: val('m-loop-process'),
        material: '',
        description: val('m-loop-desc'),
        mechanisms: []
      })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      toast(err.detail || '新建回路失败');
      return true;
    }
    await hydrateWorkspace(false);
    toast(`腐蚀回路 ${id} 已创建`);
    location.hash = `#/loop/${id}`;
    return true;
  }

  if (name === 'importExcel') {
    const fileInput = document.getElementById('m-import-file');
    const file = fileInput?.files?.[0];
    if (!file) { toast('请选择 .xlsx 台账文件'); return true; }
    const fd = new FormData();
    fd.append('file', file);
    fd.append('loop_id', val('m-import-loop'));
    closeHost();
    toast('正在解析并导入 Excel 台账…');
    const res = await fetch('/api/import/excel', { method: 'POST', body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { toast(data.detail || 'Excel 导入失败'); return true; }
    await hydrateWorkspace(false);
    const assets = Array.isArray(DB.equipment) ? DB.equipment : [];
    const loopMap = DB.loopDataMap && typeof DB.loopDataMap === 'object' ? DB.loopDataMap : {};
    const mountedPartIds = new Set(Object.values(loopMap).flatMap(lp => (lp && Array.isArray(lp.members) ? lp.members : []))
      .filter(m => m && m.memberKind === 'part' && m.partId).map(m => String(m.partId)));
    const computedUnmounted = assets.filter(a => a && !a.isPipe)
      .flatMap(a => (Array.isArray(a.parts) ? a.parts : []))
      .filter(p => p && p.id && !mountedPartIds.has(String(p.id))).length;
    const computedUnreferenced = assets.filter(a => a && Array.isArray(a.loopIds) && a.loopIds.length === 0).length;
    const unmountedPartCount = Number.isFinite(Number(data.unmountedPartCount)) ? Number(data.unmountedPartCount) : computedUnmounted;
    const unreferencedAssetCount = Number.isFinite(Number(data.unreferencedAssetCount)) ? Number(data.unreferencedAssetCount) : computedUnreferenced;
    state.importResult = { ...data, unmountedPartCount, unreferencedAssetCount };
    const reportHost = document.getElementById('modal-host') || document.createElement('div');
    reportHost.id = 'modal-host';
    reportHost.innerHTML = modalHTML('importResult');
    if (!reportHost.parentNode) document.body.appendChild(reportHost);
    toast(buildImportToast(state.importResult));
    const targetHash = `#/loop/${data.loopId}`;
    if (location.hash === targetHash) render(); else location.hash = targetHash;
    return true;
  }

  if (name === 'addMember') {
    const lid = state.modalPayload?.loopId || 'C005';
    if (addMemberPending) return true;
    const assetId = val('m-mem-asset');
    const asset = (DB.equipment || []).find(item => item && String(item.id) === assetId);
    if (!asset) {
      toast('请选择要挂载的设备或管道', 'warn');
      return true;
    }
    const parts = Array.isArray(asset.parts) ? asset.parts.filter(p => p && typeof p === 'object') : [];
    const options = addMemberTargetOptions(lid, asset.id);
    const wholeOpt = options.find(opt => opt.value === `asset:${asset.id}`) || null;
    let targets = [];

    if (asset.isPipe || !parts.length) {
      if (!wholeOpt || wholeOpt.disabled) {
        toast(wholeOpt && wholeOpt.units && wholeOpt.units.length ? '该对象已挂载到当前回路，无需重复挂载' : '该对象无可用核认单元', 'warn');
        return true;
      }
      targets = [{
        payload: { assetId: asset.id },
        label: asset.isPipe ? (asset.short || asset.id) : `整台设备（${asset.short || asset.name || asset.id}）`
      }];
    } else {
      const checkedInputs = _memItemInputs().filter(el => el.checked && !el.disabled);
      checkedInputs.forEach(el => {
        const target = String(el.value || '');
        if (target.startsWith('part:')) {
          const partId = target.slice(5);
          const part = parts.find(item => String(item.id) === partId);
          if (part) {
            targets.push({ payload: { assetId: asset.id, partId }, label: String(part.partName || partId) });
          }
        } else if (target.startsWith('primary:')) {
          const partId = target.slice(8);
          const part = parts.find(item => String(item.id) === partId);
          if (part) {
            targets.push({
              payload: { assetId: asset.id, partId, conditionUnitId: partId },
              label: `${String(part.partName || partId)} · 主接触面`
            });
          }
        } else if (target.startsWith('surface:')) {
          const unitId = target.slice(8);
          const parentPart = parts.find(item => item.id
            && memberConditionUnitViews({ memberKind: 'part', assetId: asset.id, partId: item.id, scopeStatus: 'all_surfaces' }, asset)
              .some(view => view.isSecondarySurface && view.unitId === unitId));
          if (parentPart) {
            targets.push({
              payload: { assetId: asset.id, partId: parentPart.id, conditionUnitId: unitId },
              label: `${String(parentPart.partName || parentPart.id)} · 第二接触面`
            });
          }
        }
      });
      if (!targets.length) {
        toast('请至少勾选一个要挂载的部件或接触面', 'warn');
        return true;
      }
    }

    const isBatch = targets.length > 1;
    const url = isBatch
      ? `/api/loops/${encodeURIComponent(lid)}/members/attach-batch`
      : `/api/loops/${encodeURIComponent(lid)}/members/attach`;
    const body = isBatch ? { items: targets.map(t => t.payload) } : targets[0].payload;
    const okMsg = isBatch
      ? `已将 ${targets.length} 项部件挂载到回路 ${lid}`
      : `已将 ${targets[0].label} 挂载到回路 ${lid}`;

    addMemberPending = true;
    let res;
    let data;
    try {
      try {
        res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
        data = await res.json().catch(() => ({}));
      } catch {
        toast('新增回路成员失败，请检查服务连接后重试', 'warn');
        return true;
      }
      if (res.ok) {
        closeHost();
        await hydrateWorkspace(true);
        toast(okMsg);
      } else {
        toast(errorDetail(data.detail, '新增回路成员失败'), 'warn');
      }
    } finally {
      addMemberPending = false;
    }
    return true;
  }

  if (name === 'addIow') {
    const lid = state.modalPayload?.loopId || 'C005';
    const variable = val('m-iow-var');
    const tag = val('m-iow-tag');
    if (!variable || !tag) { toast('请填写 IOW 变量与 PI 位号'); return true; }
    closeHost();
    const linkedDms = val('m-iow-dms').split(/[,，、;；]+/).map(s => s.trim()).filter(Boolean);
    const res = await fetch(`/api/loops/${encodeURIComponent(lid)}/iows`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        variable,
        tag,
        value: val('m-iow-val'),
        unit: val('m-iow-unit'),
        tMin: val('m-iow-tmin'),
        tMax: val('m-iow-tmax'),
        iMin: val('m-iow-imin'),
        iMax: val('m-iow-imax'),
        linkedDms
      })
    });
    if (res.ok) {
      await hydrateWorkspace(true);
      toast(`已添加 IOW：${variable}`);
    } else toast('添加 IOW 失败');
    return true;
  }

  if (name === 'evalIow') {
    const p = state.modalPayload || {};
    const newVal = val('m-eval-val');
    let res;
    let data;
    try {
      res = await fetch(`/api/loops/${encodeURIComponent(p.loopId || 'C005')}/iows/${encodeURIComponent(p.iowId)}/evaluate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value: newVal })
      });
      data = await res.json().catch(() => ({}));
    } catch {
      toast('评估 IOW 失败，请检查服务连接后重试', 'warn');
      return true;
    }
    if (!res.ok) {
      toast(errorDetail(data.detail, '评估 IOW 失败'), 'warn');
      return true;
    }
    await hydrateWorkspace(true);
    closeHost();
    const st = data.iow?.status || '';
    const adv = (data.advancedTasks || []).length;
    const crt = (data.createdTasks || []).length;
    toast(`PI 值已更新（状态：${st}）${adv ? `，提前 ${adv} 条任务` : ''}${crt ? `，新生成 ${crt} 条待确认任务` : ''}`);
    return true;
  }

  if (name === 'addTask') {
    const lid = state.modalPayload?.loopId || 'C005';
    const desc = val('m-task-desc');
    if (!desc) { toast('请填写检验任务说明'); return true; }
    const mechanism = resolveMechanism(val('m-task-dm'), DB.mechanisms);
    let conditionUnitIds = [];
    try {
      conditionUnitIds = $$('#m-task-units input[name="task-unit"]:checked').map(input => input.value).filter(Boolean);
    } catch {
      conditionUnitIds = [];
    }
    if (!conditionUnitIds.length) { toast('请至少选择一个已确认工况的核认单元'); return true; }
    const unitOptions = loopConditionUnitOptions(lid);
    const common = commonTaskMechanisms(unitOptions, conditionUnitIds);
    if (!common.length) {
      toast('所选目标核认单元无共同的人工生效机理，请先在设备详情完成人工核认（确定/疑似）', 'warn');
      return true;
    }
    if (!mechanism) {
      toast('请选择目标核认单元共同的人工生效机理', 'warn');
      return true;
    }
    if (!common.some(item => item.name === mechanism.name)) {
      toast('所选损伤机理不是全部目标核认单元的共同人工生效机理，请重新选择', 'warn');
      return true;
    }
    let res;
    let data;
    try {
      res = await fetch(`/api/loops/${encodeURIComponent(lid)}/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dm: mechanism.name,
          method: val('m-task-method') || mechanism.recommendedNdt,
          conditionUnitIds,
          desc,
          dueDate: val('m-task-due') || '2026-12-31',
          status: val('m-task-status') || '待确认'
        })
      });
      data = await res.json().catch(() => ({}));
    } catch {
      toast('创建任务失败，请检查服务连接后重试', 'warn');
      return true;
    }
    if (res.ok) {
      await hydrateWorkspace(true);
      closeHost();
      toast(`测厚任务 ${data.id || data.task?.id || ''} 已创建，待确认`);
    } else {
      toast(errorDetail(data.detail, '创建任务失败'), 'warn');
    }
    return true;
  }

  if (name === 'adjudicateMech') {
    const p = state.modalPayload || {};
    const status = val('m-adj-status');
    const reason = val('m-adj-reason');
    if (!status) { toast('请选择核认状态'); return true; }
    if (!reason) { toast('请填写核认理由（必填）'); return true; }
    closeHost();
    const res = await fetch(
      `/api/equipment/${encodeURIComponent(p.assetId)}/components/${encodeURIComponent(p.componentId || p.assetId)}/mechanisms/${encodeURIComponent(p.code)}/adjudicate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, reason })
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { toast(errorDetail(data.detail, '人工核认保存失败'), 'warn'); return true; }
    await hydrateWorkspace(true);
    const feedback = adjudicationFeedback(data, { code: p.code, name: p.name, status });
    toast(feedback.message, feedback.tone);
    return true;
  }

  if (name === 'closeTaskModal') {
    const p = state.modalPayload || {};
    const type = p.taskType === '数据核实任务' ? '数据核实任务' : '测厚任务';
    const doneDate = val('m-close-date');
    if (!isIsoCalendarDate(doneDate)) { toast('请选择合法的完成日期（YYYY-MM-DD）', 'warn'); return true; }
    if (type === '数据核实任务') {
      const tempRaw = val('m-verify-temp');
      const tempValue = parseTemperatureValue(tempRaw);
      if (tempValue === null) { toast('请输入有限数值的核实后操作温度，或进/出两端值（如 420/355.28 或 进420/出355.28）', 'warn'); return true; }
      const noteEl = document.getElementById('m-verify-note');
      const note = String(noteEl && noteEl.value != null ? noteEl.value : '').trim();
      if (!note) { toast('请填写核实说明（1–500 字符）', 'warn'); return true; }
      if (note.length > 500) { toast('核实说明不能超过 500 个字符', 'warn'); return true; }
      const ok = await submitCloseTask(p.taskId, p.loopId, {
        doneDate,
        verifiedTemperatureC: tempValue,
        verificationNote: note
      });
      if (ok) closeHost();
      return true;
    }
    const tkRaw = val('m-close-tk');
    const measuredThickness = tkRaw === '' ? NaN : Number(tkRaw);
    if (tkRaw === '' || !Number.isFinite(measuredThickness) || measuredThickness <= 0) {
      toast('请输入大于 0 的有限实测最小壁厚', 'warn');
      return true;
    }
    const thicknessSource = val('m-close-thickness-source');
    if (!THICKNESS_SOURCE_OPTIONS.includes(thicknessSource)) {
      toast('请选择测厚来源（日常巡检、大修、定检、年度测厚）', 'warn');
      return true;
    }
    const ok = await submitCloseTask(p.taskId, p.loopId, {
      doneDate,
      measuredThickness,
      cmlName: val('m-close-cml'),
      conclusion: val('m-close-conclusion'),
      thicknessSource
    });
    if (ok) closeHost();
    return true;
  }

  if (name === 'dueDateModal') {
    const p = state.modalPayload || {};
    const dueDate = val('m-due-date');
    if (!isIsoCalendarDate(dueDate)) { toast('请选择真实存在的合法日期（YYYY-MM-DD）', 'warn'); return true; }
    const methodEl = document.getElementById('m-due-method');
    let method;
    if (p.taskType !== '数据核实任务') {
      method = methodEl ? String(methodEl.value || '').trim() : '';
      if (!method) { toast('请选择测厚方式', 'warn'); return true; }
    }
    const result = await updateTaskDueDate(p.taskId, p.loopId, dueDate, method);
    if (result && result.ok) closeHost();
    return true;
  }

  if (name === 'recognizeResult') {
    const lid = state.recognizeResult?.loopId || state.modalPayload?.loopId || 'C005';
    const codes = $$('#modal-host [data-rec-code]:checked')
      .map(el => el.getAttribute('data-rec-code'))
      .filter(Boolean);
    if (!codes.length) { toast('请先勾选需要采纳的新增机理'); return true; }
    closeHost();
    const res = await fetch(`/api/loops/${encodeURIComponent(lid)}/apply-recognized-mechanisms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ codes })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { toast(errorDetail(data.detail, '回写机理失败'), 'warn'); return true; }
    await hydrateWorkspace(true);
    toast(`已采纳并回写 ${(data.added || []).length} 项腐蚀减薄机理至回路 ${lid}`);
    return true;
  }

  return false;
}

/* 回路级识别为后端批处理：成功后先把新保存的 recognition 等状态拉入内存（不立即重渲染，保留预览弹窗），
   再展示识别结果预览；这样关闭预览后任意页面的下一次渲染都能看到最新有效识别结果。 */
async function recognizeLoop(loopId = 'C005') {
  const lid = String(loopId || 'C005');
  let res;
  let data;
  try {
    res = await fetch(`/api/loops/${encodeURIComponent(lid)}/recognize-mechanisms`, { method: 'POST' });
    data = await res.json().catch(() => ({}));
  } catch {
    toast('机理识别请求失败，请检查后端服务', 'warn');
    return false;
  }
  if (!res.ok) {
    toast(errorDetail(data.detail, '机理识别失败'), 'warn');
    return false;
  }
  await hydrateWorkspace(false);
  state.modal = 'recognizeResult';
  state.modalPayload = { ...(state.modalPayload || {}), loopId: lid };
  state.recognizeResult = data;
  const old = document.getElementById('modal-host');
  if (old) old.remove();
  const host = document.createElement('div');
  host.id = 'modal-host';
  host.innerHTML = modalHTML('recognizeResult');
  document.body.appendChild(host);
  return true;
}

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
    if (e.target.closest('.tools')) return;
    const sec = el.closest('.section');
    if (!sec) return;
    sec.classList.toggle('collapsed');
    return;
  }
  if (action === 'tab') {
    e.preventDefault();
    state.tab[el.dataset.key] = el.dataset.tab;
    if (el.dataset.subview && ui.workpackView && typeof ui.workpackView === 'object') {
      ui.workpackView.subview = el.dataset.subview === 'tasks' ? 'tasks' : 'trend';
      ui.workpackView.drawerEchId = null;
    }
    render();
    return;
  }
  if (action === 'recognize-loop') {
    const lid = el.dataset.loop || state.modalPayload?.loopId || 'C005';
    toast(`正在识别回路 ${lid} 的腐蚀减薄机理…`);
    recognizeLoop(lid);
    return;
  }
  if (action === 'modal') {
    e.preventDefault();
    e.stopPropagation();
    state.modal = el.dataset.modal;
    state.modalCtx = el.dataset;
    state.modalPayload = {
      loopId: el.dataset.loop || state.modalPayload?.loopId || 'C005',
      iowId: el.dataset.iowId || '',
      variable: el.dataset.variable || '',
      tag: el.dataset.tag || '',
      unit: el.dataset.unit || '',
      value: el.dataset.value || '',
      assetId: el.dataset.asset || '',
      componentId: el.dataset.component || '',
      code: el.dataset.code || '',
      name: el.dataset.name || '',
      status: el.dataset.status || '',
      source: el.dataset.source || '',
      reason: el.dataset.reason || ''
    };
    const old = document.getElementById('modal-host');
    if (old) old.remove();
    const host = document.createElement('div');
    host.id = 'modal-host';
    host.innerHTML = modalHTML(state.modal);
    document.body.appendChild(host);
    return;
  }
  if (action === 'close-modal') {
    const insideModal = e.target.closest('[data-stop]');
    const isCloseBtn = e.target.closest('.x, button[data-action="close-modal"]');
    if (insideModal && !isCloseBtn) return;
    const host = document.getElementById('modal-host');
    if (host) host.remove();
    return;
  }
  if (action === 'modal-save') {
    const name = el.dataset.modal;
    handleRealModalSave(name).then(handled => {
      if (handled) return;
      const host = document.getElementById('modal-host');
      if (host) host.remove();
      if (typeof use('flowModalSave') === 'function' && use('flowModalSave')(name)) return;
      if (name === 'newEch') { toast('条件历史已创建 — 草稿'); render(); return; }
      toast('已保存');
    });
    return;
  }
  if (action === 'toggle-chk') {
    el.classList.toggle('on');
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

document.addEventListener('change', e => {
  if (e.target.id === 'm-mem-asset') {
    syncAddMemberTargetArea(e.target.value);
    return;
  }
  if (e.target.id === 'm-mem-parts-select-all') {
    toggleAddMemberSelectAll(Boolean(e.target.checked));
    return;
  }
  if (e.target.name === 'm-mem-part-item') {
    syncAddMemberSelectAllState();
    return;
  }
  if (e.target.matches && e.target.matches('input[name="task-unit"]')) {
    syncAddTaskMechanisms();
    return;
  }
  if (e.target.matches && e.target.matches('[data-mech-input], [data-mech-select]')) {
    syncMechanismInput(e.target);
    return;
  }
  if (e.target.id === 'm-mem-existing') {
    syncAddMemberAsset(e.target.value);
    return;
  }
  if (e.target.id === 'm-mem-part') {
    syncAddMemberPart(e.target.value);
    return;
  }
  if (e.target.id === 'eqd-thickness-part') {
    const target = e.target;
    const dataset = target.dataset || {};
    const current = ui.thicknessTrend && ui.thicknessTrend.equipmentId ? ui.thicknessTrend.equipmentId : '';
    ui.thicknessTrend = {
      equipmentId: dataset.equipmentId || current,
      partId: target.value == null ? '' : String(target.value)
    };
    if (ui.workpackView && typeof ui.workpackView === 'object') {
      ui.workpackView.selectedDate = 'ALL';
      ui.workpackView.selectedSource = 'ALL';
      ui.workpackView.selectedTaskId = 'ALL';
      ui.workpackView.drawerEchId = null;
    }
    render();
    return;
  }
  if (e.target.id === 'm-close-thickness-source') {
    const cmlSelect = document.getElementById('m-close-cml');
    if (!cmlSelect) return;
    const taskId = state.modalPayload && state.modalPayload.taskId;
    const tasks = allTasks();
    const task = taskId ? tasks.find(item => item && item.id === taskId) : null;
    if (!task) return;
    const owned = taskOwnedCmls(task, Array.isArray(DB.equipment) ? DB.equipment : [], Array.isArray(DB.cmls) ? DB.cmls : []);
    if (!owned.length) return;
    const keep = cmlSelect.value == null ? '' : String(cmlSelect.value);
    const source = e.target.value == null ? '' : String(e.target.value).trim();
    const options = [];
    if (owned.length > 1) {
      options.push('<option value="">请选择归属 CML（存在多个归属测点，必须显式指定）</option>');
    }
    owned.forEach(cml => {
      const name = String(cml.name == null ? '' : cml.name);
      const previous = source
        ? sourcePreviousMeasurement({ tasks, cmlName: name, source })
        : null;
      const label = thicknessCmlOptionText(name, source, previous);
      const selected = owned.length === 1 ? (!keep || name === keep) : name === keep;
      options.push(`<option value="${esc(name)}"${selected ? ' selected' : ''}>${esc(label)}</option>`);
    });
    cmlSelect.innerHTML = options.join('');
    if (keep) cmlSelect.value = keep;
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

export {
  handleRealModalSave,
  recognizeLoop,
  syncAddMemberAsset,
  syncAddMemberPart,
  syncAddMemberTargetArea,
  syncAddMemberTargetArea as syncAddMemberTarget,
  syncAddMemberSelectAllState,
  toggleAddMemberSelectAll
};
