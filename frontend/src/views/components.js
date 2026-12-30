/* components —— 部件管理与「部件与机理」聚焦工作台（扁平 3 层结构） */
import DB from '../data/db.js';
import { ui } from '../core/store.js';
import { render } from '../core/router.js';
import { esc, statusChip, crumbs, pageHead, toast } from '../core/ui.js';
import { registerRoutes } from '../core/router.js';
import { allTasks, deriveCoverageStatus, confirmTask, closeTask, dismissTask, editTaskDueDate } from '../core/tasks.js';
import { sameMechanism } from '../core/mechanisms.js';
import { hydrateWorkspace } from '../core/sync.js';
import {
  isConditionConfirmed,
  validRecognitionOf,
  candidateItemsFromRecognition,
  effectiveConditionMaterial,
  errorDetail,
  findConditionUnit,
  conditionFieldsFor,
  adjudicationFeedback,
  MECHANISM_ADJUDICATION_OPTIONS
} from '../core/condition-review.js';
import {
  draftFor,
  saveConditionReview,
  selectMultiMedium,
  ensureConditionView
} from './condition-review.js';
import {
  PRIMARY_SURFACE_LABELS,
  SECONDARY_SURFACE_LABELS,
  buildComponentUnits,
  computeComponentMetrics,
  filterTriageUnits,
  filterRegisterUnits
} from '../core/components-workbench.js';
import { surfaceUnitsForPart, eligiblePart, multiMediumDecision } from '../core/contact-surfaces.js';
import { formatTemperatureDisplay } from '../core/temperature-display.js';
import {
  isDataVerificationTask,
  taskTypeOf,
  taskTypeTone,
  taskActionLabel,
  latestReturnSummaryText
} from '../core/task-state.js';
import {
  resolveAssetId, splitMechanisms, expandMemberParts, buildPhysicalMemberList, cmlForMemberIn, formatNumber, toFiniteNumber, isEffectiveMechanism
} from '../core/parts.js';

const DM_INFO = {
  'Cl-点蚀': { form: '局部减薄（点蚀）', method: '超声测厚 / 涡流', iowVar: '前端灰水 pH' },
  'CUI': { form: '保温层下腐蚀（壁厚损失）', method: '超声测厚 / 目视', iowVar: '' },
  '高温H2S/H2腐蚀': { form: '高温硫化物腐蚀（壁厚损失）', method: '相控阵 / 超声测厚', iowVar: '' }
};

function assetIdOfMember(tag) {
  return resolveAssetId(tag, DB.equipment || []);
}

function getMemberList(assetId) {
  const equipment = Array.isArray(DB.equipment) ? DB.equipment : [];
  const loops = DB.loopDataMap && Object.keys(DB.loopDataMap).length
    ? DB.loopDataMap
    : (DB.loopLedger && DB.loopLedger.id ? { [DB.loopLedger.id]: DB.loopLedger } : {});
  const all = buildPhysicalMemberList(equipment, loops);
  if (!assetId) return all;
  const wanted = resolveAssetId(assetId, equipment);
  return all.filter(m => m.assetId === wanted);
}

function getSurfaceMemberList(assetId) {
  const physical = getMemberList(assetId);
  return physical.flatMap(m => {
    if (!m || !m.isPart || !m.part || !m.asset) return [m];
    const views = surfaceUnitsForPart(m.asset, m.part);
    if (views.length <= 1) return [m];
    return views.map(view => ({
      ...m,
      tag: view.unitId,
      unitId: view.unitId,
      conditionReview: view.conditionReview,
      recognition: view.recognition,
      part: view.unit || m.part,
      physicalTag: m.tag,
      physicalPartId: view.physicalPartId,
      surfaceName: view.name,
      surfaceLabel: view.surfaceLabel,
      surfaceKey: view.surfaceKey,
      isSecondarySurface: view.isSecondarySurface
    }));
  });
}

function physicalOwnerOfMember(member) {
  if (!member || !member.isPart) return null;
  const ownerId = member.physicalTag || member.physicalPartId || member.partId || member.tag || '';
  const asset = member.asset && typeof member.asset === 'object' ? member.asset : null;
  if (asset && Array.isArray(asset.parts)) {
    const found = asset.parts.find(part => part && String(part.id || '') === String(ownerId));
    if (found) return found;
  }
  return member.part && !member.isSecondarySurface ? member.part : null;
}

function multiMediumRecognitionBlocked(member) {
  const owner = physicalOwnerOfMember(member);
  return Boolean(owner && eligiblePart(owner) && multiMediumDecision(owner) === null);
}

function mechanismContext() {
  return {
    catalog: Array.isArray(DB.mechanisms) ? DB.mechanisms : [],
    aliases: (DB.mechanismMeta && DB.mechanismMeta.aliases) || {}
  };
}

function unitOfComponentMember(m) {
  if (!m) return { conditionReview: null, recognition: null, unitId: '' };
  const source = m.isPart ? (m.part && typeof m.part === 'object' ? m.part : {}) : (m.asset && typeof m.asset === 'object' ? m.asset : {});
  return {
    unitId: String(m.unitId || (m.isPart ? (m.partId || m.tag || '') : (m.assetId || m.tag || ''))),
    conditionReview: (m.conditionReview !== undefined ? m.conditionReview : source.conditionReview) || null,
    recognition: (m.recognition !== undefined ? m.recognition : source.recognition) || null
  };
}

function tasksForMember(m) {
  if (!m) return [];
  const { catalog, aliases } = mechanismContext();
  const mechs = Array.isArray(m.mechs) ? m.mechs : splitMechanisms(m.mech);
  const activeTasks = allTasks().filter(t => t && t.status !== '已驳回');
  const tag = String(m.unitId || (m.isPart ? (m.partId || m.tag || '') : (m.assetId || m.tag || '')));
  const unit = unitOfComponentMember(m);
  const valid = validRecognitionOf(unit);
  const candidateNames = valid ? candidateItemsFromRecognition(valid.mechanisms).map(item => item.name) : [];
  const mechNames = Array.from(new Set([...mechs, ...candidateNames]));
  const matchesMech = t => mechNames.some(dm => sameMechanism(t.dm, dm, catalog, aliases)) || candidateNames.some(dm => sameMechanism(t.dm, dm, catalog, aliases));
  const exactUnit = activeTasks.filter(t =>
    (tag && Array.isArray(t.componentTags) && t.componentTags.includes(tag))
    || (tag && Array.isArray(t.conditionUnitIds) && t.conditionUnitIds.includes(tag))
  );
  const byId = new Map();
  exactUnit.forEach(t => byId.set(t.id, t));
  if (m.isSecondarySurface) return Array.from(byId.values());
  /* 旧任务（无 conditionUnitIds）：沿用资产/部件旧标签 + 同机理匹配，兼容旧数据 */
  const legacyTasks = activeTasks.filter(t => !Array.isArray(t.conditionUnitIds) || !t.conditionUnitIds.length);
  const legacyDirect = legacyTasks.filter(t =>
    (tag && Array.isArray(t.componentTags) && t.componentTags.includes(tag))
    || (m.assetId && Array.isArray(t.assetIds) && t.assetIds.includes(m.assetId))
  );
  const legacyCandidates = legacyDirect.length ? legacyDirect : legacyTasks;
  legacyCandidates.filter(matchesMech).forEach(t => { if (!byId.has(t.id)) byId.set(t.id, t); });
  return Array.from(byId.values());
}

function memberStatus(m) {
  return deriveCoverageStatus(tasksForMember(m));
}

function cmlForMember(m) {
  return cmlForMemberIn(DB.cmls, m);
}

function thicknessSvg(cml) {
  if (!cml) return '<div class="empty">暂无测厚点；来源化测厚数据请到设备详情→测厚点位及趋势查看</div>';
  const assetId = String(cml.assetId == null ? '' : cml.assetId).trim();
  const href = assetId ? `#/equipment/${encodeURIComponent(assetId)}?tab=thickness` : '';
  return `<div class="thickness-trend-guidance" data-thickness-guidance>
    <div class="small" style="line-height:1.65">测厚数据已按四个来源独立记录，不再用台账 lastValue 合成历史曲线或趋势点；CML 台账值仅作历史参考，不应当前实测。</div>
    ${href ? `<div style="margin-top:6px"><a class="lnk" href="${esc(href)}">来源化测厚见设备详情→测厚点位及趋势</a></div>` : ''}
  </div>`;
}

