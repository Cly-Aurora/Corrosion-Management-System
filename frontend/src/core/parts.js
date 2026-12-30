/* parts —— 设备拆分受压部件的纯函数：成员展开、部件计数与 CML 匹配 */
import { hasPartRecognitionReport } from './part-recognition.js';
import { validRecognitionOf, candidateItemsFromRecognition } from './condition-review.js';
import { formatTemperatureDisplay } from './temperature-display.js';
import { memberConditionUnitViews } from './contact-surfaces.js';

const COMPONENT_SUFFIXES = ['顶部', '底部', '管程', '壳程', '管箱', '封头', '筒体', '入口', '出口'];

function toFiniteNumber(value) {
  if (value == null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function formatNumber(value, digits = 2) {
  const number = toFiniteNumber(value);
  return number == null ? '—' : number.toFixed(digits);
}

function splitMechanisms(value) {
  const raw = Array.isArray(value)
    ? value
    : String(value == null ? '' : value).split(/[\s，,、;；]+/);
  const seen = new Set();
  const result = [];
  raw.forEach(item => {
    const text = String(item == null ? '' : item).trim();
    if (text && !seen.has(text)) {
      seen.add(text);
      result.push(text);
    }
  });
  return result;
}

function resolveAssetId(tag, equipment = []) {
  const raw = String(tag == null ? '' : tag).trim();
  if (!raw) return '';
  const assets = Array.isArray(equipment) ? equipment : [];
  if (assets.some(asset => asset && asset.id === raw)) return raw;
  for (const suffix of COMPONENT_SUFFIXES) {
    if (raw.length > suffix.length && raw.endsWith(suffix)) {
      return raw.slice(0, -suffix.length);
    }
  }
  return raw;
}

function assetParts(asset) {
  return asset && Array.isArray(asset.parts) ? asset.parts.filter(Boolean) : [];
}

function assetPartCount(asset) {
  return assetParts(asset).length;
}

function isEffectiveMechanism(item) {
  return Boolean(item && item.source === '人工' && (item.status === '确定' || item.status === '疑似'));
}

function hasOwn(obj, key) {
  return Boolean(obj && Object.prototype.hasOwnProperty.call(obj, key));
}

function enrichPhysicalPart(member, asset, part, index = 0) {
  const partName = String(part.partName == null ? '' : part.partName).trim();
  const assetId = String(part.assetId || (asset && asset.id) || member.assetId || '');
  const partId = String(part.id || (assetId && partName ? `${assetId}-${partName}` : `${member.tag}#${index + 1}`));
  const parentMechs = splitMechanisms(member.mechs != null ? member.mechs : member.mech);
  const ownMechs = splitMechanisms(part.mechs);
  const mechs = ownMechs.length ? ownMechs : parentMechs;
  return {
    ...member,
    tag: String(member.tag || partId),
    assetId,
    asset,
    isPart: true,
    partId,
    unitId: partId,
    partName,
    material: part.material == null ? '' : part.material,
    nominalTk: part.nominalTk == null ? null : part.nominalTk,
    ca: part.ca == null ? '' : part.ca,
    side: part.side || member.scopeSide || '',
    scopeSides: Array.isArray(part.scopeSides) ? part.scopeSides.slice() : part.scopeSides,
    scopeCoverageStatus: part.scopeCoverageStatus,
    ...(part.scopeReason ? { scopeReason: part.scopeReason } : {}),
    mechs,
    mech: mechs.join(' '),
    cmlName: String(part.cmlName || ''),
    recognizedMechanisms: Array.isArray(part.recognizedMechanisms) ? part.recognizedMechanisms : undefined,
    conditionReview: part.conditionReview && typeof part.conditionReview === 'object' ? part.conditionReview : undefined,
    recognition: part.recognition && typeof part.recognition === 'object' ? part.recognition : undefined,
    part
  };
}

function expandMemberParts(member, asset) {
  if (!member || typeof member !== 'object') return [];
  const parts = assetParts(asset);
  const preExpanded = hasOwn(member, 'partId') || hasOwn(member, 'memberKind');
  if (preExpanded) {
    const views = memberConditionUnitViews(member, asset);
    if (!views.length) return [];
    if (member.memberKind === 'surface') {
      const view = views[0];
      const physicalId = String(view.physicalPartId || member.partId || '');
      const part = parts.find(item => String(item.id || '') === physicalId);
      if (!part) return [];
      const enriched = enrichPhysicalPart({ ...member, tag: view.unitId }, asset, part);
      return [{
        ...enriched,
        tag: view.unitId,
        unitId: view.unitId,
        conditionUnitId: view.unitId,
        isSecondarySurface: true,
        surfaceId: view.unitId,
        surfaceKey: view.surfaceKey,
        surfaceLabel: view.surfaceLabel || enriched.surfaceLabel || '',
        side: view.unit && view.unit.side ? view.unit.side : enriched.side,
        conditionReview: view.conditionReview || undefined,
        recognition: view.recognition || undefined,
        part: view.unit || part
      }];
    }
    if (member.memberKind === 'asset' && member.scopeStatus === 'all_surfaces' && parts.length) {
      return parts.map((part, index) => {
        const partId = String(part.id || `${asset.id}-${part.partName || index + 1}`);
        return enrichPhysicalPart({ ...member, tag: partId }, asset, part, index);
      });
    }
    if (member.memberKind === 'part' || member.memberKind === 'asset' && parts.length) {
      const partId = String(member.partId || '').trim();
      if (!partId) return [];
      const part = parts.find(item => String(item.id || '') === partId);
      if (!part) return [];
      return [enrichPhysicalPart({ ...member, tag: member.tag || partId }, asset, part)];
    }
    // pipe / 无部件资产级单元：仅返回 helper 确认的资产自身 unit。
    return views.filter(view => !view.isPart).map(view => ({
      ...member,
      ...(asset ? { asset } : {}),
      assetId: String(view.assetId || (asset && asset.id) || ''),
      tag: view.unitId,
      unitId: view.unitId,
      partId: '',
      ...(asset ? { conditionReview: asset.conditionReview, recognition: asset.recognition } : {})
    }));
  }
  if (!parts.length) {
    if (hasPartRecognitionReport(asset)) return [];
    const assetRec = asset && Array.isArray(asset.recognizedMechanisms) ? asset.recognizedMechanisms : null;
    const assetId = String(member.assetId || member.tag || (asset && asset.id) || '');
    const extra = {
      unitId: assetId,
      conditionReview: asset && asset.conditionReview ? asset.conditionReview : undefined,
      recognition: asset && asset.recognition ? asset.recognition : undefined
    };
    return assetRec ? [{ ...member, ...extra, recognizedMechanisms: assetRec }] : [{ ...member, ...extra }];
  }
  // 旧成员无 memberKind/partId：沿用整台展开兼容；导出键仍是物理 partId。
  return parts.map((part, index) => {
    const partId = String(part.id || `${(asset && asset.id) || member.assetId || member.tag || ''}-${part.partName || index + 1}`);
    return enrichPhysicalPart({ ...member, tag: partId }, asset, part, index);
  });
}

function pushScopeRef(map, unitId, ref) {
  if (!unitId || !ref || !ref.loopId) return;
  const key = `${ref.loopId}|${ref.scopeSide || ''}|${ref.tag || ''}`;
  const existing = map.get(unitId) || [];
  if (existing.some(item => item._key === key)) return;
  existing.push({ ...ref, _key: key });
  map.set(unitId, existing);
}

function cleanScopeRefs(map, unitId) {
  return (map.get(unitId) || [])
    .slice()
    .sort((a, b) => `${a.loopId}|${a.scopeSide || ''}|${a.tag || ''}`.localeCompare(`${b.loopId}|${b.scopeSide || ''}|${b.tag || ''}`))
    .map(({ _key, ...ref }) => ref);
}

function physicalMechanismSummary(partOrAsset, mechs, refs) {
  const valid = validRecognitionOf(partOrAsset || {});
  const names = valid
    ? candidateItemsFromRecognition(valid.mechanisms).map(item => String(item.name || '').trim()).filter(Boolean)
    : [];
  if (!names.length) names.push(...(Array.isArray(mechs) ? mechs : []));
  if (!names.length) {
    const first = (refs || [])[0];
    if (first && first.member) names.push(...splitMechanisms(first.member.mech));
  }
  return Array.from(new Set(names)).join(' / ') || '待补充';
}

function scopeAliasFields(refs) {
  const first = (refs || [])[0];
  const risk = first && first.member && first.member.riskEval;
  const temp = first && first.member && first.member.temp;
  return {
    loop: first ? String(first.loopId || '') : '',
    critical: risk ? `风险 ${risk}` : '—',
    rbi: formatTemperatureDisplay(temp) ? `${formatTemperatureDisplay(temp)} ℃` : '—',
    scopeRefs: refs || [],
    unmounted: !(refs && refs.length)
  };
}

/* 物理部件视图：asset.parts 是全集（按 partId 去重）；loop.members 只作 scopeRefs 附属。 */
function buildPhysicalMemberList(equipment = [], loops = {}) {
  const assets = (Array.isArray(equipment) ? equipment : []).filter(asset => asset && typeof asset === 'object' && asset.id);
  const assetsById = new Map(assets.map(asset => [String(asset.id), asset]));
  const loopList = (Array.isArray(loops) ? loops : Object.values(loops || {}))
    .filter(loop => loop && typeof loop === 'object')
    .slice()
    .sort((a, b) => String(a.id || '').localeCompare(String(b.id || '')));
  const partRefs = new Map();
  const assetRefs = new Map();
  loopList.forEach(loop => {
    const loopId = String(loop.id || '');
    (Array.isArray(loop.members) ? loop.members : []).forEach(member => {
      if (!member || typeof member !== 'object') return;
      const rawAssetId = String(member.assetId || '').trim();
      const assetId = rawAssetId && assetsById.has(rawAssetId) ? rawAssetId : resolveAssetId(member.tag, assets);
      const asset = assetsById.get(assetId);
      if (!asset) return;
      const views = memberConditionUnitViews({ ...member, assetId }, asset);
      views.forEach(view => {
        if (view.isPart) {
          const physicalId = String(view.physicalPartId || view.unitId);
          pushScopeRef(partRefs, physicalId, {
            loopId, unitId: view.unitId, scopeSide: view.isSecondarySurface ? (view.unit && view.unit.side ? String(view.unit.side) : null) : (member.scopeSide == null ? null : String(member.scopeSide)),
            tag: view.unitId, scopeStatus: String(member.scopeStatus || (member.scopeSide ? 'resolved' : '')),
            surfaceId: view.isSecondarySurface ? view.unitId : undefined,
            isSecondarySurface: view.isSecondarySurface === true,
            scopeLabel: view.surfaceLabel || '', member
          });
        } else {
          pushScopeRef(assetRefs, assetId, {
            loopId, unitId: view.unitId, scopeSide: null, tag: view.unitId,
            scopeStatus: String(member.scopeStatus || 'not_applicable'), member
          });
        }
      });
    });
  });

  const list = [];
  assets.forEach(asset => {
    const assetId = String(asset.id);
    const rawParts = assetParts(asset);
    const parts = [];
    const seen = new Set();
    rawParts.forEach(part => {
      const partId = String(part.id || '');
      if (!partId || seen.has(partId)) return;
      seen.add(partId);
      parts.push(part);
    });
    if (parts.length) {
      parts.forEach(part => {
        const partId = String(part.id);
        const refs = cleanScopeRefs(partRefs, partId);
        const mechs = splitMechanisms(part.mechs);
        const entry = {
          ...part,
          tag: partId,
          unitId: partId,
          partId,
          assetId,
          asset,
          isPart: true,
          partName: String(part.partName || ''),
          material: part.material == null ? '' : part.material,
          nominalTk: part.nominalTk == null ? null : part.nominalTk,
          ca: part.ca == null ? '' : part.ca,
          side: part.side || '',
          cmlName: String(part.cmlName || ''),
          mechs,
          part,
          ...scopeAliasFields(refs)
        };
        entry.fm = physicalMechanismSummary({ conditionReview: part.conditionReview, recognition: part.recognition }, mechs, refs);
        list.push(entry);
      });
      return;
    }
    // 无物理部件的资产：管道与旧式无识别报告资产保留资产级兼容；有识别报告却无可用部件的不伪造组件。
    if (!asset.isPipe && hasPartRecognitionReport(asset)) return;
    const refs = cleanScopeRefs(assetRefs, assetId);
    // 旧式无 parts 设备只有在旧成员确实引用时才保留资产级回退；不把全库旧资产伪造成部件。
    if (!asset.isPipe && !refs.length) return;
    const first = refs[0] && refs[0].member;
    const mechs = splitMechanisms(first && first.mech);
    const name = first && first.tag
      ? `${first.tag}${first.name ? `（${first.name}）` : ''}`
      : `${assetId}${asset.short ? `（${asset.short}）` : ''}`;
    const entry = {
      ...asset,
      name,
      tag: first && first.tag ? String(first.tag) : assetId,
      type: asset.isPipe ? '管道部件' : '设备部件',
      assetId,
      asset,
      unitId: assetId,
      partId: '',
      mechs,
      conditionReview: asset.conditionReview,
      recognition: asset.recognition,
      ...scopeAliasFields(refs)
    };
    entry.fm = physicalMechanismSummary(asset, mechs, refs);
    list.push(entry);
  });
  return list;
}

function findPartCml(cmls, member) {
  if (!member || !member.isPart) return null;
  const list = Array.isArray(cmls) ? cmls : [];
  const cmlName = String(member.cmlName || '').trim();
  if (cmlName) {
    const exact = list.find(cml => cml && cml.name === cmlName);
    if (exact) return exact;
  }
  const assetId = String(member.assetId || '').trim();
  const partName = String(member.partName || '').trim();
  if (!assetId || !partName) return null;
  return list.find(cml => cml && cml.assetId === assetId
    && (cml.partName === partName || cml.position === partName)) || null;
}

function findLegacyCml(cmls, member) {
  const list = Array.isArray(cmls) ? cmls : [];
  const assetId = String((member && member.assetId) || '').replace(/顶部$|底部$|管程$|壳程$|管箱$/, '');
  if (!assetId) return list[0] || null;
  const shortId = assetId.replace('450-', '').replace('600-', '').replace('400-', '')
    .replace('-C5B-H80', '').replace('-C3B-H', '').replace('-C1C-H', '');
  const text = cml => `${cml && cml.name ? cml.name : ''} ${cml && cml.desc ? cml.desc : ''}`;
  return list.find(cml => cml && cml.assetId === assetId)
    || list.find(cml => cml && (String(cml.name || '').includes(assetId) || String(cml.name || '').includes(shortId)
      || String(cml.desc || '').includes(assetId) || String(cml.desc || '').includes(shortId)))
    || list.find(cml => cml && text(cml).includes(assetId))
    || list[0]
    || null;
}

function cmlForMemberIn(cmls, member) {
  if (!member) return null;
  if (member.isPart) return findPartCml(cmls, member);
  const list = Array.isArray(cmls) ? cmls : [];
  return findLegacyCml(list, member);
}

export {
  COMPONENT_SUFFIXES,
  toFiniteNumber,
  formatNumber,
  splitMechanisms,
  resolveAssetId,
  assetParts,
  assetPartCount,
  isEffectiveMechanism,
  expandMemberParts,
  buildPhysicalMemberList,
  findPartCml,
  findLegacyCml,
  cmlForMemberIn
};
