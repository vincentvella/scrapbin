import { Image, useColorScheme } from 'react-native';

import { drawingOf, type PartLike } from '@/lib/drawing';

type Props = { part: PartLike; photoUrl: (rel: string) => string; width?: number; height?: number };

/** The phone's PartDrawing for the Mac, which can't show SVG: the server draws it. */
export function PartDrawing({ part, photoUrl, width = 48, height = 32 }: Props) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const drawing = drawingOf(part);
  if (!drawing) return null;
  const uri = `${photoUrl(`drawings/${scheme}.png`)}&drawing=${encodeURIComponent(JSON.stringify(drawing))}`;
  return <Image accessible={false} source={{ uri }} style={{ width, height }} resizeMode="contain" />;
}
