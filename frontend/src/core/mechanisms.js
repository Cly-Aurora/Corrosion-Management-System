/* mechanisms —— GB/T 30579-2022 第 5 章字典的前端检索与推荐辅助（纯函数） */

function normalizeLabel(value) {
  return String(value == null ? '' : value).trim().replace(/（/g, '(').replace(/）/g, ')');
}

function filterMechanisms(mechanisms = [], category = '全部', query = '') {
  const list = Array.isArray(mechanisms) ? mechanisms : [];
  const q = String(query || '').trim().toLowerCase();
  const terms = q.split(/\s+/).filter(Boolean);
  return list.filter(m => {
    if (category && category !== '全部' && m.category !== category) return false;
    if (!terms.length) return true;
    const hay = [
      m.code, m.name, m.category, m.morphology, m.materials,
      ...(Array.isArray(m.factors) ? m.factors : []),
      ...(Array.isArray(m.inspectionMethods) ? m.inspectionMethods : []),
      m.recommendedNdt
    ].join(' ').toLowerCase();
    return terms.every(term => hay.includes(term));
  });
}

function resolveMechanism(value, mechanisms = []) {
  const raw = normalizeLabel(value);
  if (!raw) return null;
  const list = Array.isArray(mechanisms) ? mechanisms : [];
  return list.find(m => m.code === raw)
    || list.find(m => m.name === raw)
    || list.find(m => raw.startsWith(m.code + ' ') || raw.startsWith(m.code + '　'))
    || null;
}

function recommendedNdtFor(values = [], mechanisms = []) {
  const seen = new Set();
  const methods = [];
  values.forEach(value => {
    const item = resolveMechanism(value, mechanisms);
    if (!item) return;
    String(item.recommendedNdt || '').split(/\s*\/\s*/).forEach(method => {
      const name = method.trim();
      if (name && !seen.has(name)) {
        seen.add(name);
        methods.push(name);
      }
    });
  });
  return methods.join(' / ');
}

function mechanismCodesForLabel(value, mechanisms = [], aliases = {}) {
  const raw = normalizeLabel(value);
  if (!raw) return [];
  const map = aliases && typeof aliases === 'object' ? aliases : {};
  if (Array.isArray(map[raw])) return map[raw].slice();
  const aliasKey = Object.keys(map).find(key => normalizeLabel(key).toLowerCase() === raw.toLowerCase());
  if (aliasKey && Array.isArray(map[aliasKey])) return map[aliasKey].slice();
  const item = resolveMechanism(raw, mechanisms);
  return item ? [item.code] : [];
}

function sameMechanism(left, right, mechanisms = [], aliases = {}) {
  const leftCodes = mechanismCodesForLabel(left, mechanisms, aliases);
  const rightCodes = mechanismCodesForLabel(right, mechanisms, aliases);
  if (leftCodes.length && rightCodes.length) {
    return leftCodes.some(code => rightCodes.includes(code));
  }
  const a = normalizeLabel(left).toLowerCase();
  const b = normalizeLabel(right).toLowerCase();
  return Boolean(a && b && a === b);
}

function isMechanismCovered(mechanism, tasks = [], mechanisms = [], aliases = {}) {
  return (Array.isArray(tasks) ? tasks : []).some(task =>
    task && task.status !== '已驳回' && sameMechanism(task.dm, mechanism, mechanisms, aliases)
  );
}

function defaultMechanismCode(loop = {}, mechanisms = []) {
  const list = Array.isArray(mechanisms) ? mechanisms : [];
  if (!list.length) return '';
  const names = Array.isArray(loop.mechanisms) ? loop.mechanisms : [];
  for (const name of names) {
    const mapped = loop.mechanismCodes && Array.isArray(loop.mechanismCodes[name])
      ? loop.mechanismCodes[name]
      : [];
    const firstMapped = mapped.find(code => list.some(m => m.code === code));
    if (firstMapped) return firstMapped;
    const direct = resolveMechanism(name, list);
    if (direct) return direct.code;
  }
  return list[0].code;
}

export {
  normalizeLabel, filterMechanisms, resolveMechanism, recommendedNdtFor, defaultMechanismCode,
  mechanismCodesForLabel, sameMechanism, isMechanismCovered
};
