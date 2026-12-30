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
  findConditionUnit
} from '../core/condition-review.js';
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

function viewComponentsPage() {
  const all = getMemberList(null);
  const activeTag = (ui.compSelected && all.some(m => m.tag === ui.compSelected)) ? ui.compSelected : (all[0]?.tag || '');
  const activeMember = all.find(m => m.tag === activeTag) || all[0];
  const assetBtn = activeMember && activeMember.asset
    ? `<button class="btn" data-action="go" data-hash="#/equipment/${esc(activeMember.assetId)}">查看所属设备 ${esc(activeMember.assetId)}</button>`
    : '';
  return `
  ${pageHead('部件管理与腐蚀机理', {
    close: false,
    extra: `${assetBtn}<button class="btn" data-action="go" data-hash="#/loop/C005">查看所属回路 C005</button>`
  })}
  <div class="pad">${renderComponentWorkbench({ showTree: true })}</div>`;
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
document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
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
});

registerRoutes({
  components: () => viewComponentsPage()
});

export { renderComponentWorkbench, getMemberList, getSurfaceMemberList, tasksForMember, cmlForMember, thicknessSvg, memberStatus, recognizeComponentMechanisms };
