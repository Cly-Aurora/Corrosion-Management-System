/* import-feedback —— 三表 Excel 导入结果的纯数据整理 */

function uniqueStrings(values) {
  const seen = new Set();
  const result = [];
  (Array.isArray(values) ? values : []).forEach(value => {
    const text = String(value == null ? '' : value).trim();
    if (text && !seen.has(text)) {
      seen.add(text);
      result.push(text);
    }
  });
  return result;
}

function numberOrZero(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function buildImportFeedback(data = {}) {
  const excluded = uniqueStrings(data.excludedMechanisms);
  const warnings = uniqueStrings(data.warnings);
  return {
    ok: data.ok !== false,
    loopId: String(data.loopId || ''),
    loopName: String(data.loopName || ''),
    excluded,
    warnings,
    hasExcluded: excluded.length > 0,
    hasWarnings: warnings.length > 0,
    stats: [
      { label: '新增设备主档', value: numberOrZero(data.equipmentAdded) },
      { label: '新增管道主档', value: numberOrZero(data.pipingAdded) },
      { label: '新增部件', value: numberOrZero(data.partsAdded) },
      { label: '范围成员', value: numberOrZero(data.memberCount) },
      { label: '主档部件总数', value: numberOrZero(data.partCount) },
      { label: '未挂载部件', value: numberOrZero(data.unmountedPartCount) },
      { label: '未引用资产', value: numberOrZero(data.unreferencedAssetCount) },
      { label: '新增 CML', value: numberOrZero(data.cmlAdded) },
      { label: '新增 IOW', value: numberOrZero(data.iowsAdded) },
    ],
  };
}

function buildImportToast(data = {}) {
  const fb = buildImportFeedback(data);
  const summary = fb.stats.map(item => `${item.label} ${item.value}`).join('，');
  return `导入成功：回路 ${fb.loopId}（${summary}，剔除开裂类机理 ${fb.excluded.length} 项，警告 ${fb.warnings.length} 项）`;
}

export { buildImportFeedback, buildImportToast };
