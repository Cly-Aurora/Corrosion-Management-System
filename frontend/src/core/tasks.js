/* tasks —— 全局统一的检验计划 / 检验任务单一数据源（多回路实时联动） */
import DB from '../data/db.js';
import { state } from './store.js';
import { toast, modalHTML } from './ui.js';
import { hydrateWorkspace } from './sync.js';
import {
  taskTypeOf,
  isDataVerificationTask,
  taskStatusLabel,
  taskReturnTargetState,
  taskHasExecution,
  THICKNESS_SOURCE_OPTIONS,
  errorDetail
} from './task-state.js';

/* 同一任务请求去重，避免重复发放（按钮禁用 + 请求级保护） */
const pendingTaskRequests = new Set();

function getLoopMap() {
  if (DB.loopDataMap && Object.keys(DB.loopDataMap).length) return DB.loopDataMap;
  if (DB.loopLedger && DB.loopLedger.id) return { [DB.loopLedger.id]: DB.loopLedger };
  return {};
}

function allTasks() {
  const map = getLoopMap();
  const list = [];
  Object.values(map).forEach(lp => {
    (lp.tasks || []).forEach(t => {
      if (!t.loopId) t.loopId = lp.id;
      list.push(t);
    });
  });
  return list;
}

function tasksForLoop(loopId = 'C005') {
  const lp = getLoopMap()[loopId];
  return lp ? (lp.tasks || []) : [];
}

function tasksForAsset(assetId) {
  const tasks = allTasks();
  const exact = tasks.filter(t => Array.isArray(t.assetIds) && t.assetIds.includes(assetId));
  if (exact.length) return exact;
  const members = Object.values(getLoopMap()).flatMap(lp => lp.members || []);
  const mems = members.filter(m => {
    // 新范围成员的 tag 可能是 partId@tube，物理归属只认 canonical assetId；旧成员才回退 tag。
    const ownedAsset = String(m.assetId || '').trim();
    if (ownedAsset) return ownedAsset === assetId;
    return String(m.tag || '').replace(/顶部$|底部$|管程$|壳程$/, '') === assetId;
  });
  const mechs = new Set(mems.flatMap(m => (m.mech || '').split(/[\s，,、;；]+/).filter(Boolean)));
  return tasks.filter(t => mechs.has(t.dm));
}

function tasksForComponent(tag, assetId, mechs = []) {
  const tasks = allTasks();
  const exact = tasks.filter(t =>
    (Array.isArray(t.componentTags) && t.componentTags.includes(tag)) ||
    (assetId && Array.isArray(t.assetIds) && t.assetIds.includes(assetId))
  );
  if (exact.length) return exact;
  return tasks.filter(t => mechs.includes(t.dm));
}

function deriveCoverageStatus(tasks) {
  const active = (tasks || []).filter(t => t.status !== '已驳回');
  if (!active.length) return '未覆盖';
  const sts = new Set(active.map(t => t.status));
  if (sts.has('超期')) return '超期';
  if (sts.has('待确认')) return '待确认';
  if (sts.has('在期')) return '在期';
  return '已闭环';
}

function computeTaskCounts(tasks = allTasks()) {
  return {
    total: tasks.length,
    inTime: tasks.filter(t => t.status === '在期').length,
    overdue: tasks.filter(t => t.status === '超期').length,
    pendingConfirm: tasks.filter(t => t.status === '待确认').length,
    closed: tasks.filter(t => t.status === '已闭环').length,
    executed: tasks.filter(taskHasExecution).length,
    dismissed: tasks.filter(t => t.status === '已驳回').length
  };
}

function syncLoopStatusFromTasks(loopId) {
  const ids = loopId ? [loopId] : (DB.loops || []).map(l => l.id);
  ids.forEach(id => {
    const l = (DB.loops || []).find(x => x.id === id);
    if (l) l.status = deriveCoverageStatus(tasksForLoop(id));
  });
}

async function confirmTask(taskId, loopId) {
  const t = allTasks().find(x => x.id === taskId);
  if (!t) return false;
  const lid = loopId || t.loopId || 'C005';
  try {
    const res = await fetch(`/api/loops/${encodeURIComponent(lid)}/tasks/${encodeURIComponent(t.id)}/confirm`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast(errorDetail(data.detail, '确认任务失败，请刷新后重试'), 'warn');
      return false;
    }
    await hydrateWorkspace(true);
    toast(`任务 ${t.id} 已确认，进入「待执行（在期）」`);
    return true;
  } catch {
    toast('确认任务失败，请检查服务连接', 'warn');
    return false;
  }
}

