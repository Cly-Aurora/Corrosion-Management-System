/* 介质成分只读解析：保留原文名称/数值与单位，不归一化、不换算、不落库。 */
const COMPONENT_RE = /([A-Za-z0-9\u4e00-\u9fff]+)\s*[:：]\s*(-?\d+(?:\.\d+)?)\s*(%|％|kmol\/h|kg\/h)/gi;
const NAME_ZH = {
  H2: '氢气',
  CO: '一氧化碳',
  CO2: '二氧化碳',
  CH4: '甲烷',
  N2: '氮气',
  Ar: '氩气',
  H2S: '硫化氢',
  H2O: '水',
  NH3: '氨'
};

function parseMediumComposition(raw) {
  if (typeof raw !== 'string') return { entries: [], unparsed: [] };
  const source = raw;
  const entries = [];
  let remaining = '';
  let lastIndex = 0;
  for (const match of source.matchAll(COMPONENT_RE)) {
    const index = match.index || 0;
    remaining += `${source.slice(lastIndex, index)} `;
    lastIndex = index + match[0].length;
    const name = match[1];
    const amount = match[2];
    const unitRaw = match[3];
    const unit = unitRaw === '％' ? '%' : unitRaw.toLowerCase();
    const zh = NAME_ZH[name];
    entries.push({
      name,
      displayName: zh ? `${name}（${zh}）` : name,
      amount,
      unit,
      valueText: unit === '%' ? `${amount}%` : `${amount} ${unit}`
    });
  }
  remaining += source.slice(lastIndex);
  if (!entries.length) {
    const text = source.trim();
    return { entries: [], unparsed: text ? [text] : [] };
  }
  const unparsed = remaining.split(/[\s;；,，]+/).map(part => part.trim()).filter(Boolean);
  return { entries, unparsed };
}

export { parseMediumComposition };
