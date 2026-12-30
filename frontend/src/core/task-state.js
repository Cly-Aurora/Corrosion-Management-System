/* task-state —— 检验任务纯展示/归属 helpers（测厚长期任务 + 数据核实任务），无 DOM */
import {
  taskConditionUnitIds,
  ownedCmlsForTask,
  findConditionUnit,
  taskTargetSurfaceLabels,
  errorDetail
} from './condition-review.js';
import { formatTemperatureDisplay } from './temperature-display.js';

const TASK_TYPE_THICKNESS = '测厚任务';
const TASK_TYPE_VERIFY = '数据核实任务';
const DV_TARGET_LABEL = '核实实际操作温度';
const THICKNESS_SOURCE_OPTIONS = Object.freeze(['日常巡检', '大修', '定检', '年度测厚']);

function text(value) {
  return String(value == null ? '' : value).trim();
}

function taskTypeOf(task) {
  return task && task.taskType === TASK_TYPE_VERIFY ? TASK_TYPE_VERIFY : TASK_TYPE_THICKNESS;
}

function isDataVerificationTask(task) {
  return taskTypeOf(task) === TASK_TYPE_VERIFY;
}

function taskTypeTone(task) {
  return isDataVerificationTask(task) ? 'amber' : 'blue';
}

function latestReturnOf(task) {
  if (!task || typeof task !== 'object') return null;
  const list = Array.isArray(task.returns) ? task.returns : [];
  if (list.length) return list[list.length - 1] || null;
  if (task.latestReturn && typeof task.latestReturn === 'object') return task.latestReturn;
  return null;
}

function latestEchOf(task) {
  const latest = latestReturnOf(task);
  if (latest && text(latest.ech)) return text(latest.ech);
  return text(task && task.ech);
}

function taskHasExecution(task) {
  if (!task || typeof task !== 'object') return false;
  if (isDataVerificationTask(task)) return task.status === '已闭环';
  const returns = Array.isArray(task.returns) ? task.returns : [];
  if (returns.length > 0) return true;
  if (latestReturnOf(task)) return true;
  return task.status === '已闭环' && Boolean(text(task.ech) || text(task.doneDate));
}

function taskMethodLabel(task) {
  if (isDataVerificationTask(task)) return DV_TARGET_LABEL;
  return text(task && task.method) || '—';
}

function taskActionLabel(task) {
  return isDataVerificationTask(task) ? '回传核实结果' : '回传测厚结果';
}

function taskStatusLabel(status) {
  return status === '在期' || status === '超期' ? `待执行（${status}）` : (status || '—');
}

function formatNumberLoose(value) {
  if (value == null || value === '') return '';
  const num = Number(value);
  if (!Number.isFinite(num)) return text(value);
  return String(num);
}

/* 返回用于卡片/表格展示的纯文本摘要素材；不拼接 HTML */
function taskLatestReturnInfo(task) {
  if (!task || typeof task !== 'object') return null;
  if (isDataVerificationTask(task)) {
    const result = task.verificationResult && typeof task.verificationResult === 'object' ? task.verificationResult : null;
    if (!result) return null;
    return {
      kind: 'verification',
      verifiedTemperatureC: result.verifiedTemperatureC,
      note: text(result.note),
      doneDate: text(result.doneDate || task.doneDate),
      verifiedBy: text(result.verifiedBy)
    };
  }
  const latest = latestReturnOf(task);
  if (!latest) {
    /* 旧已闭环测厚任务只用兼容字段读历史 */
    if (task.status === '已闭环' && (text(task.ech) || text(task.doneDate))) {
      return {
        kind: 'legacy',
        ech: text(task.ech),
        doneDate: text(task.doneDate),
        measuredThickness: task.measuredThickness == null ? null : task.measuredThickness,
        cmlName: '',
        currentRate: null,
        thicknessSource: ''
      };
    }
    return null;
  }
  return {
    kind: 'return',
    ech: text(latest.ech),
    doneDate: text(latest.doneDate),
    measuredThickness: latest.measuredThickness == null ? null : latest.measuredThickness,
    cmlName: text(latest.cmlName),
    currentRate: latest.currentRate == null ? null : latest.currentRate,
    deltaDays: latest.deltaDays == null ? null : latest.deltaDays,
    previousThickness: latest.previousThickness == null ? null : latest.previousThickness,
    previousDate: text(latest.previousDate),
    conclusion: text(latest.conclusion),
    thicknessSource: text(latest.thicknessSource)
  };
}

function latestReturnSummaryText(task) {
  const info = taskLatestReturnInfo(task);
  if (!info) return '';
  if (info.kind === 'verification') {
    const temp = info.verifiedTemperatureC == null ? '—' : `${formatTemperatureDisplay(info.verifiedTemperatureC)} ℃`;
    return `已核实 ${temp} · ${info.doneDate || '—'}`;
  }
  const parts = [];
  if (info.ech) parts.push(info.ech);
  if (info.measuredThickness != null && Number.isFinite(Number(info.measuredThickness))) parts.push(`${Number(info.measuredThickness)} mm`);
  if (info.currentRate != null && Number.isFinite(Number(info.currentRate))) parts.push(`速率 ${Number(info.currentRate)} mm/年`);
  if (info.doneDate) parts.push(info.doneDate);
  if (info.thicknessSource) parts.push(`来源：${info.thicknessSource}`);
  return parts.join(' · ');
}

function taskOwnedCmls(task, assets = [], cmls = []) {
  return ownedCmlsForTask(task, assets, cmls);
}

function taskTargetUnits(task, assets = []) {
  return taskConditionUnitIds(task, assets).map(unitId => findConditionUnit(assets, unitId)).filter(Boolean);
}

function taskTargetUnit(task, assets = []) {
  const units = taskTargetUnits(task, assets);
  return units.length === 1 ? units[0] : null;
}

function taskTargetLabel(task, assets = []) {
  return taskTargetSurfaceLabels(task, assets).join('、');
}

function taskReturnTargetState(task, assets = []) {
  const labels = taskTargetSurfaceLabels(task, assets);
  const invalid = !labels.length || labels.some(label => (
    String(label).includes('（已停用）') || String(label).startsWith('未知')
  ));
  return { labels, label: labels.join('、') || '未知目标接触面', invalid };
}

function isIsoCalendarDate(value) {
  const raw = typeof value === 'string' ? value : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const [year, month, day] = raw.split('-').map(Number);
  if (month < 1 || month > 12 || day < 1) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function todayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export {
  TASK_TYPE_THICKNESS,
  TASK_TYPE_VERIFY,
  DV_TARGET_LABEL,
  taskTypeOf,
  isDataVerificationTask,
  taskTypeTone,
  latestReturnOf,
  latestEchOf,
  taskHasExecution,
  taskMethodLabel,
  taskActionLabel,
  THICKNESS_SOURCE_OPTIONS,
  taskStatusLabel,
  taskLatestReturnInfo,
  latestReturnSummaryText,
  taskOwnedCmls,
  taskTargetUnits,
  taskTargetUnit,
  taskTargetSurfaceLabels,
  taskTargetLabel,
  taskReturnTargetState,
  isIsoCalendarDate,
  todayIso,
  formatNumberLoose,
  errorDetail
};
