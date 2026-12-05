// Number and unit formatting for the panel. Pure.
import type { Unit } from '../rules';

const NBSP = ' ';

const INTEGER = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const ONE_DECIMAL = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const TWO_DECIMALS = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

/** Formats a number but never prints a negative zero ("-0" or "−0"): a value that rounds to nothing is plain 0. */
function num(format: Intl.NumberFormat, value: number): string {
  const text = format.format(value);
  return /^[-−]0(?:\.0*)?$/.test(text) ? text.slice(1) : text;
}

export function formatArea(m2: number): string {
  return `${num(INTEGER, m2)}${NBSP}m²`;
}

export function formatVolume(m3: number): string {
  return `${num(INTEGER, m3)}${NBSP}m³`;
}

const SQ_WAH_PER_NGAN = 100;
const SQ_WAH_PER_RAI = 400;
const M2_PER_SQ_WAH = 4;

/**
 * A plot area in Thai land units, for example "1 rai 1 ngan 0 sq wah". The area is rounded to whole square wah first
 * (1 sq wah = 4 m²) and only then split, so a remainder of "100 sq wah" or "4 ngan" never appears.
 */
export function formatThaiArea(areaM2: number): string {
  const total = Number.isFinite(areaM2) && areaM2 > 0 ? Math.round(areaM2 / M2_PER_SQ_WAH) : 0;
  const rai = Math.floor(total / SQ_WAH_PER_RAI);
  const remainder = total % SQ_WAH_PER_RAI;
  const ngan = Math.floor(remainder / SQ_WAH_PER_NGAN);
  const sqWah = remainder % SQ_WAH_PER_NGAN;
  return `${rai}${NBSP}rai ${ngan}${NBSP}ngan ${sqWah}${NBSP}sq wah`;
}

export function formatMetres(m: number): string {
  return `${num(TWO_DECIMALS, m)}${NBSP}m`;
}

export function formatLength(m: number): string {
  return `${num(ONE_DECIMAL, m)}${NBSP}m`;
}

/** A value with its unit; null means the value depends on something the user has not entered yet. */
export function formatValue(value: number | null, unit: Unit): string {
  if (value === null) return '–';
  switch (unit) {
    case 'm':
      return formatMetres(value);
    case 'm2':
      return formatArea(value);
    case 'percent':
      return `${num(TWO_DECIMALS, value)}%`;
    case 'ratio':
      return `${num(TWO_DECIMALS, value)}${NBSP}:${NBSP}1`;
  }
}

const COMPARATOR_TEXT = { '<': 'under', '<=': 'at most', '>=': 'at least' } as const;

export function formatRequirement(comparator: '<' | '<=' | '>=', value: number, unit: Unit): string {
  return `${COMPARATOR_TEXT[comparator]} ${formatValue(value, unit)}`;
}

/**
 * Engine messages and rule text write the unit as "m2" and put a plain space between a number and its unit. Show the unit as m²,
 * and keep a number and its metre, square-metre or cubic-metre unit on one line.
 */
export function superscriptUnits(text: string): string {
  return text.replace(/\bm2\b/g, 'm²').replace(/(\d) (m[²³]?)(?![\p{L}\d])/gu, `$1${NBSP}$2`);
}