function renderComponentWorkbench({ assetId = null, showTree = false } = {}) {
  const scoped = getMemberList(assetId);
  const all = getMemberList(null);
  const physicalPool = scoped.length ? scoped : all;
  const surfaceScoped = getSurfaceMemberList(assetId);
  const surfaceAll = getSurfaceMemberList(null);
  const pool = surfaceScoped.length ? surfaceScoped : surfaceAll;
  if (!ui.compSurfaceByPart || typeof ui.compSurfaceByPart !== 'object' || Array.isArray(ui.compSurfaceByPart)) ui.compSurfaceByPart = {};

  let activeTag = ui.compSelected;
  const selectedMember = activeTag ? pool.find(m => m && m.tag === activeTag) : null;
  if (selectedMember) {
    const key = `${selectedMember.assetId || ''}|${selectedMember.physicalTag || selectedMember.tag}`;
    const stored = ui.compSurfaceByPart[key];
    if (stored && pool.some(m => m.tag === stored)) activeTag = stored;
  }
  if (!activeTag || !pool.some(m => m.tag === activeTag)) {
    const physicalMatch = pool.find(m => m && (m.physicalTag || m.tag) === activeTag);
    if (physicalMatch) {
      const key = `${physicalMatch.assetId || ''}|${physicalMatch.physicalTag || physicalMatch.tag}`;
      const stored = ui.compSurfaceByPart[key];
      activeTag = stored && pool.some(m => m.tag === stored) ? stored : physicalMatch.tag;
    } else {
      activeTag = pool[0] ? pool[0].tag : '';
    }
  }
  const activeMember = pool.find(m => m.tag === activeTag) || pool[0];
  const scopePool = activeMember && activeMember.assetId ? getMemberList(activeMember.assetId) : physicalPool;
  const subView = ui.compSubView || 'matrix';
  const iows = DB.loopLedger.iows || [];

  // 关联到当前部件的任务：排除已驳回，并按部件适用机理做同义匹配。
  const viewTasks = activeMember ? tasksForMember(activeMember) : [];

  const cml = activeMember ? cmlForMember(activeMember) : null;
  const minRequired = cml ? toFiniteNumber(cml.renewal) : null;
  const nominalTk = activeMember
    ? toFiniteNumber(activeMember.nominalTk != null ? activeMember.nominalTk : (activeMember.asset && activeMember.asset.nominalTk))
    : null;

  // 左侧受压部件树（仅在顶栏「部件」页展示）
  let treeHTML = '';
  if (showTree) {
    const eqMembers = all.filter(m => !m.asset || !m.asset.isPipe);
    const pipeMembers = all.filter(m => m.asset && m.asset.isPipe);
    const nodeRow = m => {
      const st = memberStatus(m);
      const cls = st === '超期' ? 'color:#c0392b' : st === '待确认' ? 'color:#b86b00' : st === '在期' ? 'color:#1f7a37' : 'color:#7a8794';
      return `<div class="atree-node child ${m.tag === activeTag ? 'on' : ''}" data-action="comp-select" data-tag="${esc(m.tag)}">
        <span>•</span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(m.tag)}</span>
        <span class="cnt" style="${m.tag === activeTag ? '' : cls}">${esc(st)}</span>
      </div>`;
    };
    treeHTML = `<aside class="asset-tree">
      <div class="asset-tree-head"><span>全库受压部件树</span><span class="small">${all.length} 项</span></div>
      <div class="asset-tree-body">
        <div class="atree-node"><span>▾</span><span>静设备部件</span><span class="cnt">${eqMembers.length}</span></div>
        ${eqMembers.map(nodeRow).join('')}
        <div class="atree-node" style="margin-top:4px"><span>▾</span><span>工艺管道管段 (GC1)</span><span class="cnt">${pipeMembers.length}</span></div>
        ${pipeMembers.map(nodeRow).join('')}
      </div>
    </aside>`;
  }

  const formatPipeDisplay = m => {
    const tag = String((m && m.tag) || '');
    const name = String((m && m.name) || '');
    if (!name) return tag;
    return name.includes(tag) ? name : `${tag} · ${name}`;
  };
  const scopePills = scopePool.map(m => `
    <span class="sp ${m.tag === activeTag ? 'on' : ''}" data-action="comp-select" data-tag="${esc(m.tag)}">
      ${esc(m.isPart ? m.tag : formatPipeDisplay(m))}
    </span>`).join('');

  const activeUnit = unitOfComponentMember(activeMember);
  const unitConfirmed = isConditionConfirmed(activeUnit);
  const activeConditionValues = activeUnit.conditionReview && activeUnit.conditionReview.values
    ? activeUnit.conditionReview.values : {};
  const effectiveMaterial = effectiveConditionMaterial(activeConditionValues);
  const showLinedMaterial = unitConfirmed && activeConditionValues.liningPresent === true && effectiveMaterial.role === 'lining';
  const materialHtml = showLinedMaterial
    ? `基材：<b data-field="material">${esc(activeConditionValues.material || activeMember.material || '—')}</b> · 衬里：<b data-field="liningMaterial">${esc(effectiveMaterial.material || '—')}</b>（识别用 <b>${esc(effectiveMaterial.material || '—')}</b>）`
    : `材质：<b data-field="material">${esc(activeMember.material || '—')}</b>`;
  const physicalKey = activeMember ? (activeMember.physicalTag || activeMember.tag) : '';
  const surfaceOptions = activeMember && activeMember.isPart
    ? pool.filter(m => m && m.isPart && (m.physicalTag || m.tag) === physicalKey && m.assetId === activeMember.assetId)
    : [];
  const surfaceSwitchHtml = surfaceOptions.length > 1
    ? `<div class="surface-switch" data-surface-switch data-part="${esc(physicalKey)}">接触面：
        ${surfaceOptions.map(m => `<button type="button" class="btn sm${m.tag === activeMember.tag ? ' primary' : ''}" data-action="comp-surface-select" data-asset="${esc(activeMember.assetId)}" data-physical-part="${esc(physicalKey)}" data-tag="${esc(m.tag)}" aria-pressed="${m.tag === activeMember.tag}">${esc(m.surfaceName || m.surfaceLabel || m.tag)}</button>`).join('')}
      </div>`
    : '';
  const activeTempRaw = activeMember
    ? (activeMember.temp != null
      ? activeMember.temp
      : ((Array.isArray(activeMember.scopeRefs) && activeMember.scopeRefs[0] && activeMember.scopeRefs[0].member
        ? activeMember.scopeRefs[0].member.temp : undefined)
        ?? (activeMember.asset && activeMember.asset.workT)))
    : '';
  const activeTempDisplay = formatTemperatureDisplay(activeTempRaw);
  const activeLabelHtml = activeMember
    ? (!activeMember.isPart && activeMember.name
      ? (activeMember.name.includes(activeMember.tag)
        ? `<b>${esc(activeMember.name)}</b>`
        : `<b>${esc(activeMember.surfaceName || activeMember.tag)}</b>（${esc(activeMember.name)}）`)
      : `<b>${esc(activeMember.surfaceName || activeMember.tag)}</b>`)
    : '';
  const thicknessAssetId = activeMember && activeMember.assetId ? String(activeMember.assetId) : '';
  const thicknessHref = thicknessAssetId
    ? `#/equipment/${encodeURIComponent(thicknessAssetId)}?tab=thickness`
    : '#/equipment';
  const specStrip = activeMember ? `<div class="spec-strip" data-part="${esc(activeMember.tag)}">
    <span>${activeLabelHtml}</span>
    <span data-material-display>${materialHtml}</span>
    <span>名义厚度：<b data-field="nominalTk">${formatNumber(nominalTk)} mm</b></span>
    ${cml ? `<span data-cml-name="${esc(cml.name)}">最小所需 <b>${formatNumber(minRequired)} mm</b> · 测厚：按来源独立记录（截至当前，<a class="lnk" href="${esc(thicknessHref)}">查看设备详情→测厚点位及趋势</a>）</span>` : '<span>测点：<b>—</b></span>'}
    <span>操作温度：<b>${esc(activeTempDisplay ? activeTempDisplay + ' ℃' : '—')}</b></span>
    <span>绝热层：<b>${esc(activeMember.asset && activeMember.asset.insulation ? activeMember.asset.insulation : '—')}</b></span>
  </div>` : '';

  const activeValidRecognition = validRecognitionOf(activeUnit);
  const recList = activeValidRecognition
    ? (Array.isArray(activeValidRecognition.mechanisms) ? activeValidRecognition.mechanisms : [])
    : null;
  const effectiveRecCount = recList ? recList.filter(isEffectiveMechanism).length : 0;

  function renderMechStateBadge(item) {
    const st = item.status || '潜在';
    const src = item.source || '推荐';
    const label = `${st}（${src}）`;
    const cls = st === '确定' ? 'green'
      : st === '疑似' ? 'amber'
      : st === '潜在' ? (src === '人工' ? 'blue' : 'grey')
      : 'grey';
    const dashed = src === '推荐' ? ' style="border-style:dashed"' : '';
    const effTag = isEffectiveMechanism(item) ? ' <span class="chip blue">生效</span>' : '';
    const noteText = item.reason
      ? `理由：${item.reason}`
      : (Array.isArray(item.matchedTriggers) && item.matchedTriggers.length
        ? `命中：${item.matchedTriggers.slice(0, 2).join('、')}`
        : (Array.isArray(item.missingChecks) && item.missingChecks.length ? `缺项：${item.missingChecks.slice(0, 2).join('、')}` : ''));
    return `<div><span class="chip ${cls}"${dashed}>${esc(label)}</span>${effTag}</div>${noteText ? `<div class="cell-sub" style="white-space:normal;max-width:220px">${esc(noteText)}</div>` : ''}`;
  }

  function renderTemperatureAssessment(item) {
    const ta = item && item.temperatureAssessment && typeof item.temperatureAssessment === 'object'
      ? item.temperatureAssessment : null;
    if (!ta) return '';
    const coverage = String(ta.hitCoverage || '');
    if (!coverage) return '';
    const coverageLabel = coverage === 'full' ? '全段命中' : coverage === 'partial' ? '仅部分温区命中' : '未命中';
    const tone = coverage === 'full' ? 'green' : coverage === 'partial' ? 'amber' : 'grey';
    const numText = value => {
      const num = Number(value);
      return Number.isFinite(num) ? String(num) : String(value == null ? '' : value);
    };
    const range = ta.range && typeof ta.range === 'object' && ta.range.minC != null && ta.range.maxC != null
      ? `<span class="temp-assessment-range">范围 ${esc(numText(ta.range.minC))}–${esc(numText(ta.range.maxC))} ℃</span>` : '';
    const bands = Array.isArray(ta.bands) ? ta.bands : [];
    const bandsHtml = bands.map(band => {
      if (!band || typeof band !== 'object') return '';
      const bits = [];
      if (Array.isArray(band.matchedTriggers) && band.matchedTriggers.length) bits.push(`依据：${band.matchedTriggers.join('；')}`);
      if (Array.isArray(band.contradictions) && band.contradictions.length) bits.push(`反对：${band.contradictions.join('；')}`);
      if (Array.isArray(band.missingChecks) && band.missingChecks.length) bits.push(`缺失：${band.missingChecks.join('；')}`);
      const hit = band.isHit === true;
      return `<div class="temp-band" data-temp-band data-band-hit="${hit ? '1' : '0'}" data-band-status="${esc(band.status || '')}">
        <span class="chip ${hit ? 'green' : 'grey'}">${hit ? '成立' : '不成立'}</span>
        <b>${esc(numText(band.lowerC))}–${esc(numText(band.upperC))}℃</b>
        <span class="small">${esc(band.status || '—')}</span>
        ${bits.length ? `<div class="cell-sub temp-band-evidence">${esc(bits.join(' · '))}</div>` : ''}
      </div>`;
    }).join('');
    return `<div class="temp-assessment" data-temp-assessment data-hit-coverage="${esc(coverage)}">
      <div><span class="chip ${tone}">${coverageLabel}</span>${range}</div>
      ${bandsHtml ? `<div class="temp-assessment-bands">${bandsHtml}</div>` : ''}
    </div>`;
  }

  const catalog = DB.mechanisms || [];
  const aliases = (DB.mechanismMeta && DB.mechanismMeta.aliases) || {};
  const activeAssetId = activeMember ? (activeMember.assetId || activeMember.tag) : '';
  const activeCompId = activeMember ? String(activeMember.unitId || activeMember.tag || '') : '';
  const activeScopeRefs = activeMember && Array.isArray(activeMember.scopeRefs) ? activeMember.scopeRefs : [];
  const sideText = side => side === 'tube' ? '管程' : side === 'shell' ? '壳程' : side ? '不适用' : '—';
  const scopeRefsHTML = activeMember
    ? `<div class="scope-refs" data-scope-refs="${esc(activeCompId)}"><span class="small">已挂载范围：</span>${activeScopeRefs.length
        ? activeScopeRefs.map(ref => `<span class="chip blue" data-scope-ref="${esc(ref.loopId)}:${esc(ref.scopeSide || 'none')}" data-loop="${esc(ref.loopId)}" data-side="${esc(ref.scopeSide || '')}">${esc(ref.loopId)} · ${esc(sideText(ref.scopeSide))}</span>`).join(' ')
        : `<span class="chip amber" data-scope-unmounted>未挂载${activeMember.scopeCoverageStatus === 'unresolved' ? ' · 侧别未确认' : ''}</span>`}</div>`
    : '';

  const recognizedMaterial = activeValidRecognition ? effectiveConditionMaterial(activeConditionValues) : null;
  const recognizedMeta = activeValidRecognition
    ? {
        material: String(activeValidRecognition.wettedMaterial || '').trim() || recognizedMaterial.material,
        role: String(activeValidRecognition.wettedMaterialRole || '').trim() || recognizedMaterial.role
      }
    : null;
  const recSummary = !unitConfirmed
    ? '工况待确定：不可运行识别（需先完成工况核认）'
    : (recList ? `有效识别 ${recList.length} 项 · 生效机理 ${effectiveRecCount} 项（仅人工核认为确定/疑似生效）${recognizedMeta && recognizedMeta.material ? ` · 识别材质：${esc(recognizedMeta.material)}（${recognizedMeta.role === 'lining' ? '衬里' : '基材'}）` : ''}` : '工况已确认 · 尚未运行机理识别');
  const multiRecognitionBlocked = Boolean(unitConfirmed && activeMember && multiMediumRecognitionBlocked(activeMember));
  const recButton = multiRecognitionBlocked
    ? '<button class="btn primary sm" disabled aria-disabled="true" title="请先在设备详情完成多介质接触核认">请先核认多介质接触</button>'
    : unitConfirmed
    ? `<button class="btn primary sm" data-action="comp-recognize" data-asset="${esc(activeAssetId)}" data-component="${esc(activeCompId)}">⚡ 运行损伤机理识别</button>`
    : `<button class="btn primary sm" disabled aria-disabled="true" title="请先在设备详情→风险评估核认工况">请先在设备详情→风险评估核认工况</button>`;
  let matrixTable = '';
  if (unitConfirmed) {
    if (!recList) {
      matrixTable = `<table class="grid">
        <thead><tr><th>损伤机理</th><th>损伤形态</th><th>关联回路 IOW</th><th>挂载检验任务</th><th>当前覆盖状态</th><th>检测手段</th><th>状态</th><th style="width:92px">操作</th></tr></thead>
        <tbody><tr><td colspan="8" class="empty">工况已确认，尚未运行机理识别；点击右上角「⚡ 运行损伤机理识别」生成候选（识别结果按工况指纹绑定）</td></tr></tbody>
      </table>`;
    } else {
      matrixTable = `<table class="grid">
        <thead><tr><th>损伤机理</th><th>损伤形态</th><th>关联回路 IOW</th><th>挂载检验任务</th><th>当前覆盖状态</th><th>检测手段</th><th>状态</th><th style="width:92px">操作</th></tr></thead>
        <tbody>${recList.length ? recList.map(item => {
          const dm = item.name;
          const dmTasks = viewTasks.filter(t => t.status !== '已驳回' && sameMechanism(t.dm, dm, catalog, aliases));
          const effective = isEffectiveMechanism(item);
          const covHtml = effective
            ? statusChip(deriveCoverageStatus(dmTasks))
            : (item.status === '排除'
              ? '<span class="chip grey">已排除</span>'
              : '<span class="chip grey">未生效（待人工核认）</span>');
          const linkedIow = iows.find(i => (i.linkedDms || []).some(ldm => sameMechanism(ldm, dm, catalog, aliases)));
          const rowStyle = item.status === '排除' ? ' style="opacity:0.55;background:#fafafa"' : '';
          return `<tr${rowStyle}>
            <td><span class="chip blue" style="margin-right:4px">${esc(item.code || '')}</span><b>${esc(dm)}</b>${item.origin === 'manual' ? ' <span class="chip grey">人工添加</span>' : ''}${renderTemperatureAssessment(item)}</td>
            <td class="small">${esc(item.morphology || '腐蚀减薄（壁厚损失）')}</td>
            <td>${linkedIow ? `${esc(linkedIow.variable)} ${statusChip(linkedIow.status)}` : '—'}</td>
            <td>${dmTasks.length} 条任务</td>
            <td>${covHtml}</td>
            <td class="small">${esc(item.recommendedNdt || '超声测厚')}</td>
            <td>${renderMechStateBadge(item)}</td>
            <td><button class="btn sm" data-action="modal" data-modal="adjudicateMech" data-asset="${esc(activeAssetId)}" data-component="${esc(activeCompId)}" data-code="${esc(item.code || '')}" data-name="${esc(dm)}" data-status="${esc(item.status)}" data-source="${esc(item.source)}" data-reason="${esc(item.reason || '')}">人工核认</button></td>
          </tr>`;
        }).join('') : '<tr><td colspan="8" class="empty">本次识别未得到腐蚀减薄候选；可在工况核认后重新运行识别</td></tr>'}</tbody>
      </table>`;
    }
  } else {
    matrixTable = `<table class="grid">
      <thead><tr><th>损伤机理</th><th>损伤形态</th><th>关联回路 IOW</th><th>挂载检验任务</th><th>当前覆盖状态</th><th>检测手段</th><th>状态</th><th style="width:92px">操作</th></tr></thead>
      <tbody><tr><td colspan="8" class="empty">尚未核认工况：请先在设备详情→风险评估核认工况；未确认单元不会运行识别，也不显示旧台账或旧识别结果</td></tr></tbody>
    </table>`;
  }
  const matrixBody = activeMember ? `
    <div style="background:#fafcfe;padding:8px 12px;border-bottom:1px solid var(--line-2);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
      <div>
        <b style="font-size:14px;color:#1e3a56">本部件适用的腐蚀减薄机理（GB/T 30579-2022 第 5 章识别与人工核认）</b>
        <span class="small" style="margin-left:8px">${recSummary}</span>
      </div>
      ${recButton}
    </div>
    ${matrixTable ? `<div class="grid-scroll">${matrixTable}</div>` : ''}` : '';

  const tasksCard = `<div class="spec-card">
    <div class="sh"><span>挂载在本部件机理下的检验任务</span><span class="small" style="font-weight:400">${viewTasks.length ? `${viewTasks.length} 条 · 1 条任务归属 1 个机理` : '暂无关联任务'}</span></div>
    <div class="grid-scroll"><table class="grid">
      <thead><tr><th>任务编号</th><th>所属机理</th><th>到期 / 完成日</th><th>状态</th><th>操作</th></tr></thead>
      <tbody>${viewTasks.length ? viewTasks.map(t => {
        const dt = t.status === '已闭环' ? (t.doneDate || t.dueDate) : t.dueDate;
        const loopId = t.loopId || 'C005';
        const isDV = isDataVerificationTask(t);
        const latest = latestReturnSummaryText(t);
        const op = t.status === '待确认'
          ? `<div class="row-actions"><button class="btn sm primary" data-action="comp-confirm-task" data-loop="${esc(loopId)}" data-id="${esc(t.id)}">确认任务</button><button class="btn sm danger" data-action="comp-dismiss-task" data-loop="${esc(loopId)}" data-id="${esc(t.id)}">驳回</button><button class="btn sm" data-action="comp-due-date" data-loop="${esc(loopId)}" data-id="${esc(t.id)}">${isDV ? '修改日期' : '调整计划'}</button></div>`
          : (t.status === '在期' || t.status === '超期')
            ? `<button class="btn sm" data-action="comp-close-task" data-loop="${esc(loopId)}" data-id="${esc(t.id)}">${esc(taskActionLabel(t))}</button>`
            : isDV
              ? `<span class="small">${esc(latest || '已归档')}</span>`
              : (t.ech ? `<span class="lnk" data-action="go" data-hash="#/ech/${esc(t.ech)}">${esc(t.ech)}</span>` : '已归档');
        return `<tr>
          <td><b>${esc(t.id)}</b><div class="cell-sub"><span class="chip ${taskTypeTone(t)}">${esc(taskTypeOf(t))}</span></div>${latest && !isDV ? `<div class="cell-sub">最近回传 ${esc(latest)}</div>` : ''}</td>
          <td>${esc(t.dm)}</td>
          <td>${esc(dt)}</td>
          <td>${statusChip(t.status === '在期' || t.status === '超期' ? `待执行（${t.status}）` : t.status)}</td>
          <td>${op}</td>
        </tr>`;
      }).join('') : '<tr><td colspan="5" class="empty">暂无关联检验任务</td></tr>'}</tbody>
    </table></div>
  </div>`;

  const activeCmlName = cml ? cml.name : '';
  const traceCard = `<div class="spec-card" data-trace-cml="${esc(activeCmlName)}">
    <div class="sh"><span>壁厚监测与测点溯源（${cml ? esc(cml.name) : '暂无专属 CML'}）</span><span class="small" style="font-weight:400">${cml ? `名义 ${formatNumber(cml.charTk)} / 最小 ${formatNumber(cml.renewal)} mm` : ''}</span></div>
    <div style="padding:10px 12px">${thicknessSvg(cml)}${cml ? `<div class="small" style="margin-top:6px"><a class="lnk" href="${esc(thicknessHref)}">来源化测厚见设备详情→测厚点位及趋势</a></div>` : ''}</div>
  </div>`;

  const traceRows = (Array.isArray(DB.cmls) ? DB.cmls.slice() : []).sort((a, b) =>
    Number(b.name === activeCmlName) - Number(a.name === activeCmlName)
  );
  const traceBody = traceRows.length ? traceRows.map(c => {
    const current = c.name === activeCmlName;
    return `<tr class="${current ? 'trace-current' : ''}" data-cml-name="${esc(c.name)}"${current ? ' style="background:#eef6ff"' : ''}>
      <td><b>${esc(c.name)}</b>${current ? ' <span class="chip blue">当前部件</span>' : ''}</td><td>${esc(c.desc || '—')}</td><td>${esc(c.position || '—')}</td>
      <td>${formatNumber(c.charTk)}</td><td>${formatNumber(c.renewal)}</td>
    </tr>`;
  }).join('') : '<tr><td colspan="5" class="empty">暂无测厚点</td></tr>';

  const fullTraceView = `<div style="padding:12px">
    ${traceCard}
    <div class="spec-card" style="margin-top:12px">
      <div class="sh"><span>测厚点（CML）台账参考</span><span class="small" style="font-weight:400">共 ${Array.isArray(DB.cmls) ? DB.cmls.length : 0} 个测点${activeCmlName ? ` · 当前定位 ${esc(activeCmlName)}` : ''}</span></div>
      <table class="grid">
        <thead><tr><th>测点编号</th><th>测点描述</th><th>位置</th><th>名义壁厚 (mm)</th><th>最小所需 (mm)</th></tr></thead>
        <tbody>${traceBody}</tbody>
      </table>
      <div class="small" style="padding:8px 12px;color:#5c6a77">台账字段仅历史参考，不参与四来源实测/速率；来源化测厚见设备详情→测厚点位及趋势。</div>
    </div>
  </div>`;

  const rightPane = `<div style="min-width:0">
    <div class="spec-card">
      ${surfaceSwitchHtml}
      <div class="scope-bar">
        <div class="scope-pills">
          <span class="small">受压部件范围：</span>
          ${scopePills}
        </div>
        ${scopeRefsHTML}
        <div class="segctrl">
          <a class="${subView === 'matrix' ? 'on' : ''}" data-action="comp-subview" data-view="matrix">腐蚀机理与检验覆盖 (${activeMember && recList ? recList.length : 0})</a>
          <a class="${subView === 'trace' ? 'on' : ''}" data-action="comp-subview" data-view="trace">壁厚监测与测点溯源</a>
        </div>
      </div>
      ${specStrip}
      ${subView === 'matrix' ? matrixBody : fullTraceView}
    </div>
    ${subView === 'matrix' ? `<div class="bottom-split">${tasksCard}${traceCard}</div>` : ''}
  </div>`;

  if (!showTree) return rightPane;

  return `<div class="asset-split">${treeHTML}${rightPane}</div>`;
}

