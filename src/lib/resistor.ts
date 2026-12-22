// Resistor colour codes (pure, so `bun test` runs it).

const DIGITS = ['black', 'brown', 'red', 'orange', 'yellow', 'green', 'blue', 'violet', 'grey', 'white'] as const;
export type BandColor = (typeof DIGITS)[number] | 'gold' | 'silver';

type PartLike = { category: string; name: string; value: string | null; package: string | null };

export const isMetalFilm = (name: string) => /metal.?film/i.test(name);

// Resistors that carry no colour code: printed, adjustable, or chips.
const UNBANDED = /potentiometer|\bpot\b|trim|variable|rheostat|network|array|thermistor|varistor|photo|\bldr\b|\bsm[dt]\b|\b(0201|0402|0603|0805|1206|1210|2010|2512)\b/i;

/** "4.7kΩ", "10K ohm", "4k7", "220R" in ohms; null when it isn't a plain resistance. */
function parseOhms(value: string) {
  const v = value.replace(/±?\s*\d+(\.\d+)?\s*%/, '').replace(/ohms?|[ΩΩω]/gi, '').trim();
  const m = v.match(/^(\d+)(?:\.(\d+))?\s*([kKMR]?)(\d*)$/);
  if (!m || (m[4] && (m[2] || !m[3]))) return null;
  const scale = { k: 1e3, K: 1e3, M: 1e6 }[m[3]] ?? 1;
  return Number(`${m[1]}.${m[2] || m[4] || 0}`) * scale;
}

/**
 * Value bands, left to right: metal film uses three digits and a multiplier, others two.
 * The tolerance band is left out because the inventory doesn't record it.
 */
export function resistorBands(part: PartLike): BandColor[] | null {
  if (part.category !== 'resistor' || !part.value || UNBANDED.test(`${part.name} ${part.package ?? ''}`)) return null;
  const ohms = parseOhms(part.value);
  if (ohms === null) return null;
  if (ohms === 0) return ['black'];
  for (const digits of isMetalFilm(part.name) ? [3] : [2, 3]) {
    const text = ohms.toExponential(digits - 1);
    if (Math.abs(Number(text) - ohms) > ohms * 1e-9) continue; // needs more digits than this code has
    const [mantissa, exponent] = text.split('e');
    const power = Number(exponent) - (digits - 1);
    const multiplier = power === -1 ? 'gold' : power === -2 ? 'silver' : DIGITS[power];
    if (!multiplier) return null;
    return [...mantissa.replace('.', '')].map((d): BandColor => DIGITS[Number(d)]).concat(multiplier);
  }
  return null;
}
