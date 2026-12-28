// Which soldermate drawing shows an inventory part (pure). The drawings themselves live in soldermate, never here.
// Types only: the Mac app has no soldermate of its own and gets its pictures from the server.
import type { Board, DeviceKind, ItemData, LedColor, ModuleName, PartData, Picture, WireColor } from 'soldermate';

import { sameValue } from './parts';

export type Drawing = Picture;
/** `drawing` is the one chosen when the part was scanned, as JSON: "null" when nothing fits, null when nobody chose. */
export type PartLike = { category: string; name: string; value?: string | null; package?: string | null; drawing?: string | null };

const MODULES: [RegExp, ModuleName][] = [
  [/elite-?c\b/i, 'Elite-C'],
  [/nice!?\s?nano/i, 'nice!nano'],
  [/pro micro/i, 'Pro Micro'],
  [/xiao.*c6/i, 'XIAO ESP32C6'],
  [/xiao.*c3/i, 'XIAO ESP32C3'],
  [/xiao.*s3/i, 'XIAO ESP32S3'],
  [/xiao.*rp2040/i, 'XIAO RP2040'],
  [/xiao.*rp2350/i, 'XIAO RP2350'],
  [/xiao.*samd21/i, 'XIAO SAMD21'],
  [/xiao.*nrf52840/i, 'XIAO nRF52840'],
  [/raspberry pi pico/i, 'Raspberry Pi Pico'],
  [/arduino nano/i, 'Arduino Nano'],
  [/esp32.*dev\s?kit/i, 'ESP32 DevKitC'],
  [/\bec11\b/i, 'EC11 encoder'],
];

const DEVICES: [RegExp, DeviceKind][] = [
  [/arduino uno/i, 'arduino-uno'],
  [/raspberry pi [34]\b/i, 'raspberry-pi'],
  [/7.?inch.*touch\s?screen/i, 'pi-touchscreen'],
  [/\b1602\b|16x2.*lcd/i, 'lcd-1602'],
  [/analog keypad|ad key/i, 'analog-keypad'],
  [/4x4.*keypad|keypad.*4x4/i, 'keypad-4x4'],
  [/led ring,/i, 'led-ring'],
  [/\bservo\b/i, 'servo'],
  [/\bfan\b/i, 'fan'],
  [/battery holder/i, 'battery-holder'],
  [/usb-a.*bare/i, 'usb-cable'],
  [/prewired led/i, 'prewired-led'],
  [/\bkd2-22\b/i, 'kd2-button'],
  [/pushbutton.*illuminated/i, 'lit-button'],
  [/\bmts-101\b/i, 'toggle-switch'],
  [/\bmts-123\b|rocker.*on-off-on/i, 'changeover-switch'],
  [/push button.*panel mount/i, 'panel-button'],
];

const BOARDS: [RegExp, Board][] = [
  [/solderless breadboard.*\b830\b/i, { kind: 'breadboard', size: 'full' }],
  [/solderless breadboard.*\b400\b/i, { kind: 'breadboard' }],
  [/mini solderless breadboard/i, { kind: 'breadboard', size: 'mini' }],
  [/perfboard.*\b5×7/i, { kind: 'perfboard', columns: 24, rows: 18 }],
  [/perfboard.*\b4×6/i, { kind: 'perfboard', columns: 20, rows: 14 }],
  [/perfboard.*\b3×7/i, { kind: 'perfboard', columns: 24, rows: 10 }],
  [/perfboard.*\b9x9/i, { kind: 'perfboard', columns: 9, rows: 9 }],
  [/breadboard-layout prototype/i, { kind: 'protoboard', name: 'solderable breadboard' }],
  [/protoboard.*2x5 strip/i, { kind: 'protoboard', name: '7x7 strips' }],
  [/perfboard.*brown/i, { kind: 'perfboard', columns: 56, rows: 24, brown: true }],
  [/protoboard.*4x4 holes/i, { kind: 'protoboard', name: '4x4 strips' }],
];

const SURFACE_MOUNT = /\bsm[dt]\b|\b(0201|0402|0603|0805|1206|1210|2010|2512)\b/i;