function closeTask(taskId, loopId) {
  const t = allTasks().find(x => x.id === taskId);
  if (!t) return false;
  state.modal = 'closeTaskModal';
  state.modalPayload = { taskId: t.id, loopId: loopId || t.loopId || 'C005', taskType: taskTypeOf(t) };
  const old = document.getElementById('modal-host');
  if (old) old.remove();
  const host = document.createElement('div');
  host.id = 'modal-host';
  host.innerHTML = modalHTML('closeTaskModal');
  document.body.appendChild(host);
  return true;
}

function editTaskDueDate(taskId, loopId) {
  const t = allTasks().find(x => x.id === taskId);
  if (!t) return false;
  if (t.status !== '待确认') {
    toast('仅「待确认」任务可调整检验计划；确认后计划已锁定', 'warn');
    return false;
  }
  state.modal = 'dueDateModal';
  state.modalPayload = { taskId: t.id, loopId: loopId || t.loopId || 'C005', taskType: taskTypeOf(t) };
  const old = document.getElementById('modal-host');
  if (old) old.remove();
  const host = document.createElement('div');
  host.id = 'modal-host';
  host.innerHTML = modalHTML('dueDateModal');
  document.body.appendChild(host);
  return true;
}

async function submitCloseTask(taskId, loopId, payload) {
  const t = allTasks().find(x => x.id === taskId);
  if (!t) return false;
  const targetState = taskReturnTargetState(t, Array.isArray(DB.equipment) ? DB.equipment : []);
  if (targetState.invalid) {
    toast('目标接触面已停用或无法解析，本次不能回传；不会改投到其他接触面', 'warn');
    return false;
  }
  const guardKey = `close:${t.id}`;
  if (pendingTaskRequests.has(guardKey)) return false;
  let outbound = payload || {};
  if (!isDataVerificationTask(t)) {
    const source = String(outbound.thicknessSource || '').trim();
    if (!THICKNESS_SOURCE_OPTIONS.includes(source)) {
      toast('请选择测厚来源（日常巡检、大修、定检、年度测厚）', 'warn');
      return false;
    }
    outbound = { ...outbound, thicknessSource: source };
  }
  pendingTaskRequests.add(guardKey);
  const lid = loopId || t.loopId || 'C005';
  let res;
  let data;
  try {
    res = await fetch(`/api/loops/${encodeURIComponent(lid)}/tasks/${encodeURIComponent(t.id)}/close`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(outbound)
    });
    data = await res.json().catch(() => ({}));
  } catch {
    pendingTaskRequests.delete(guardKey);
    toast('回传失败，请检查服务连接后重试', 'warn');
    return false;
  }
  if (!res.ok) {
    pendingTaskRequests.delete(guardKey);
    toast(errorDetail(data.detail, '回传失败，任务状态未变更'), 'warn');
    return false;
  }
  await hydrateWorkspace(true);
  pendingTaskRequests.delete(guardKey);
  let message;
  if (isDataVerificationTask(t)) {
    const auto = data.autoRecognition && typeof data.autoRecognition === 'object' ? data.autoRecognition : null;
    if (auto) {
      if (auto.ok === true) {
        const tempText = data.temperatureChanged === true ? '工况温度已更新，' : '工况温度未变化，';
        message = `任务 ${t.id} 核实结果已提交；${tempText}已自动重新运行机理识别；原人工核认保留，新增/变化的推荐候选请人工复核`;
      } else {
        const reason = String(auto.reason || '').trim();
        const stateText = auto.attempted === true ? '自动重新识别未完成' : '自动重新识别未运行';
        message = `任务 ${t.id} 核实结果已提交；${stateText}${reason ? `：${reason}` : ''}；请人工处理后复核识别结果`;
      }
    } else {
      // 兼容旧后端响应：没有 autoRecognition 时绝不冒称已自动重跑。
      const invalidated = Boolean(data.recognitionInvalidated);
      const changed = data.temperatureChanged === true || invalidated;
      if (invalidated) {
        message = `任务 ${t.id} 核实结果已提交；工况温度已更新，原识别结果已失效，请重新运行机理识别`;
      } else if (changed) {
        message = `任务 ${t.id} 核实结果已提交；工况温度已更新，请重新运行机理识别`;
      } else {
        message = `任务 ${t.id} 核实结果已提交；工况温度未变化，原识别结果保持有效`;
      }
    }
  } else {
    const latest = data.return || data.task?.latestReturn || null;
    const echId = data.ech?.id || latest?.ech || '—';
    const status = data.task?.status || t.status;
    const cmlName = data.cml && data.cml.name ? data.cml.name : (latest && latest.cmlName);
    const dvTasks = Array.isArray(data.dataVerificationTasks) ? data.dataVerificationTasks : [];
    message = `任务 ${t.id} 回传已记录（${taskStatusLabel(status)}），生成新的检验记录 ${echId}`;
    if (latest && latest.measuredThickness != null) message += `；最新回传 ${latest.measuredThickness} mm（${latest.doneDate || '—'}）`;
    if (cmlName) message += `，已更新测点 ${cmlName}`;
    if (dvTasks.length) message += `；数据核实任务：${dvTasks.map(item => item.id || '—').join('、')}`;
  }
  toast(message);
  return true;
}

