import { useState } from 'react';
import { Image, useColorScheme } from 'react-native';

import { drawingOf, type PartLike } from '@/lib/drawing';

type Props = { part: PartLike; photoUrl: (rel: string) => string; width?: number; height?: number };

/** The phone's PartDrawing for the Mac, which can't show SVG: the server draws it. */
export function PartDrawing({ part, photoUrl, width = 48, height = 32 }: Props) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const [retry, setRetry] = useState(0);
  const drawing = drawingOf(part);
  if (!drawing) return null;
  const uri = `${photoUrl(`drawings/${scheme}.png`)}&drawing=${encodeURIComponent(JSON.stringify(drawing))}&retry=${retry}`;
  // Basalt fails the first few images it is asked for at once when the app starts, and leaves them blank; asking again at once fails too.
  return <Image accessible={false} onError={() => retry < 4 && setTimeout(() => setRetry(retry + 1), 300 * (retry + 1))} source={{ uri }} style={{ width, height }} resizeMode="contain" />;
}
