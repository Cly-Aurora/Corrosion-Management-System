/* sync —— 前后端工作区状态双向同步 */
import DB from '../data/db.js';
import { render } from './router.js';
import { buildPhysicalMemberList } from './parts.js';

function rebuildComponentsFromLoops() {
  /* 全量物理部件视图：以 asset.parts 为全集，loop.members 只作为 scopeRefs 附属；
     旧设备级成员仍由 buildPhysicalMemberList 内部兼容展开。 */
  const loops = DB.loopDataMap && Object.keys(DB.loopDataMap).length
    ? DB.loopDataMap
    : (DB.loopLedger && DB.loopLedger.id ? { [DB.loopLedger.id]: DB.loopLedger } : {});
  DB.components = buildPhysicalMemberList(DB.equipment || [], loops).map(member => ({
    ...member,
    name: member.isPart ? String(member.tag || member.unitId || '') : member.name,
    type: member.isPart ? '设备部件' : member.type,
    fm: member.fm || '待补充'
  }));
}

function applyBootstrapData(data) {
  if (!data || typeof data !== 'object') return;
  if (Array.isArray(data.loops)) {
    DB.loops = data.loops;
  }
  if (data.loopDataMap && typeof data.loopDataMap === 'object') {
    DB.loopDataMap = data.loopDataMap;
    if (data.loopDataMap.C005) {
      DB.loopLedger = data.loopDataMap.C005;
    } else {
      const first = Object.values(data.loopDataMap)[0];
      DB.loopLedger = first || { id: '', members: [], iows: [], tasks: [] };
    }
  }
  if (Array.isArray(data.equipment)) {
    // 原样透传设备记录（包含导入器写入的 parts 数组与每台的部件清单）。
    DB.equipment = data.equipment;
  }
  if (Array.isArray(data.cmls)) {
    DB.cmls = data.cmls;
  }
  if (Array.isArray(data.echs)) {
    DB.echs = data.echs;
  }
  if (Array.isArray(data.mechanisms)) {
    DB.mechanisms = data.mechanisms;
  }
  if (data.mechanismMeta && typeof data.mechanismMeta === 'object') {
    DB.mechanismMeta = data.mechanismMeta;
  }
  rebuildComponentsFromLoops();
}

async function hydrateWorkspace(shouldRender = true) {
  try {
    const res = await fetch('/api/bootstrap');
    if (!res.ok) return false;
    const data = await res.json();
    applyBootstrapData(data);
    if (shouldRender) render();
    return true;
  } catch {
    return false;
  }
}

export { hydrateWorkspace, applyBootstrapData, rebuildComponentsFromLoops };