async function updateTaskDueDate(taskId, loopId, dueDate, method = undefined) {
  const t = allTasks().find(x => x.id === taskId);
  if (!t) return { ok: false };
  const guardKey = `due:${t.id}`;
  if (pendingTaskRequests.has(guardKey)) return { ok: false, busy: true };
  pendingTaskRequests.add(guardKey);
  const lid = loopId || t.loopId || 'C005';
  let res;
  let data;
  try {
    if (method !== undefined && method !== null && isDataVerificationTask(t)) {
      toast('数据核实任务只能调整到期日，不能修改测厚方式', 'warn');
      pendingTaskRequests.delete(guardKey);
      return { ok: false, validation: true };
    }
    const body = { dueDate };
    if (method !== undefined && method !== null) body.method = String(method).trim();
    res = await fetch(`/api/loops/${encodeURIComponent(lid)}/tasks/${encodeURIComponent(t.id)}/due-date`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    data = await res.json().catch(() => ({}));
  } catch {
    pendingTaskRequests.delete(guardKey);
    toast('修改到期日失败，请检查服务连接后重试', 'warn');
    return { ok: false, network: true };
  }
  if (!res.ok) {
    pendingTaskRequests.delete(guardKey);
    const detail = errorDetail(data.detail, '修改到期日失败，任务到期日未变更');
    toast(detail, 'warn');
    return { ok: false, status: res.status, detail };
  }
  await hydrateWorkspace(true);
  pendingTaskRequests.delete(guardKey);
  const changed = data.changed !== false;
  const methodChanged = data.methodChanged === true;
  const savedDue = data.task?.dueDate || dueDate;
  const savedMethod = data.task?.method || (method !== undefined && method !== null ? String(method).trim() : t.method);
  const dateChanged = savedDue !== (t.dueDate || '');
  if (dateChanged && methodChanged) toast(`任务 ${t.id} 已调整计划：到期日 ${savedDue}，测厚方式 ${savedMethod}`);
  else if (dateChanged) toast(`任务 ${t.id} 到期日已修改为 ${savedDue}`);
  else if (methodChanged) toast(`任务 ${t.id} 测厚方式已调整为 ${savedMethod}`);
  else toast(`任务 ${t.id} 计划未变化`);
  return { ok: true, changed, data };
}

async function dismissTask(taskId, loopId) {
  const t = allTasks().find(x => x.id === taskId);
  if (!t) return false;
  const lid = loopId || t.loopId || 'C005';
  try {
    const res = await fetch(`/api/loops/${encodeURIComponent(lid)}/tasks/${encodeURIComponent(t.id)}/dismiss`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: '工程师复核：触发误报，驳回归档' })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast(errorDetail(data.detail, '驳回任务失败'), 'warn');
      return false;
    }
    await hydrateWorkspace(true);
    toast(`任务 ${t.id} 已驳回并归档（误报）`);
    return true;
  } catch {
    toast('驳回任务失败，请检查服务连接', 'warn');
    return false;
  }
}

export {
  allTasks,
  tasksForLoop,
  tasksForAsset,
  tasksForComponent,
  deriveCoverageStatus,
  computeTaskCounts,
  syncLoopStatusFromTasks,
  confirmTask,
  closeTask,
  editTaskDueDate,
  submitCloseTask,
  updateTaskDueDate,
  dismissTask
};