/** What to draw for a part, or null when soldermate has nothing that looks like it: no picture beats a wrong one. */
export function drawingOf({ category, name, value, package: pkg, drawing }: PartLike): Drawing | null {
  if (drawing) return JSON.parse(drawing) as Drawing | null;
  // Typed in by hand, or scanned before scans chose a drawing: go by the wording.
  const text = [name, value, pkg].filter(Boolean).join(' ');
  const item = itemFor(category, name, value ?? '', pkg ?? '');
  if (item) return { item };
  if (SURFACE_MOUNT.test(text)) return null;
  // By name only: "Pro Micro footprint" is the package of other boards.
  const module = MODULES.find(([re]) => re.test(name));
  if (module) return { part: { kind: 'module', name: module[1] } };
  const device = DEVICES.find(([re]) => re.test(text));
  if (device) return { device: device[1] };
  const board = BOARDS.find(([re]) => re.test(text));
  if (board) return { board: board[1] };
  if (/sot-?23.*adapter/i.test(name)) return { part: { kind: 'sot23-adapter', name: '' } };
  const part = loosePart(category, name, value?.trim() ?? '', pkg ?? '');
  return part && { part };
}

const tokens = (...text: (string | null | undefined)[]) => new Set(text.join(' ').toLowerCase().match(/\d+(\.\d+)?|[a-zµω]+/g));