function componentsViewState() {
  if (!ui.componentsView || typeof ui.componentsView !== 'object') {
    ui.componentsView = {
      scope: 'ALL',
      activeTab: 'triage',
      stageFilter: 'all',
      triageKind: 'ALL',
      triageQuery: '',
      regKind: 'ALL',
      regPartType: 'ALL',
      regCondFilter: 'ALL',
      regMechFilter: 'ALL',
      regQuery: '',
      drawerUnitId: null,
      drawerStep: 'cond',
      pendingMultiDisable: null,
      syncedCompSelected: null,
      lastListIds: []
    };
  }
  return ui.componentsView;
}

function formatCompTemp(val) {
  const s = formatTemperatureDisplay(val);
  return s ? `${s} ℃` : '—';
}

function formatInsulationLabel(v) {
  if (v && v.insulated === true) return '有保温';
  if (v && v.insulated === false) return '无保温';
  return '保温待核';
}

function renderCompUnitNameCell(u) {
  const surfChip = u.surfLabel
    ? `<span class="chip ${u.isSecondarySurface ? 'purple' : 'blue'} sm">${esc(u.surfLabel)}</span>`
    : '';
  const sub = u.isPipe ? '工艺管道 · GC1' : `静设备部件 · ${esc(u.partName)}`;
  let multiHint = '';
  if (u.eligibleMulti && !u.isSecondarySurface && u.multiDecision === null) {
    multiHint = u.multiClue && u.multiClue.possible
      ? ' · <span class="comp-multi-clue-txt">双介质线索 · 待确认单/双面</span>'
      : ' · <span class="comp-multi-wait-txt">待核认多介质</span>';
  }
  return `<div class="comp-cell-main"><span class="comp-mono">${esc(u.unitId)}</span>${surfChip}</div>
    <div class="comp-cell-sub">${sub}${multiHint}</div>`;
}

function renderCompAssetLoopCell(u) {
  return `<div class="comp-cell-main" style="font-weight:500">${esc(u.assetId)} <span style="font-weight:400;color:#7a8794">· ${esc(u.assetName)}</span></div>
    <div class="comp-cell-sub">${u.loopId ? `<span class="lnk comp-mono" data-action="go" data-hash="#/loop/${esc(u.loopId)}">${esc(u.loopId)}</span>` : '—'}</div>`;
}

function renderCompMaterialCell(u) {
  const v = u.vals || {};
  const base = v.material || '—';
  let liningHtml = '';
  if (u.isPart && v.liningPresent === true && v.liningMaterial) {
    liningHtml = `<div class="comp-cell-sub"><span class="chip blue sm">衬里 ${esc(v.liningMaterial)}${v.liningThicknessMm ? ` ${esc(v.liningThicknessMm)}mm` : ''}</span></div>`;
  } else if (u.isPart && v.liningPresent == null && v.liningMaterial) {
    liningHtml = `<div class="comp-cell-sub"><span class="chip grey sm dashed">候选衬里 ${esc(v.liningMaterial)}（待核）</span></div>`;
  }
  return `<div style="font-weight:500;font-size:12.5px;color:#23313f">${esc(base)}</div>${liningHtml}`;
}

