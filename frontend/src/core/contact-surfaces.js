/* 物理部件 × 接触面：纯数据 helpers；线索只消费后端只读副本，不在此复制推断算法。 */
import { hasPartRecognitionReport } from './part-recognition.js';

const ELIGIBLE_PART_NAMES = ['列管', '筒体', '封头'];
const PRIMARY_LABELS = {
  '列管': '管内壁 · 管程',
  '筒体': '筒体内壁 · 设备介质',
  '封头': '封头内壁 · 设备介质'
};
const SECONDARY_LABELS = {
  '列管': '管外壁 · 壳程',
  '筒体': '筒体外壁（夹套覆盖段）· 夹套介质',
  '封头': '封头外壁（夹套覆盖段）· 夹套介质'
};
export const MULTI_MEDIUM_CLUE_NOTE = '系统线索仅供工程师核认，不代表已确认存在多介质接触';

function text(value) {
  return String(value == null ? '' : value).trim();
}

function array(value) {
  return Array.isArray(value) ? value : [];
}

export function eligiblePart(part) {
  return Boolean(part && typeof part === 'object' && ELIGIBLE_PART_NAMES.includes(text(part.partName)));
}

export function multiMediumDecision(part) {
  if (!part || typeof part !== 'object') return null;
  const review = part.multiMediumReview;
  return review && typeof review === 'object' && typeof review.exists === 'boolean' ? review.exists : null;
}

export function multiMediumClue(part, _asset) {
  const source = part && typeof part === 'object' ? part : {};
  if (source.multiMediumClue && typeof source.multiMediumClue === 'object' && !Array.isArray(source.multiMediumClue)) {
    return source.multiMediumClue;
  }
  return {
    eligible: eligiblePart(source),
    possible: false,
    summary: '未发现多介质线索',
    evidence: [],
    note: MULTI_MEDIUM_CLUE_NOTE
  };
}

export function primarySurfaceLabel(part) {
  const name = text(part && part.partName);
  return PRIMARY_LABELS[name] || name || text(part && part.name) || text(part && part.id);
}

export function secondarySurfaceLabel(partName) {
  const name = text(partName);
  return SECONDARY_LABELS[name] || name;
}

export function isSecondarySurface(unit) {
  return Boolean(unit && typeof unit === 'object' && unit.isSecondarySurface === true);
}

export function ownerPartId(unit) {
  if (!unit || typeof unit !== 'object') return '';
  if (isSecondarySurface(unit)) {
    return text(unit.parentPartId) || text(unit.id).replace(/@outer$/, '');
  }
  return text(unit.id);
}

export function unitSurfaceLabel(unit) {
  if (!unit || typeof unit !== 'object') return '';
  if (isSecondarySurface(unit)) {
    return text(unit.surfaceLabel) || secondarySurfaceLabel(unit.partName || unit.name);
  }
  if (multiMediumDecision(unit) === true) return primarySurfaceLabel(unit);
  return text(unit.partName) || text(unit.name) || text(unit.id);
}

export function conditionUnitId(asset, part) {
  if (part) return text(part.id) || `${text(asset && asset.id)}-${text(part.partName)}`;
  return text(asset && asset.id);
}

export function unitView(asset, part = null) {
  const a = asset && typeof asset === 'object' ? asset : {};
  const target = part && typeof part === 'object' ? part : null;
  const unitId = conditionUnitId(a, target);
  const review = target ? target.conditionReview : a.conditionReview;
  const recognition = target ? target.recognition : a.recognition;
  const sourceConflict = target ? target.sourceConflict : a.sourceConflict;
  const secondary = isSecondarySurface(target);
  const multi = Boolean(target && !secondary && multiMediumDecision(target) === true);
  const surfaceLabel = secondary
    ? (text(target.surfaceLabel) || secondarySurfaceLabel(target.partName))
    : (multi ? primarySurfaceLabel(target) : '');
  const partName = target ? text(target.partName) : '';
  const displayName = secondary
    ? (partName && surfaceLabel ? `${partName} · ${surfaceLabel}` : (partName || surfaceLabel || unitId))
    : (multi ? surfaceLabel : (partName || text(a.short) || unitId));
  return {
    unitId,
    assetId: text(a.id),
    name: displayName,
    shortName: displayName,
    parentName: text(a.short) || text(a.id),
    partName,
    physicalPartId: target ? (secondary ? ownerPartId(target) : text(target.id)) : '',
    surfaceKey: target ? (secondary ? (text(target.surfaceKey) || 'outer') : 'primary') : '',
    surfaceLabel,
    isSecondarySurface: secondary,
    isPart: Boolean(target),
    part: target,
    asset: a,
    unit: target || a,
    conditionReview: review && typeof review === 'object' ? review : null,
    recognition: recognition && typeof recognition === 'object' ? recognition : null,
    sourceConflict: sourceConflict && typeof sourceConflict === 'object' ? sourceConflict : null
  };
}