/** The chosen drawing after an edit: kept through a rewording, dropped once something it shows (a value, size, color or part number) has changed. */
export function drawingAfterEdit(before: PartLike, after: PartLike): string | null {
  if (!before.drawing) return null;
  if (before.category !== after.category || !sameValue(before.value, after.value)) return null;
  const [had, has] = [before, after].map((p) => tokens(p.name, p.package)) as [Set<string>, Set<string>];
  const shown = before.drawing.replace(/"(kind|device|digits)":("[^"]*"|\d+)/g, '').replace(/"\w+":/g, '');
  return [...tokens(shown)].some((t) => had.has(t) && !has.has(t)) ? null : before.drawing;
}

/** Things a build guide never places. */
function itemFor(category: string, name: string, value: string, pkg: string): ItemData | null {
  const text = `${name} ${value} ${pkg}`;
  const millimetres = Number(value.match(/([\d.]+)\s*mm/i)?.[1]);
  const thread = value.match(/\bM([\d.]+)(?:\s*[×x]\s*([\d.]+))?/i);
  const diameter = Number(thread?.[1]);
  const length = Number(thread?.[2]);
  const pins = Number(text.match(/(\d+)[ -]?pin\b/i)?.[1]);

  if (/heat.?shrink/i.test(name)) return millimetres > 0 ? { kind: 'heat-shrink', diameter: millimetres } : null;
  if (/cable tie|zip.?tie/i.test(name)) return { kind: 'cable-tie' };
  if (/\bflux\b.*syringe/i.test(text)) return { kind: 'flux' };
  if (/\bknob\b/i.test(name)) return { kind: 'knob' };
  if (/power (adapter|supply).*wall/i.test(text)) return { kind: 'wall-adapter', label: value.match(/\d+\s?V/i)?.[0] ?? 'DC' };
  if (/sot-?23/i.test(pkg) && category === 'transistor') return { kind: 'sot23', name: name.split(' ')[0]! };
  if (/tactile.*12x12.*smd/i.test(text)) return { kind: 'smd-button' };
  if (category === 'hardware' && diameter > 0) {
    if (/washer/i.test(name)) return { kind: 'washer', diameter };
    if (/\bnut\b/i.test(name)) return { kind: 'nut', diameter };
    if (/socket.*screw/i.test(name) && length > 0) return { kind: 'screw', diameter, length };
  }
  if (category !== 'connector') return null;
  if (/battery snap/i.test(name)) return { kind: 'battery-snap' };
  if (/barrel plug cable/i.test(name)) return { kind: 'barrel-cable' };
  if (/micro usb.*receptacle/i.test(name)) return { kind: 'micro-usb-socket' };
  if (/crimp terminal/i.test(name)) return { kind: 'crimp-terminal' };
  if (/jumper wire/i.test(name)) return { kind: 'jumper-wires', ends: /male-to-male/i.test(name) && !/female/i.test(text) ? 'male-male' : /female-female/i.test(text) ? 'female-female' : 'male-female' };
  if (/\bxh\b.*housing/i.test(name) && pins >= 2) return { kind: 'jst-housing', pins };
  if (/adapter cable.*red.*housing/i.test(name)) return { kind: 'plug-cable', pins: 3, ends: ['male', 'red-housing'] };
  if (/pre-crimped cable/i.test(name)) return { kind: 'plug-cable', pins: 2, ends: ['jst', 'bare'] };
  if (/\bjst\b.*cable.*both ends/i.test(name) && pins >= 2 && pins <= 8) return { kind: 'plug-cable', pins, ends: ['jst', 'jst'] };
  return null;
}

function loosePart(category: string, name: string, value: string, pkg: string): PartData | null {
  const color = <C extends string>(...known: C[]) => known.find((c) => new RegExp(`\\b${c}\\b`, 'i').test(`${name} ${pkg}`));
  const pins = Number(`${name} ${value} ${pkg}`.match(/(\d+)[ -]?pin\b|\b1[x×](\d+)/i)?.slice(1).find(Boolean));
  const model = name.split(' ')[0]!;

  if (/photo-?resistor|\bldr\b/i.test(name)) return { kind: 'photoresistor' };
  if (/thermistor/i.test(name)) return { kind: 'thermistor', value };
  if (/polyfuse|resettable fuse/i.test(name)) return { kind: 'polyfuse', value };
  switch (category) {
    case 'resistor':
      if (/trim/i.test(name)) return { kind: 'trimmer', value: value.split(' ')[0]! };
      if (/potentiometer|\bpot\b/i.test(name)) return { kind: 'module', name: 'RV09 potentiometer' };
      if (!value || /variable|rheostat|network|array|varistor/i.test(name)) return null;
      return { kind: 'resistor', value, ...(/metal.?film/i.test(name) && { digits: 3 }) };
    case 'capacitor': {
      const farads = value.split(' ')[0]!;
      if (/ceramic/i.test(name)) return { kind: 'ceramic', value: farads };
      if (!/electrolytic/i.test(name)) return null;
      const [diameter, height] = (pkg.match(/([\d.]+)\s*[×x]\s*([\d.]+)/)?.slice(1) ?? []).map(Number);
      return { kind: 'electrolytic', value: farads, ...(diameter && height && { diameter, height }) };
    }
    case 'LED': {
      if (/rgb/i.test(name)) return { kind: 'rgb-led', common: /anode/i.test(name) ? 'anode' : 'cathode' };
      const lens = color<LedColor>('red', 'green', 'blue', 'yellow', 'white');
      return lens ? { kind: 'led', color: lens } : null;
    }
    case 'diode':
      return { kind: 'diode', name: model };
    case 'transistor':
    case 'sensor':
      if (/to-?220/i.test(pkg)) return { kind: 'power-transistor', name: model };
      return /to-?92/i.test(pkg) ? { kind: 'transistor', name: model } : null;
    case 'IC': {
      const legs = Number(pkg.match(/dip-?(\d+)|(\d+)[ -]?pin.*dip/i)?.slice(1).find(Boolean));
      return legs >= 4 && legs <= 28 && legs % 2 === 0 ? { kind: 'chip', name: model, pins: legs } : null;
    }
    case 'connector': {
      if (!(pins >= 1 && pins <= 20)) return null;
      if (/screw terminal/i.test(name)) return { kind: 'connector', style: 'screw-terminal', pins };
      if (/\bxh\b.*header/i.test(name)) return { kind: 'connector', style: 'jst-xh', pins };
      return /^(male )?pin header/i.test(name) ? { kind: 'connector', style: 'pin-header', pins } : null;
    }
    case 'switch':
      if (/slide switch/i.test(name)) return { kind: 'slide-switch' };
      return /tactile/i.test(name) ? { kind: 'button' } : null;
    case 'hardware': {
      const insulation = color<WireColor>('red', 'black', 'blue', 'green', 'yellow', 'orange', 'white');
      return insulation && /hookup wire/i.test(name) ? { kind: 'wire', color: insulation } : null;
    }
    default:
      return null;
  }
}