function renderCompKpis(st, m) {
  const kpis = [
    {
      key: 'all',
      tone: 'tone-blue',
      active: st.activeTab === 'register' && st.regMechFilter === 'ALL',
      dot: 'blue',
      label: '全部部件 / 接触面',
      value: m.total,
      unit: '项',
      sub: `静设备 ${m.vesselCount}（含 ${m.secCount} 第二面）· 管道 ${m.pipeCount}`,
      drill: '查看台账 →'
    },
    {
      key: 'cond',
      tone: m.condPending > 0 ? 'tone-amber' : 'comp-kpi-green',
      active: st.activeTab === 'triage' && st.stageFilter === 'cond',
      dot: m.condPending > 0 ? 'amber' : 'green',
      label: '工况待核认',
      value: m.condPending,
      unit: '单元',
      sub: m.condPending > 0 ? `静设备 ${m.condPendingVessel} · 管道 ${m.condPendingPipe}` : '全部单元工况已确认',
      drill: m.condPending > 0 ? '去核认 →' : '查看 →'
    },
    {
      key: 'mech',
      tone: m.mechPendingCount > 0 ? 'tone-amber' : 'comp-kpi-green',
      active: st.activeTab === 'triage' && st.stageFilter === 'mech',
      dot: m.mechPendingCount > 0 ? 'amber' : 'green',
      label: '机理待人工裁定',
      value: m.mechPendingCount,
      unit: '项',
      sub: m.mechPendingUnits > 0 ? `涉及 ${m.mechPendingUnits} 个已确认单元` : '推荐候选已全部裁定',
      drill: m.mechPendingUnits > 0 ? '去裁定 →' : '查看 →'
    },
    {
      key: 'eff',
      tone: m.effUncovered > 0 ? 'tone-red' : 'comp-kpi-green',
      active: st.activeTab === 'register' && st.regMechFilter === 'effective',
      dot: m.effUncovered > 0 ? 'red' : 'green',
      label: '已生效机理 / 覆盖',
      value: m.effCount,
      unit: '生效',
      sub: m.effUncovered > 0
        ? `${m.effUncovered} 项未覆盖`
        : `0 未覆盖${m.effTasksPending ? ` · 待确认任务 ${m.effTasksPending}` : ' · 均已挂接任务'}`,
      drill: '查看明细 →'
    }
  ];
  return `<section class="cmf-kpi-strip" aria-label="部件关键指标">
    ${kpis.map(k => `<div class="cmf-kpi ${k.tone}${k.active ? ' is-active' : ''}" data-action="comp-kpi" data-kpi="${k.key}">
      <div class="cmf-kpi-lab"><span class="dot ${k.dot}"></span>${esc(k.label)}</div>
      <div class="cmf-kpi-val-row"><span class="cmf-kpi-val">${k.value}</span><span class="cmf-kpi-unit">${esc(k.unit)}</span></div>
      <div class="cmf-kpi-foot"><span class="cmf-kpi-sub">${esc(k.sub)}</span><span class="cmf-kpi-drill">${esc(k.drill)}</span></div>
    </div>`).join('')}
  </section>`;
}

function renderCompTriageSection(st, m, rows) {
  const stagePills = [
    { k: 'all', l: '全部待办', c: m.triageTotal },
    { k: 'cond', l: '工况待核认', c: m.condPending },
    { k: 'rec', l: '已核认待识别', c: m.recPendingUnits },
    { k: 'mech', l: '机理待裁定', c: m.mechPendingUnits }
  ];
  if (m.conflictCount > 0) stagePills.push({ k: 'conflict', l: '来源待复核', c: m.conflictCount });

  const kinds = [
    { k: 'ALL', l: '全部' },
    { k: 'vessel', l: '静设备部件' },
    { k: 'pipe', l: '工艺管道' }
  ];

  const toolbar = `<div class="comp-toolbar">
    <span class="comp-toolbar-label">阶段</span>
    ${stagePills.map(p => `<button type="button" class="comp-pill-btn${st.stageFilter === p.k ? ' active' : ''}" data-action="comp-triage-stage" data-value="${p.k}">${esc(p.l)}<span class="comp-pill-cnt">${p.c}</span></button>`).join('')}
    <span class="comp-sep"></span>
    <span class="comp-toolbar-label">类别</span>
    ${kinds.map(k => `<button type="button" class="comp-pill-btn${st.triageKind === k.k ? ' active' : ''}" data-action="comp-triage-kind" data-value="${k.k}">${esc(k.l)}</button>`).join('')}
    <div class="comp-spacer"></div>
    <span class="comp-result-hint">显示 ${rows.length} 项</span>
    <input id="comp-triage-search" class="comp-search" type="search" placeholder="搜索位号、部件、材质、介质或条款..." value="${esc(st.triageQuery || '')}">
  </div>`;

  if (!rows.length) {
    return `${toolbar}<div class="cmf-empty"><b>当前筛选条件下无待核认或待裁定项</b><div style="margin-top:6px">所有命中项均已完成工况核认、机理识别与人工裁定。</div></div>`;
  }

  const body = rows.map(u => {
    const v = u.vals || {};
    const stageChip = u.stage === 'cond'
      ? '<span class="chip amber">① 工况待核认</span>'
      : u.stage === 'rec'
        ? '<span class="chip blue">② 待运行识别</span>'
        : u.stage === 'mech'
          ? '<span class="chip purple">③ 机理待裁定</span>'
          : '<span class="chip red">来源待复核</span>';
    const rowCls = `comp-row ${u.stage === 'cond' ? 'stage-cond' : u.stage === 'rec' ? 'stage-rec' : u.stage === 'mech' ? 'stage-mech' : 'stage-done'}${st.drawerUnitId === u.unitId ? ' is-active' : ''}`;
    const matLining = u.isPart && v.liningPresent === true && v.liningMaterial
      ? ` <span class="chip blue sm">衬里 ${esc(v.liningMaterial)}</span>`
      : '';
    const condSummary = `<div style="font-size:12.5px;color:#263544">${esc(v.material || '—')}${matLining}</div>
      <div class="comp-cell-sub comp-mono">${esc(formatCompTemp(v.operatingTemperatureC))} · ${v.operatingPressureMpa != null && v.operatingPressureMpa !== '' ? `${esc(v.operatingPressureMpa)} MPa` : '压待补'} · ${esc(formatInsulationLabel(v))}</div>`;

    const conflictChip = u.sourceConflict && u.sourceConflict.hasConflict
      ? '<span class="comp-code-pill conflict">来源待复核</span>'
      : '';
    let todoHtml = '';
    if (u.stage === 'cond') {
      const multiChip = (u.eligibleMulti && !u.isSecondarySurface && u.multiDecision === null)
        ? (u.multiClue && u.multiClue.possible
          ? '<span class="comp-code-pill clue">双介质线索（管/壳程）· 待核</span>'
          : '<span class="comp-code-pill missing">多介质待核</span>')
        : '';
      const missHtml = u.missingFields.map(f => `<span class="comp-code-pill missing">缺 ${esc(f)}</span>`).join('');
      todoHtml = `<div class="comp-wrap-chips">${conflictChip}${multiChip}${missHtml || (!multiChip && !conflictChip ? '<span class="comp-code-pill missing">待工程师确认</span>' : '')}</div>`;
    } else if (u.stage === 'rec') {
      todoHtml = `<div class="comp-wrap-chips">${conflictChip}<span class="chip grey sm">工况已确认，尚未生成有效候选</span></div>`;
    } else if (u.stage === 'mech') {
      todoHtml = `<div class="comp-wrap-chips">${conflictChip}${u.pendingMechs.map(p => `<span class="comp-code-pill ${p.status === '疑似' ? 'suspected' : 'potential'}">${esc(p.code)} ${esc(p.status)}</span>`).join('')}</div>`;
    } else {
      todoHtml = `<div class="comp-wrap-chips">${conflictChip}</div>`;
    }

    const actionStep = u.stage === 'cond' || (u.sourceConflict && u.sourceConflict.hasConflict && u.stage === 'done') ? 'cond' : 'mech';
    const actionBtn = u.stage === 'cond'
      ? `<button type="button" class="btn sm ghost-amber" data-action="comp-drawer-open" data-unit="${esc(u.unitId)}" data-step="cond">去核认工况</button>`
      : u.stage === 'rec'
        ? `<button type="button" class="btn sm primary" data-action="comp-drawer-open" data-unit="${esc(u.unitId)}" data-step="mech">运行识别</button>`
        : u.stage === 'mech'
          ? `<button type="button" class="btn sm ghost-blue" data-action="comp-drawer-open" data-unit="${esc(u.unitId)}" data-step="mech">人工裁定 (${u.pendingMechs.length})</button>`
          : `<button type="button" class="btn sm" data-action="comp-drawer-open" data-unit="${esc(u.unitId)}" data-step="${actionStep}">复核处理</button>`;

    return `<tr class="${rowCls}" data-action="comp-drawer-open" data-unit="${esc(u.unitId)}" data-step="${actionStep}">
      <td>${stageChip}</td>
      <td>${renderCompUnitNameCell(u)}</td>
      <td>${renderCompAssetLoopCell(u)}</td>
      <td>${condSummary}</td>
      <td>${todoHtml}</td>
      <td>${actionBtn}</td>
    </tr>`;
  }).join('');

  return `${toolbar}<div class="cmf-table-wrap"><table class="grid comp-table">
    <thead><tr>
      <th style="width:128px">当前阶段</th>
      <th style="width:235px">部件 / 接触面</th>
      <th style="width:225px">所属设备 · 回路</th>
      <th style="width:255px">材质与工况摘要</th>
      <th>待处理项</th>
      <th style="width:126px">操作</th>
    </tr></thead>
    <tbody>${body}</tbody>
  </table></div>`;
}

