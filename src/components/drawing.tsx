import { boardSize, Device, DEVICES, GuideStep, Item, ITEMS, type ItemData, Part, PARTS, type PartData, type Theme } from 'soldermate';

import type { Drawing as DrawingData } from '@/lib/drawing';

/** A drawing's own size in mm. */
function sizeOf(drawing: DrawingData): [number, number] {
  if ('board' in drawing) return boardSize(drawing.board);
  if ('device' in drawing) {
    const [w, h] = DEVICES[drawing.device].size;
    return [w + 14, h + 5]; // the margin <Device> leaves for its labels
  }
  if ('item' in drawing) {
    const [w, h] = (ITEMS[drawing.item.kind].size as (item: ItemData) => [number, number])(drawing.item);
    const edge = Math.max(w, h) * 0.04; // the margin <Item> leaves for its outline
    return [w + edge, h + edge];
  }
  const loose = PARTS[drawing.part.kind].loose as (part: PartData) => { view: { w: number; h: number } };
  const { w, h } = loose(drawing.part).view;
  return [w, h];
}

type Props = { drawing: DrawingData; /** Drawn as large as fits, in points. */ fit: [width: number, height: number]; /** The phone's own light or dark when left out. */ theme?: Theme };

/** A soldermate drawing. The phone shows it; the Mac app's server turns it into a PNG. */
export function Drawing({ drawing, fit, theme }: Props) {
  const [w, h] = sizeOf(drawing);
  const options = { theme, scale: Math.min(fit[0] / w, fit[1] / h) };
  if ('board' in drawing) return <GuideStep guide={{ title: '', board: drawing.board, steps: [{ text: '' }] }} step={0} {...options} />;
  if ('device' in drawing) return <Device device={{ id: '', kind: drawing.device }} {...options} />;
  if ('item' in drawing) return <Item {...drawing.item} {...options} />;
  return <Part {...drawing.part} {...options} />;
}
