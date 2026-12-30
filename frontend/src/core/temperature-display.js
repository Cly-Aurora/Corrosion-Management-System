/* 温度只读展示 helper：仅格式化即将显示文本，不改原值/输入/payload。 */
const NUMBER = '-?\\d+(?:\\.\\d+)?';
const SLASH_PAIR = new RegExp(`^(${NUMBER})\\s*\\/\\s*(${NUMBER})$`);
const LABELED_PAIR = new RegExp(`^进\\s*(${NUMBER})\\s*\\/\\s*出\\s*(${NUMBER})$`);
const SINGLE = new RegExp(`^${NUMBER}$`);

function finiteNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!SINGLE.test(text)) return null;
  const num = Number(text);
  return Number.isFinite(num) ? num : null;
}

function parseTemperatureValue(raw) {
  const numeric = finiteNumber(raw);
  if (numeric !== null) return numeric;
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;
  const match = value.match(SLASH_PAIR) || value.match(LABELED_PAIR);
  if (!match) return null;
  const a = finiteNumber(match[1]);
  const b = finiteNumber(match[2]);
  if (a === null || b === null) return null;
  return `${String(a)}/${String(b)}`;
}

function sameTemperatureValue(left, right) {
  const a = parseTemperatureValue(left);
  const b = parseTemperatureValue(right);
  if (a === null || b === null) return a === null && b === null;
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  return typeof a === typeof b && a === b;
}

function temperatureRange(raw) {
  const parsed = parseTemperatureValue(raw);
  if (parsed === null) return null;
  if (typeof parsed === 'number') return { min: parsed, max: parsed };
  const [first, second] = parsed.split('/').map(Number);
  if (!Number.isFinite(first) || !Number.isFinite(second)) return null;
  return { min: Math.min(first, second), max: Math.max(first, second) };
}

function formatTemperatureDisplay(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? String(raw) : '';
  if (typeof raw !== 'string') return '';
  const value = raw.trim();
  if (!value) return '';
  let match = value.match(SLASH_PAIR) || value.match(LABELED_PAIR);
  if (match) return `进${match[1]}/出${match[2]}`;
  return value;
}

export { formatTemperatureDisplay, parseTemperatureValue, sameTemperatureValue, temperatureRange };