function renderCompRegisterSection(st, allUnits, m, rows) {
  const kinds = [
    { k: 'ALL', l: '全部' },
    { k: 'vessel', l: '静设备部件' },
    { k: 'pipe', l: '工艺管道' }
  ];
  const partTypes = ['ALL', ...Array.from(new Set(allUnits.map(u => u.partName)))];
  const hasFilter = st.regKind !== 'ALL' || st.regPartType !== 'ALL' || st.regCondFilter !== 'ALL' || st.regMechFilter !== 'ALL' || String(st.regQuery || '').trim() !== '';

  const toolbar = `<div class="comp-toolbar">
    ${kinds.map(k => `<button type="button" class="comp-pill-btn${st.regKind === k.k ? ' active' : ''}" data-action="comp-reg-kind" data-value="${k.k}">${esc(k.l)}</button>`).join('')}
    <span class="comp-sep"></span>
    <select id="comp-reg-part-type" class="comp-select" aria-label="部件类型">
      ${partTypes.map(pt => `<option value="${esc(pt)}"${st.regPartType === pt ? ' selected' : ''}>${pt === 'ALL' ? '全部部件类型' : esc(pt)}</option>`).join('')}
    </select>
    <select id="comp-reg-cond-filter" class="comp-select" aria-label="工况核认状态">
      <option value="ALL"${st.regCondFilter === 'ALL' ? ' selected' : ''}>全部工况状态</option>
      <option value="confirmed"${st.regCondFilter === 'confirmed' ? ' selected' : ''}>已确认</option>
      <option value="pending"${st.regCondFilter === 'pending' ? ' selected' : ''}>待核认</option>
    </select>
    <select id="comp-reg-mech-filter" class="comp-select" aria-label="机理状态">
      <option value="ALL"${st.regMechFilter === 'ALL' ? ' selected' : ''}>全部机理状态</option>
      <option value="effective"${st.regMechFilter === 'effective' ? ' selected' : ''}>含生效机理</option>
      <option value="pending"${st.regMechFilter === 'pending' ? ' selected' : ''}>待人工裁定</option>
      <option value="unrecognized"${st.regMechFilter === 'unrecognized' ? ' selected' : ''}>已核认待识别</option>
    </select>
    ${hasFilter ? '<button type="button" class="btn sm" data-action="comp-reg-clear">清空筛选</button>' : ''}
    <div class="comp-spacer"></div>
    <span class="comp-result-hint">共 ${rows.length} / ${m.total} 项</span>
    <input id="comp-reg-search" class="comp-search" type="search" placeholder="搜索位号、部件、材质、CML 或条款..." value="${esc(st.regQuery || '')}">
  </div>`;

  if (!rows.length) {
    return `${toolbar}<div class="cmf-empty"><b>未找到符合筛选条件的部件或接触面</b></div>`;
  }

  const body = rows.map(u => {
    const v = u.vals || {};
    const rowCls = `comp-row ${u.stage === 'cond' ? 'stage-cond' : u.stage === 'mech' ? 'stage-mech' : u.stage === 'rec' ? 'stage-rec' : 'stage-done'}${st.drawerUnitId === u.unitId ? ' is-active' : ''}`;
    const mechChips = [];
    if (!u.confirmed || !u.recognition) {
      mechChips.push(`<span class="chip grey sm">${u.confirmed ? '待识别' : '待核认工况'}</span>`);
    } else {
      if (u.effectiveMechs.length) mechChips.push(`<span class="chip green sm">生效 ${u.effectiveMechs.length}</span>`);
      if (u.pendingMechs.length) mechChips.push(`<span class="chip amber sm">待裁 ${u.pendingMechs.length}</span>`);
      if (u.manualPotentialMechs.length) mechChips.push(`<span class="chip blue sm">观察 ${u.manualPotentialMechs.length}</span>`);
      if (u.excludedMechs.length) mechChips.push(`<span class="chip grey sm">排除 ${u.excludedMechs.length}</span>`);
      if (!mechChips.length) mechChips.push('<span class="chip grey sm">0 项候选</span>');
    }
    const cmlHtml = u.cml
      ? `<div class="comp-mono" style="font-size:12px;font-weight:600;color:#223344">${esc(u.cml.name)}</div>
         <div class="comp-cell-sub comp-mono">名义 ${formatNumber(u.cml.charTk)} / 最小 ${formatNumber(u.cml.renewal)} mm</div>`
      : '<span style="color:#7a8794">未关联 CML</span>';
    const covHtml = u.coverage.label === '—'
      ? '<span style="color:#7a8794">—</span>'
      : `<span class="chip ${u.coverage.tone} sm">${esc(u.coverage.label)}</span>`;
    const defaultStep = u.confirmed && !u.multiBlocked ? 'mech' : 'cond';

    return `<tr class="${rowCls}" data-action="comp-drawer-open" data-unit="${esc(u.unitId)}" data-step="${defaultStep}">
      <td>${renderCompUnitNameCell(u)}</td>
      <td>${renderCompAssetLoopCell(u)}</td>
      <td>${renderCompMaterialCell(u)}</td>
      <td>
        <div class="comp-mono" style="font-size:12.5px">${esc(formatCompTemp(v.operatingTemperatureC))} · ${v.operatingPressureMpa != null && v.operatingPressureMpa !== '' ? `${esc(v.operatingPressureMpa)} MPa` : '—'}</div>
        <div class="comp-cell-sub">${esc(formatInsulationLabel(v))}</div>
      </td>
      <td>${u.confirmed ? '<span class="chip green sm">已确认</span>' : '<span class="chip amber sm">待核认</span>'}</td>
      <td><div class="comp-wrap-chips">${mechChips.join('')}</div></td>
      <td>${cmlHtml}</td>
      <td>${covHtml}</td>
      <td><button type="button" class="btn sm ghost-blue" data-action="comp-drawer-open" data-unit="${esc(u.unitId)}" data-step="${defaultStep}">作业抽屉</button></td>
    </tr>`;
  }).join('');

  return `${toolbar}<div class="cmf-table-wrap"><table class="grid comp-table">
    <thead><tr>
      <th style="width:220px">部件 / 接触面</th>
      <th style="width:205px">所属设备 · 回路</th>
      <th style="width:180px">材质 / 衬里</th>
      <th style="width:155px">操作温 / 压 · 保温</th>
      <th style="width:88px">工况核认</th>
      <th style="width:165px">腐蚀减薄机理</th>
      <th style="width:185px">归属 CML（名义 / 最小）</th>
      <th style="width:86px">覆盖状态</th>
      <th style="width:94px">操作</th>
    </tr></thead>
    <tbody>${body}</tbody>
  </table></div>`;
}

function renderCompDrawerCondField(field, u, draft) {
  const key = field.key;
  const val = draft[key];
  const src = u.sourceText || {};
  const missingSet = new Set(u.missingFields || []);
  const inputId = `comp-cf-${key}`;
  const attrs = `id="${esc(inputId)}" data-cond-field="${esc(key)}" data-cond-unit="${esc(u.unitId)}"`;
  const missingNow = val == null || val === '';
  let ctrl = '';
  if (field.kind === 'liningPresence') {
    const selVal = val === true ? 'true' : val === false ? 'false' : '';
    ctrl = `<select class="comp-cond-ctrl${selVal === '' ? ' is-missing' : ''}" ${attrs}>
      <option value=""${selVal === '' ? ' selected' : ''}>待确定（请选择）</option>
      <option value="true"${selVal === 'true' ? ' selected' : ''}>存在衬里</option>
      <option value="false"${selVal === 'false' ? ' selected' : ''}>不存在衬里</option>
    </select>`;
  } else if (field.kind === 'boolean') {
    const selVal = val === true ? 'true' : val === false ? 'false' : '';
    const trueLabel = key === 'pwht' ? '已做 PWHT' : '有保温';
    const falseLabel = key === 'pwht' ? '未做 PWHT' : '无保温';
    ctrl = `<select class="comp-cond-ctrl${selVal === '' ? ' is-missing' : ''}" ${attrs}>
      <option value=""${selVal === '' ? ' selected' : ''}>待确定（请选择）</option>
      <option value="true"${selVal === 'true' ? ' selected' : ''}>${trueLabel}</option>
      <option value="false"${selVal === 'false' ? ' selected' : ''}>${falseLabel}</option>
    </select>`;
  } else {
    const isTemp = key === 'operatingTemperatureC';
    const type = field.kind === 'number' && !isTemp ? 'number' : 'text';
    const step = field.kind === 'number' && !isTemp ? ' step="any" inputmode="decimal"' : '';
    const placeholder = isTemp
      ? '单值或进/出两端值，如 420/355.28'
      : key === 'operatingPressureMpa' ? '必填 MPa'
      : key === 'corrosionAllowanceMm' ? '≥ 0'
      : key === 'designLifeYears' ? '> 0'
      : key === 'liningThicknessMm' ? '> 0'
      : '必填';
    ctrl = `<input class="comp-cond-ctrl${missingNow ? ' is-missing' : ''}" ${attrs} type="${type}"${step} autocomplete="off" value="${esc(val == null ? '' : val)}" placeholder="${esc(placeholder)}">`;
  }
  let hint = field.source || '';
  if (key === 'operatingTemperatureC' && src.temperatureRaw) hint = `台账温度原文「${formatTemperatureDisplay(src.temperatureRaw)}」`;
  else if (key === 'insulated' && src.insulation) hint = `台账绝热描述「${src.insulation}」`;
  else if (key === 'liningMaterial' && src.liningMaterialRaw) hint = `设备行候选原文「${src.liningMaterialRaw}」`;
  else if (key === 'liningThicknessMm' && src.liningThicknessRaw) hint = `设备行厚度原文「${src.liningThicknessRaw}」`;
  const span = key === 'medium' ? ' span-2' : '';
  return `<div class="comp-cond-field${span}" data-cond-field-wrap="${esc(key)}" data-cond-unit="${esc(u.unitId)}">
    <label class="comp-cond-label" for="${esc(inputId)}">${esc(field.label)}${field.unit ? `（${esc(field.unit)}）` : ''}${field.core ? '' : '<span class="comp-param-tag">计算参数</span>'}${missingSet.has(field.label.replace('焊后热处理（PWHT）', 'PWHT').replace('工艺介质', '介质')) ? '<span class="comp-miss-tag">待补填</span>' : ''}</label>
    ${ctrl}
    <div class="comp-cond-hint">${esc(hint)}</div>
  </div>`;
}