export function surfaceUnitsForPart(asset, part) {
  if (!part || typeof part !== 'object') return [];
  const units = [unitView(asset, part)];
  const secondary = part.secondarySurface;
  if (eligiblePart(part) && multiMediumDecision(part) === true && secondary && typeof secondary === 'object') {
    units.push(unitView(asset, secondary));
  }
  return units;
}

export function primaryUnitsForAsset(asset) {
  if (!asset || typeof asset !== 'object') return [];
  const parts = array(asset.parts).filter(item => item && typeof item === 'object');
  if (parts.length) return parts.map(part => unitView(asset, part));
  if (hasPartRecognitionReport(asset)) return [];
  return [unitView(asset, null)];
}

export function activeConditionUnitsForAsset(asset) {
  if (!asset || typeof asset !== 'object') return [];
  const parts = array(asset.parts).filter(item => item && typeof item === 'object');
  if (parts.length) return parts.flatMap(part => surfaceUnitsForPart(asset, part));
  if (hasPartRecognitionReport(asset)) return [];
  return [unitView(asset, null)];
}

/* 只读定位：包含停用但仍留存的第二面，不参与 active 操作/解析。 */
export function storedSurfaceUnitsForAsset(asset) {
  if (!asset || typeof asset !== 'object') return [];
  const units = [];
  array(asset.parts).filter(item => item && typeof item === 'object').forEach(part => {
    units.push(unitView(asset, part));
    const secondary = part.secondarySurface;
    if (secondary && typeof secondary === 'object') {
      const view = unitView(asset, secondary);
      view.inactive = multiMediumDecision(part) !== true;
      units.push(view);
    }
  });
  if (!units.length && (!hasPartRecognitionReport(asset) || asset.isPipe)) units.push(unitView(asset, null));
  return units;
}

/* 回路成员 -> 活跃条件单元的统一唯一展开：任务目标、部件视图、DB.components 共用。 */
export function memberConditionUnitViews(member, asset) {
  if (!member || typeof member !== 'object' || !asset || typeof asset !== 'object') return [];
  const memberAsset = text(member.assetId);
  if (memberAsset && memberAsset !== text(asset.id)) return [];
  const kind = text(member.memberKind);
  const partId = text(member.partId);
  const parts = array(asset.parts).filter(part => part && typeof part === 'object');
  if (kind === 'surface') {
    const uid = text(member.conditionUnitId || member.tag);
    if (!uid || !partId || !parts.length) return [];
    const part = parts.find(item => text(item.id) === partId);
    if (!part) return [];
    return surfaceUnitsForPart(asset, part).filter(view => view.isSecondarySurface && view.unitId === uid);
  }
  if (kind === 'part' || partId) {
    if (!partId || !parts.length) return [];
    const part = parts.find(item => text(item.id) === partId);
    if (!part) return [];
    const units = surfaceUnitsForPart(asset, part);
    const primary = units.find(view => !view.isSecondarySurface);
    if (text(member.scopeStatus) === 'primary_surface') return primary ? [primary] : [];
    const scopeSide = text(member.scopeSide);
    const allSurfaces = text(member.scopeStatus) === 'all_surfaces' || !scopeSide;
    const secondary = units.filter(view => view.isSecondarySurface && (allSurfaces || text(view.unit && view.unit.side) === scopeSide));
    return primary ? [primary, ...secondary] : secondary;
  }
  if (kind === 'pipe') {
    return asset.isPipe ? activeConditionUnitsForAsset(asset) : [];
  }
  if (kind === 'asset') {
    if (text(member.scopeStatus) === 'all_surfaces') return activeConditionUnitsForAsset(asset);
    return activeConditionUnitsForAsset(asset).filter(view => view.unitId === text(asset.id) && !view.isPart);
  }
  // 旧设备级成员：整台兼容展开。
  return activeConditionUnitsForAsset(asset);
}