function renderCompDrawer(st, u, allUnits) {
  if (!u) return '';
  const peers = u.isPart && u.physicalPartId
    ? allUnits.filter(x => x.isPart && x.physicalPartId === u.physicalPartId)
    : [u];
  const ownerUnit = u.isPart
    ? (allUnits.find(x => !x.isSecondarySurface && x.unitId === u.physicalPartId) || u)
    : null;
  const idx = Array.isArray(st.lastListIds) ? st.lastListIds.indexOf(u.unitId) : -1;
  const total = Array.isArray(st.lastListIds) ? st.lastListIds.length : 0;
  const prevDisabled = idx <= 0;
  const nextDisabled = idx < 0 || idx >= total - 1;

  const stageChip = u.stage === 'cond'
    ? '<span class="chip amber sm">① 工况待核认</span>'
    : u.stage === 'rec'
      ? '<span class="chip blue sm">② 待运行识别</span>'
      : u.stage === 'mech'
        ? `<span class="chip purple sm">③ 待裁定 ${u.pendingMechs.length} 项</span>`
        : '<span class="chip green sm">已闭环</span>';

  const surfBar = peers.length > 1
    ? `<div class="comp-drawer-surfaces" role="tablist" aria-label="接触面切换">
        <span class="comp-surfaces-lab">当前物理部件已拆分为 ${peers.length} 个接触面：</span>
        ${peers.map(p => {
          const active = p.unitId === u.unitId;
          const lbl = p.surfLabel || (p.isSecondarySurface ? SECONDARY_SURFACE_LABELS[p.partName] : PRIMARY_SURFACE_LABELS[p.partName]) || p.unitId;
          return `<button type="button" class="comp-surf-tab${active ? ' active' : ''}" role="tab" aria-selected="${active}" data-action="comp-drawer-surface" data-unit="${esc(p.unitId)}">${esc(lbl)}<span class="chip ${p.confirmed ? 'green' : 'amber'} sm">${p.confirmed ? '已确认' : '待核认'}</span></button>`;
        }).join('')}
      </div>`
    : '';

  const condView = ui.conditionView && typeof ui.conditionView === 'object' ? ui.conditionView : {};
  const errBanner = condView.error && condView.error.unitId === u.unitId
    ? `<div class="comp-notice err" role="alert">${esc(condView.error.text)}</div>`
    : '';
  const noticeBanner = condView.notice && condView.notice.unitId === u.unitId
    ? `<div class="comp-notice ${condView.notice.kind === 'warn' ? 'warn' : 'ok'}" role="status">${esc(condView.notice.text)}</div>`
    : '';
  const saving = Boolean(condView.savingUnitId && condView.savingUnitId === u.unitId);

  let bodyHtml = '';
  let footHtml = '';

  if (st.drawerStep === 'cond') {
    const draft = draftFor(u.view);
    const fields = conditionFieldsFor(u.view);
    const mainFields = fields.filter(f => !f.key.startsWith('lining'));
    const liningFields = fields.filter(f => f.key.startsWith('lining') && (!f.conditional || draft.liningPresent === true));

    let multiCardHtml = '';
    if (ownerUnit && ownerUnit.eligibleMulti) {
      const dec = ownerUnit.multiDecision;
      const clue = ownerUnit.multiClue || { possible: false, summary: '未发现多介质线索', evidence: [], note: '系统线索仅供工程师核认，不代表已确认存在多介质接触' };
      const evHtml = Array.isArray(clue.evidence) && clue.evidence.length
        ? `<ul class="comp-multi-ev">${clue.evidence.map(ev => `<li><b>${esc(ev.label || '证据')}</b>：${esc(ev.value || '—')}</li>`).join('')}</ul>`
        : '';
      const decDesc = dec === true
        ? '已确认存在多介质接触：同一物理部件已拆分为 2 个独立接触面（清单与上方页签可分别核认/识别），CML 仍归物理部件。'
        : dec === false
          ? '已确认不存在多介质接触：仅主接触面参与识别与任务；停用的第二面历史数据保留不删除。'
          : '尚未核认多介质接触：请先选择「存在」或「不存在」；未核认前保存并确认工况已锁定。';
      const showDisableConfirm = st.pendingMultiDisable === ownerUnit.unitId;
      const confirmDisableHtml = showDisableConfirm
        ? `<div class="comp-multi-confirm">
            <div><b>确认停用第二接触面？</b> 停用后「${esc(ownerUnit.partName)}」的第二接触面不再参与识别与排查台计数，已有工况、识别与历史数据全部保留。</div>
            <div class="comp-multi-actions">
              <button type="button" class="btn sm danger-soft" data-action="comp-multi-disable-confirm" data-asset="${esc(ownerUnit.assetId)}" data-part="${esc(ownerUnit.unitId)}">确认停用（保留数据）</button>
              <button type="button" class="btn sm" data-action="comp-multi-disable-cancel">取消</button>
            </div>
          </div>`
        : '';
      const cardCls = dec === null ? (clue.possible ? 'comp-multi-card is-clue' : 'comp-multi-card is-pending') : 'comp-multi-card';
      const badgeHtml = dec === true
        ? '<span class="chip purple sm">已确认 · 双接触面</span>'
        : dec === false
          ? '<span class="chip grey sm">已确认 · 单接触面</span>'
          : (clue.possible ? '<span class="chip purple sm">双介质线索 · 待核认</span>' : '<span class="chip amber sm">待核认</span>');
      multiCardHtml = `<section class="${cardCls}" aria-label="多介质接触核认" data-comp-multi-card="${esc(ownerUnit.unitId)}">
        <div class="comp-multi-head"><span>多介质接触核认（物理部件：${esc(ownerUnit.unitId)}）</span>${badgeHtml}</div>
        <div style="font-size:12.5px;color:#354452;line-height:1.45"><b>线索：</b>${esc(clue.summary || '未发现多介质线索')} <span style="color:#667685;font-size:11.5px">${esc(clue.note || '系统线索仅供工程师核认，不代表已确认存在多介质接触')}</span></div>
        ${evHtml}
        <div class="comp-multi-actions" role="radiogroup" aria-label="多介质接触选择">
          <button type="button" class="btn sm${dec === true ? ' choice-on' : ''}" data-action="comp-multi-select" data-asset="${esc(ownerUnit.assetId)}" data-part="${esc(ownerUnit.unitId)}" data-exists="true">${dec === true ? '✓ 已确认存在多介质接触' : '确认存在多介质接触'}</button>
          <button type="button" class="btn sm${dec === false ? ' choice-on' : ''}" data-action="comp-multi-select" data-asset="${esc(ownerUnit.assetId)}" data-part="${esc(ownerUnit.unitId)}" data-exists="false">${dec === false ? '✓ 已确认不存在多介质接触' : '确认不存在多介质接触'}</button>
        </div>
        <div style="font-size:11.5px;color:#5c6a77;line-height:1.4">${esc(decDesc)}</div>
        ${confirmDisableHtml}
      </section>`;
    }

    let conflictCardHtml = '';
    if (u.sourceConflict && u.sourceConflict.hasConflict) {
      const cRows = (u.sourceConflict.rows || []).map(r => `<tr><td><b>${esc(r.label)}</b></td><td>${esc(r.current)}</td><td>${esc(r.candidate)}</td></tr>`).join('');
      conflictCardHtml = `<section class="comp-notice warn" data-source-conflict-card>
        <div style="font-weight:600;margin-bottom:4px">来源待复核：${esc(u.sourceConflict.message)}</div>
        ${cRows ? `<table class="grid" style="margin:6px 0;background:#fff"><thead><tr><th>字段</th><th>当前已确认值</th><th>导入候选值</th></tr></thead><tbody>${cRows}</tbody></table>` : ''}
        ${u.sourceConflict.adoptable ? `<button type="button" class="btn sm" data-action="cond-adopt-source-candidate" data-unit-id="${esc(u.unitId)}">将候选值载入草稿</button>` : ''}
      </section>`;
    }

    bodyHtml = `${errBanner}${noticeBanner}${multiCardHtml}${conflictCardHtml}
      ${u.confirmed ? '<div class="comp-notice ok">当前单元工况已确认。修改核心参数并保存后，原识别结果将失效，需重新运行损伤机理识别。</div>' : ''}
      <div class="comp-form-card">
        <div class="comp-sec-title">
          <span>工艺与材料参数（GB/T 30579-2022 识别输入）</span>
          ${u.confirmed ? '<span class="chip green sm">已确认</span>' : `<span class="chip amber sm">缺 ${u.missingFields.length} 项待补</span>`}
        </div>
        <div class="comp-cond-grid">${mainFields.map(f => renderCompDrawerCondField(f, u, draft)).join('')}</div>
        ${liningFields.length ? `<div class="comp-sec-title" style="margin-top:14px"><span>衬里核认（静设备部件必填）</span></div>
          <div class="comp-cond-grid">${liningFields.map(f => renderCompDrawerCondField(f, u, draft)).join('')}</div>` : ''}
      </div>`;

    const saveDisabled = u.multiBlocked || saving;
    const footHint = u.multiBlocked
      ? '请先在上方选择「存在 / 不存在多介质接触」以解锁保存'
      : '保存后将同步更新数据库与上方 KPI';
    footHtml = `<span style="font-size:12px;color:${u.multiBlocked ? '#945f04' : '#667685'};font-weight:${u.multiBlocked ? '600' : '400'}">${esc(footHint)}</span>
      <div style="display:flex;gap:8px">
        <button type="button" class="btn" data-action="comp-drawer-close">关闭</button>
        <button type="button" class="btn primary" data-action="comp-drawer-save-cond" data-unit="${esc(u.unitId)}"${saveDisabled ? ' disabled title="请先核认是否存在多介质接触"' : ''}>${saving ? '保存中…' : (u.confirmed ? '修改并确认工况' : '保存并确认工况')}</button>
      </div>`;
  } else if (st.drawerStep === 'mech') {
    if (!u.confirmed || u.multiBlocked) {
      const lockMsg = u.multiBlocked
        ? '请先完成「多介质接触核认」与工况确认后，再运行 GB/T 30579-2022 损伤机理识别。'
        : '必须完成步骤 ① 的全部核心参数核认后，才能运行 GB/T 30579-2022 损伤机理识别。';
      bodyHtml = `${errBanner}${noticeBanner}
        <div class="comp-mech-toolbar">
          <div>
            <b style="font-size:13.5px;color:#1e2f3d">工况尚未确认，识别引擎已锁定</b>
            <div style="font-size:12px;color:#667685;margin-top:2px">${esc(lockMsg)}</div>
          </div>
          <div style="display:flex;gap:8px">
            <button type="button" class="btn sm primary" disabled>⚡ 运行损伤机理识别</button>
            <button type="button" class="btn sm ghost-amber" data-action="comp-drawer-step" data-step="cond">前往步骤 ① 核认工况 →</button>
          </div>
        </div>`;
    } else {
      const cardsHtml = u.recognition && u.mechs.length
        ? u.mechs.map((item, i) => {
            const eff = isEffectiveMechanism(item);
            const excluded = item.status === '排除';
            const chipTone = item.status === '确定' ? 'green' : item.status === '疑似' ? (eff ? 'blue' : 'amber') : (item.source === '人工' && item.status === '潜在' ? 'blue' : 'grey');
            const dashed = item.source === '推荐' ? ' dashed' : '';
            const triggers = Array.isArray(item.matchedTriggers) ? item.matchedTriggers.slice(0, 3) : [];
            const missing = Array.isArray(item.missingChecks) ? item.missingChecks.slice(0, 3) : [];
            return `<article class="comp-mech-card${excluded ? ' is-excluded' : ''}${eff ? ' is-effective' : ''}" data-comp-mech-code="${esc(item.code || '')}">
              <div class="comp-mech-head">
                <div class="comp-mech-title"><span class="comp-code-pill">${esc(item.code || '')}</span><span>${esc(item.name || '')}</span></div>
                <div style="display:flex;align-items:center;gap:5px">
                  <span class="chip ${chipTone}${dashed}">${esc(item.status || '潜在')}（${esc(item.source || '推荐')}）</span>
                  ${eff ? '<span class="chip green sm">生效</span>' : ''}
                </div>
              </div>
              <div class="comp-mech-body">
                <div class="comp-mech-kv"><span class="k">损伤形态</span><span>${esc(item.morphology || '腐蚀减薄（壁厚损失）')}</span></div>
                <div class="comp-mech-kv"><span class="k">推荐 NDT</span><span>${esc(item.recommendedNdt || '超声测厚 / 目视检测')}</span></div>
                ${triggers.length ? `<div class="comp-mech-kv"><span class="k">命中依据</span><ul class="comp-ev-list">${triggers.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
                ${missing.length ? `<div class="comp-mech-kv"><span class="k">核查提示</span><ul class="comp-ev-list warn">${missing.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
                ${item.reason ? `<div class="comp-mech-kv"><span class="k">裁定理由</span><span style="color:#1e4a73;font-weight:500">${esc(item.reason)}</span></div>` : ''}
              </div>
              <div class="comp-adj-bar">
                <select class="comp-adj-select" id="comp-adj-status-${i}" aria-label="人工裁定状态">
                  ${MECHANISM_ADJUDICATION_OPTIONS.map(opt => `<option value="${esc(opt.value)}"${item.status === opt.value ? ' selected' : ''}>${esc(opt.label)}</option>`).join('')}
                </select>
                <input type="text" class="comp-adj-reason" id="comp-adj-reason-${i}" value="${esc(item.reason || '')}" placeholder="必填：人工裁定依据或现场复核说明...">
                <button type="button" class="btn sm primary" data-action="comp-adj-save" data-idx="${i}" data-asset="${esc(u.assetId)}" data-unit="${esc(u.unitId)}" data-code="${esc(item.code || '')}" data-name="${esc(item.name || '')}">保存裁定</button>
              </div>
            </article>`;
          }).join('')
        : `<div class="cmf-empty" style="border:1px solid var(--line);border-radius:3px">
            <b>${u.recognition ? '本次识别未返回腐蚀减薄候选' : '当前已确认工况，尚未生成有效识别候选'}</b>
            <div style="margin-top:6px">点击上方「⚡ 运行损伤机理识别」即可基于当前工况筛选候选。</div>
          </div>`;

      bodyHtml = `${errBanner}${noticeBanner}
        <div class="comp-mech-toolbar">
          <div>
            <b style="font-size:13px;color:#1e2f3d">GB/T 30579-2022 第 5 章候选与人工裁定</b>
            <div style="font-size:12px;color:#667685;margin-top:2px">有效识别 ${u.mechs.length} 项 · 生效 ${u.effectiveMechs.length} 项 · 待裁定 ${u.pendingMechs.length} 项</div>
          </div>
          <button type="button" class="btn sm primary" data-action="comp-recognize" data-asset="${esc(u.assetId)}" data-component="${esc(u.unitId)}">⚡ 运行损伤机理识别</button>
        </div>
        ${cardsHtml}`;
    }
    footHtml = `<span style="font-size:12px;color:#667685">首次将机理裁定为「确定 / 疑似（人工）」时自动生成待确认测厚任务</span>
      <button type="button" class="btn" data-action="comp-drawer-close">关闭</button>`;
  } else {
    const activeCmlName = u.cml ? u.cml.name : '';
    const thicknessHref = `#/equipment/${encodeURIComponent(u.assetId)}?tab=thickness`;
    const cmlCard = u.cml
      ? `<div class="comp-form-card" data-trace-cml="${esc(activeCmlName)}">
          <div class="comp-sec-title">
            <span>归属测厚点（CML 台账基线参考）</span>
            <a class="lnk" href="${esc(thicknessHref)}">前往测厚与检验 →</a>
          </div>
          <div class="comp-cml-grid">
            <div class="comp-cml-metric"><div class="k">测点编号</div><div class="v" style="font-size:13.5px">${esc(u.cml.name)}</div></div>
            <div class="comp-cml-metric"><div class="k">名义壁厚</div><div class="v">${formatNumber(u.cml.charTk)} mm</div></div>
            <div class="comp-cml-metric"><div class="k">最小所需 (Tmin)</div><div class="v">${formatNumber(u.cml.renewal)} mm</div></div>
          </div>
          <table class="grid" style="margin-top:10px">
            <thead><tr><th>测点编号</th><th>描述</th><th>位置</th><th>名义壁厚 (mm)</th><th>最小所需 (mm)</th></tr></thead>
            <tbody><tr class="trace-current" data-cml-name="${esc(activeCmlName)}" style="background:#eef6ff">
              <td><b>${esc(u.cml.name)}</b> <span class="chip blue sm">当前部件</span></td>
              <td>${esc(u.cml.desc || '—')}</td>
              <td>${esc(u.cml.position || '—')}</td>
              <td>${formatNumber(u.cml.charTk)}</td>
              <td>${formatNumber(u.cml.renewal)}</td>
            </tr></tbody>
          </table>
          <div style="font-size:12px;color:#667685;margin-top:8px">四来源实测厚度与趋势图统一在「设备详情 → 测厚与检验」查看，本处仅展示测点归属关系。</div>
        </div>`
      : `<div class="comp-form-card" data-trace-cml="">
          <div class="comp-sec-title"><span>归属测厚点</span><a class="lnk" href="${esc(thicknessHref)}">前往测厚与检验 →</a></div>
          <div class="cmf-empty" style="padding:18px">当前部件暂未绑定专属 CML。</div>
        </div>`;

    const tasksRows = u.linkedTasks.length
      ? u.linkedTasks.map(t => {
          const dt = t.status === '已闭环' ? (t.doneDate || t.dueDate) : t.dueDate;
          const isDV = isDataVerificationTask(t);
          const loopId = t.loopId || u.loopId || 'C005';
          const op = t.status === '待确认'
            ? `<div class="row-actions"><button type="button" class="btn sm primary" data-action="comp-confirm-task" data-loop="${esc(loopId)}" data-id="${esc(t.id)}">确认任务</button><button type="button" class="btn sm danger" data-action="comp-dismiss-task" data-loop="${esc(loopId)}" data-id="${esc(t.id)}">驳回</button></div>`
            : (t.status === '在期' || t.status === '超期')
              ? `<button type="button" class="btn sm" data-action="comp-close-task" data-loop="${esc(loopId)}" data-id="${esc(t.id)}">${esc(taskActionLabel(t))}</button>`
              : (!isDV && t.ech ? `<span class="lnk" data-action="go" data-hash="#/ech/${esc(t.ech)}">${esc(t.ech)}</span>` : `<span class="small">${esc(latestReturnSummaryText(t) || '已归档')}</span>`);
          return `<tr>
            <td><b class="comp-mono">${esc(t.id)}</b><div class="comp-cell-sub"><span class="chip ${taskTypeTone(t)} sm">${esc(taskTypeOf(t))}</span></div></td>
            <td>${esc(t.dm)}</td>
            <td class="comp-mono">${esc(dt || '—')}</td>
            <td>${statusChip(t.status === '在期' || t.status === '超期' ? `待执行（${t.status}）` : t.status)}</td>
            <td>${op}</td>
          </tr>`;
        }).join('')
      : '<tr><td colspan="5" class="cmf-empty" style="padding:18px">暂无挂载到本部件/接触面的检验任务</td></tr>';

    bodyHtml = `${errBanner}${noticeBanner}${cmlCard}
      <div class="comp-form-card" style="padding:0;overflow:hidden">
        <div class="comp-sec-title" style="padding:10px 14px 8px;margin:0;border-bottom:1px solid var(--line-2)">
          <span>关联检验任务摘要</span>
          <span style="font-weight:400;font-size:12px;color:#667685">共 ${u.linkedTasks.length} 条</span>
        </div>
        <div class="cmf-table-wrap"><table class="grid">
          <thead><tr><th style="width:155px">任务编号 / 类型</th><th>所属机理</th><th style="width:104px">到期日</th><th style="width:108px">状态</th><th style="width:130px">操作</th></tr></thead>
          <tbody>${tasksRows}</tbody>
        </table></div>
      </div>`;
    footHtml = `<span style="font-size:12px;color:#667685">测厚记录与完整任务排期可在设备详情或检验计划中查看</span>
      <button type="button" class="btn" data-action="comp-drawer-close">关闭</button>`;
  }

  return `<div class="comp-backdrop" data-action="comp-drawer-close"></div>
    <aside class="comp-drawer" role="dialog" aria-modal="true" aria-label="部件核认与裁定作业抽屉" data-comp-drawer="${esc(u.unitId)}">
      <div class="comp-drawer-head">
        <div class="comp-drawer-head-top">
          <div class="comp-drawer-head-main">
            <h2 class="comp-drawer-title">
              <span class="comp-mono">${esc(u.unitId)}</span>
              ${u.surfLabel ? `<span class="chip ${u.isSecondarySurface ? 'purple' : 'blue'} sm">${esc(u.surfLabel)}</span>` : ''}
              <span class="chip grey sm">${u.isPipe ? '工艺管道' : esc(u.partName)}</span>
              ${stageChip}
            </h2>
            <div class="comp-drawer-meta">
              <span>所属：<b>${esc(u.assetId)}</b> · ${esc(u.assetName)}</span>
              <a class="lnk" href="#/equipment/${encodeURIComponent(u.assetId)}">设备档案 →</a>
              <a class="lnk" href="#/equipment/${encodeURIComponent(u.assetId)}?tab=thickness">测厚与检验 →</a>
              ${u.loopId ? `<a class="lnk" href="#/loop/${encodeURIComponent(u.loopId)}">回路 ${esc(u.loopId)} →</a>` : ''}
            </div>
          </div>
          <div class="comp-drawer-nav">
            <button type="button" class="btn sm" data-action="comp-drawer-step-dir" data-delta="-1"${prevDisabled ? ' disabled' : ''}>← 上一条</button>
            <span class="comp-drawer-pos">${idx >= 0 ? `${idx + 1} / ${total}` : '—'}</span>
            <button type="button" class="btn sm" data-action="comp-drawer-step-dir" data-delta="1"${nextDisabled ? ' disabled' : ''}>下一条 →</button>
            <button type="button" class="comp-drawer-close" data-action="comp-drawer-close" title="关闭 (Esc)">×</button>
          </div>
        </div>
      </div>
      ${surfBar}
      <div class="comp-drawer-steps" role="tablist">
        <button type="button" class="comp-step-tab${st.drawerStep === 'cond' ? ' active' : ''}" data-action="comp-drawer-step" data-step="cond">
          ① 工况核认 <span class="dot ${u.confirmed && !u.multiBlocked ? 'green' : 'amber'}"></span>
        </button>
        <button type="button" class="comp-step-tab${st.drawerStep === 'mech' ? ' active' : ''}" data-action="comp-drawer-step" data-step="mech">
          ② 机理识别与裁定 <span class="tab-count ${u.pendingMechs.length ? 'amber' : (u.effectiveMechs.length ? 'tab-count-green' : '')}">${u.confirmed && !u.multiBlocked ? (u.recognition ? u.mechs.length : '待跑') : '锁'}</span>
        </button>
        <button type="button" class="comp-step-tab${st.drawerStep === 'cml' ? ' active' : ''}" data-action="comp-drawer-step" data-step="cml">
          ③ 归属 CML 与任务 <span class="tab-count tab-count-blue">${u.linkedTasks.length}</span>
        </button>
      </div>
      <div class="comp-drawer-body">${bodyHtml}</div>
      <div class="comp-drawer-foot">${footHtml}</div>
    </aside>`;
}

function viewComponentsPage() {
  const st = componentsViewState();
  const equipment = Array.isArray(DB.equipment) ? DB.equipment : [];
  const cmls = Array.isArray(DB.cmls) ? DB.cmls : [];
  const tasks = allTasks();
  const { catalog, aliases } = mechanismContext();

  const fullBuild = buildComponentUnits({
    equipment,
    loopDataMap: DB.loopDataMap,
    loopLedger: DB.loopLedger,
    cmls,
    tasks,
    catalog,
    aliases,
    scope: 'ALL'
  });

  // 响应来自设备台账 / 工况核认 / 机理档案的深链跳转（ui.compSelected）
  if (ui.compSelected && ui.compSelected !== st.syncedCompSelected) {
    const target = fullBuild.units.find(x => x.unitId === ui.compSelected)
      || fullBuild.units.find(x => x.physicalPartId === ui.compSelected)
      || fullBuild.units.find(x => x.assetId === ui.compSelected);
    if (target) {
      st.drawerUnitId = target.unitId;
      st.drawerStep = ui.compSubView === 'trace'
        ? 'cml'
        : (target.confirmed && !target.multiBlocked ? 'mech' : 'cond');
      st.pendingMultiDisable = null;
      if (st.scope !== 'ALL' && target.loopId && target.loopId !== st.scope) {
        st.scope = 'ALL';
      }
    }
    st.syncedCompSelected = ui.compSelected;
  }

  const scoped = st.scope === 'ALL'
    ? fullBuild
    : buildComponentUnits({
        equipment,
        loopDataMap: DB.loopDataMap,
        loopLedger: DB.loopLedger,
        cmls,
        tasks,
        catalog,
        aliases,
        scope: st.scope
      });
  st.scope = scoped.scope;

  if (st.drawerUnitId && !fullBuild.units.some(x => x.unitId === st.drawerUnitId)) {
    const ownerFallback = fullBuild.units.find(x => !x.isSecondarySurface && st.drawerUnitId.startsWith(`${x.unitId}@`));
    st.drawerUnitId = ownerFallback ? ownerFallback.unitId : null;
  }

  const m = computeComponentMetrics(scoped.units);
  const rows = st.activeTab === 'triage'
    ? filterTriageUnits(scoped.units, { stageFilter: st.stageFilter, kind: st.triageKind, query: st.triageQuery })
    : filterRegisterUnits(scoped.units, {
        kind: st.regKind,
        partType: st.regPartType,
        condFilter: st.regCondFilter,
        mechFilter: st.regMechFilter,
        query: st.regQuery
      });
  st.lastListIds = rows.map(u => u.unitId);

  const scopeOpts = `<option value="ALL"${st.scope === 'ALL' ? ' selected' : ''}>全部回路 (${scoped.allLoops.length})</option>`
    + scoped.allLoops.map(lp => `<option value="${esc(lp.id)}"${st.scope === lp.id ? ' selected' : ''}>${esc(lp.id)}${lp.name ? ` · ${esc(lp.name)}` : ''}</option>`).join('');

  const tabBar = `<div class="cmf-tabs" role="tablist">
    <button type="button" class="cmf-tab-btn${st.activeTab === 'triage' ? ' active' : ''}" data-action="comp-tab" data-tab="triage" role="tab" aria-selected="${st.activeTab === 'triage'}">
      核认与裁定排查台<span class="tab-count ${m.triageTotal > 0 ? 'amber' : 'tab-count-green'}">${m.triageTotal}</span>
    </button>
    <button type="button" class="cmf-tab-btn${st.activeTab === 'register' ? ' active' : ''}" data-action="comp-tab" data-tab="register" role="tab" aria-selected="${st.activeTab === 'register'}">
      全部部件台账<span class="tab-count tab-count-blue">${m.total}</span>
    </button>
  </div>`;

  const tabContent = st.activeTab === 'triage'
    ? renderCompTriageSection(st, m, rows)
    : renderCompRegisterSection(st, scoped.units, m, rows);

  const activeUnit = st.drawerUnitId
    ? (scoped.units.find(x => x.unitId === st.drawerUnitId) || fullBuild.units.find(x => x.unitId === st.drawerUnitId) || null)
    : null;

  return `<div class="dash-headbar">
      <h1 class="dash-title"><span class="dash-title-dot"></span>部件台账与核认排查台</h1>
      <select id="comp-scope-select" class="dash-scope-select" aria-label="回路范围">${scopeOpts}</select>
      <div class="comp-spacer"></div>
      <button type="button" class="btn sm" data-action="comp-refresh">⟳ 刷新</button>
    </div>
    <div class="comp-wrap">
      ${renderCompKpis(st, m)}
      <section class="cmf-panel">
        ${tabBar}
        ${tabContent}
      </section>
    </div>
    ${renderCompDrawer(st, activeUnit, fullBuild.units)}`;
}

async function adjudicateComponentMechanismInline(assetId, unitId, code, name, status, reason) {
  const st = String(status || '').trim();
  const rsn = String(reason || '').trim();
  if (!st) {
    toast('请选择人工核认状态', 'warn');
    return { ok: false, validation: true };
  }
  if (!rsn) {
    toast('请填写人工核认理由（必填）', 'warn');
    return { ok: false, validation: true };
  }
  let res;
  let data;
  try {
    res = await fetch(
      `/api/equipment/${encodeURIComponent(assetId)}/components/${encodeURIComponent(unitId || assetId)}/mechanisms/${encodeURIComponent(code)}/adjudicate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: st, reason: rsn })
      }
    );
    data = await res.json().catch(() => ({}));
  } catch {
    toast('人工核认保存失败，请检查服务连接', 'warn');
    return { ok: false, network: true };
  }
  if (!res.ok) {
    const detail = errorDetail(data && data.detail, '人工核认保存失败');
    toast(detail, 'warn');
    return { ok: false, status: res.status, detail };
  }
  await hydrateWorkspace(true);
  const feedback = adjudicationFeedback(data, { code, name, status: st });
  toast(feedback.message, feedback.tone);
  return { ok: true, data };
}

async function recognizeComponentMechanisms(assetId, compId) {
  if (!assetId) return { ok: false };
  const componentId = compId || assetId;
  const asset = (Array.isArray(DB.equipment) ? DB.equipment : []).find(item => item && item.id === assetId) || null;
  let unitObj = null;
  const activeUnit = findConditionUnit(Array.isArray(DB.equipment) ? DB.equipment : [], componentId);
  if (activeUnit && activeUnit.unit) unitObj = activeUnit.unit;
  if (!unitObj && asset) {
    const parts = Array.isArray(asset.parts) ? asset.parts : [];
    if (parts.length) {
      unitObj = parts.find(part => part && (String(part.id || `${asset.id}-${part.partName || ''}`) === String(componentId))) || null;
    } else if (String(asset.id) === String(componentId) || String(componentId) === String(assetId)) {
      unitObj = asset;
    }
  }
  if (!isConditionConfirmed({ conditionReview: unitObj ? unitObj.conditionReview : null })) {
    toast('请先在设备详情→风险评估核认工况', 'warn');
    return { ok: false, blocked: true };
  }
  if (activeUnit && asset) {
    const ownerId = String(activeUnit.physicalPartId || activeUnit.unitId || '');
    const owner = Array.isArray(asset.parts)
      ? asset.parts.find(part => part && String(part.id || '') === ownerId)
      : null;
    if (owner && eligiblePart(owner) && multiMediumDecision(owner) === null) {
      toast('请先在设备详情完成多介质接触核认', 'warn');
      return { ok: false, blocked: true, reason: 'multi-medium-review-required' };
    }
  }
  toast(`正在对 ${componentId} 运行 GB/T 30579-2022 损伤机理识别…`);
  let res;
  let data;
  try {
    res = await fetch(`/api/equipment/${encodeURIComponent(assetId)}/components/${encodeURIComponent(componentId)}/recognize-mechanisms`, { method: 'POST' });
    data = await res.json().catch(() => ({}));
  } catch {
    toast('损伤机理识别请求失败，请检查服务连接', 'warn');
    return { ok: false, network: true };
  }
  if (!res.ok) {
    const detail = errorDetail(data.detail, '损伤机理识别失败');
    toast(detail, 'warn');
    return { ok: false, status: res.status, detail };
  }
  await hydrateWorkspace(true);
  const items = data.recognition && Array.isArray(data.recognition.mechanisms) ? data.recognition.mechanisms
    : (Array.isArray(data.recognizedMechanisms) ? data.recognizedMechanisms : []);
  const candidates = candidateItemsFromRecognition(items);
  const eff = Array.isArray(data.effectiveMechanisms)
    ? data.effectiveMechanisms.length
    : items.filter(item => isEffectiveMechanism(item)).length;
  toast(`${componentId} 识别完成：推荐候选 ${candidates.length} 项（规则初筛，待人工核认；当前生效 ${eff} 项）`);
  return { ok: true, data, candidates: candidates.length, effective: eff };
}

/* 部件工作台交互事件 */
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const a = el.dataset.action;
    const st = componentsViewState();
    if (a === 'comp-select') { ui.compSelected = el.dataset.tag; render(); }
    else if (a === 'comp-surface-select') {
      const assetId = el.dataset.asset || '';
      const physical = el.dataset.physicalPart || el.dataset.tag || '';
      if (!ui.compSurfaceByPart || typeof ui.compSurfaceByPart !== 'object') ui.compSurfaceByPart = {};
      ui.compSurfaceByPart[`${assetId}|${physical}`] = el.dataset.tag || '';
      ui.compSelected = el.dataset.tag || '';
      render();
    }
    else if (a === 'comp-subview') { ui.compSubView = el.dataset.view; render(); }
    else if (a === 'comp-confirm-task') { confirmTask(el.dataset.id, el.dataset.loop); }
    else if (a === 'comp-dismiss-task') { dismissTask(el.dataset.id, el.dataset.loop); }
    else if (a === 'comp-due-date') { editTaskDueDate(el.dataset.id, el.dataset.loop); }
    else if (a === 'comp-close-task') { closeTask(el.dataset.id, el.dataset.loop); }
    else if (a === 'comp-recognize') {
      recognizeComponentMechanisms(el.dataset.asset, el.dataset.component || el.dataset.asset);
    }
    else if (a === 'comp-kpi') {
      const k = el.dataset.kpi;
      if (k === 'all') { st.activeTab = 'register'; st.regMechFilter = 'ALL'; }
      else if (k === 'cond') { st.activeTab = 'triage'; st.stageFilter = 'cond'; }
      else if (k === 'mech') { st.activeTab = 'triage'; st.stageFilter = 'mech'; }
      else if (k === 'eff') { st.activeTab = 'register'; st.regMechFilter = 'effective'; }
      render();
    }
    else if (a === 'comp-tab') { st.activeTab = el.dataset.tab || 'triage'; render(); }
    else if (a === 'comp-triage-stage') { st.stageFilter = el.dataset.value || 'all'; render(); }
    else if (a === 'comp-triage-kind') { st.triageKind = el.dataset.value || 'ALL'; render(); }
    else if (a === 'comp-reg-kind') { st.regKind = el.dataset.value || 'ALL'; render(); }
    else if (a === 'comp-reg-clear') {
      st.regKind = 'ALL';
      st.regPartType = 'ALL';
      st.regCondFilter = 'ALL';
      st.regMechFilter = 'ALL';
      st.regQuery = '';
      render();
    }
    else if (a === 'comp-drawer-open') {
      const unitId = el.dataset.unit || '';
      if (!unitId) return;
      st.drawerUnitId = unitId;
      st.drawerStep = el.dataset.step || 'cond';
      st.pendingMultiDisable = null;
      const unit = findConditionUnit(Array.isArray(DB.equipment) ? DB.equipment : [], unitId);
      ensureConditionView(unit ? unit.assetId : null);
      render();
    }
    else if (a === 'comp-drawer-close') {
      st.drawerUnitId = null;
      st.pendingMultiDisable = null;
      st.syncedCompSelected = null;
      ui.compSelected = null;
      render();
    }
    else if (a === 'comp-drawer-step') {
      st.drawerStep = el.dataset.step || 'cond';
      render();
    }
    else if (a === 'comp-drawer-step-dir') {
      const delta = Number(el.dataset.delta || 0);
      const list = Array.isArray(st.lastListIds) ? st.lastListIds : [];
      const idx = list.indexOf(st.drawerUnitId);
      const nextId = idx >= 0 ? list[idx + delta] : '';
      if (!nextId) return;
      st.drawerUnitId = nextId;
      st.pendingMultiDisable = null;
      const unit = findConditionUnit(Array.isArray(DB.equipment) ? DB.equipment : [], nextId);
      st.drawerStep = unit && isConditionConfirmed(unit) ? 'mech' : 'cond';
      render();
    }
    else if (a === 'comp-drawer-surface') {
      const nextId = el.dataset.unit || '';
      if (!nextId) return;
      st.drawerUnitId = nextId;
      st.pendingMultiDisable = null;
      render();
    }
    else if (a === 'comp-multi-select') {
      const assetId = el.dataset.asset || '';
      const partId = el.dataset.part || '';
      const exists = el.dataset.exists === 'true';
      const asset = (Array.isArray(DB.equipment) ? DB.equipment : []).find(x => x && x.id === assetId);
      const part = asset && Array.isArray(asset.parts) ? asset.parts.find(x => x && x.id === partId) : null;
      if (!part) return;
      if (!exists && multiMediumDecision(part) === true && part.secondarySurface) {
        st.pendingMultiDisable = partId;
        render();
        return;
      }
      st.pendingMultiDisable = null;
      selectMultiMedium(assetId, partId, exists);
    }
    else if (a === 'comp-multi-disable-confirm') {
      const assetId = el.dataset.asset || '';
      const partId = el.dataset.part || '';
      st.pendingMultiDisable = null;
      selectMultiMedium(assetId, partId, false);
    }
    else if (a === 'comp-multi-disable-cancel') {
      st.pendingMultiDisable = null;
      render();
    }
    else if (a === 'comp-drawer-save-cond') {
      const unitId = el.dataset.unit || st.drawerUnitId;
      if (!unitId) return;
      saveConditionReview(unitId).then(res => {
        if (res && res.ok) {
          st.drawerStep = 'mech';
          render();
        }
      });
    }
    else if (a === 'comp-adj-save') {
      const idx = el.dataset.idx;
      const statusEl = document.getElementById(`comp-adj-status-${idx}`);
      const reasonEl = document.getElementById(`comp-adj-reason-${idx}`);
      adjudicateComponentMechanismInline(
        el.dataset.asset || '',
        el.dataset.unit || el.dataset.asset || '',
        el.dataset.code || '',
        el.dataset.name || '',
        statusEl ? statusEl.value : '',
        reasonEl ? reasonEl.value : ''
      );
    }
    else if (a === 'comp-refresh') {
      hydrateWorkspace(true).then(() => toast('已刷新最新部件数据')).catch(() => toast('刷新失败，请检查服务连接', 'warn'));
    }
  });

  document.addEventListener('change', e => {
    const id = e.target && e.target.id;
    const st = componentsViewState();
    if (id === 'comp-scope-select') { st.scope = e.target.value || 'ALL'; render(); }
    else if (id === 'comp-reg-part-type') { st.regPartType = e.target.value || 'ALL'; render(); }
    else if (id === 'comp-reg-cond-filter') { st.regCondFilter = e.target.value || 'ALL'; render(); }
    else if (id === 'comp-reg-mech-filter') { st.regMechFilter = e.target.value || 'ALL'; render(); }
  });

  document.addEventListener('input', e => {
    const id = e.target && e.target.id;
    const st = componentsViewState();
    if (id === 'comp-triage-search' || id === 'comp-reg-search') {
      const pos = e.target.selectionStart;
      if (id === 'comp-triage-search') st.triageQuery = e.target.value;
      else st.regQuery = e.target.value;
      render();
      const next = document.getElementById(id);
      if (next) {
        next.focus();
        try { next.setSelectionRange(pos, pos); } catch (_) { /* ignore */ }
      }
    }
  });

  document.addEventListener('keydown', e => {
    const st = componentsViewState();
    if (e.key === 'Escape' && st.drawerUnitId) {
      st.drawerUnitId = null;
      st.pendingMultiDisable = null;
      st.syncedCompSelected = null;
      ui.compSelected = null;
      render();
    }
  });
}

registerRoutes({
  components: () => viewComponentsPage()
});

export {
  renderComponentWorkbench,
  viewComponentsPage,
  getMemberList,
  getSurfaceMemberList,
  tasksForMember,
  cmlForMember,
  thicknessSvg,
  memberStatus,
  recognizeComponentMechanisms,
  adjudicateComponentMechanismInline
};
