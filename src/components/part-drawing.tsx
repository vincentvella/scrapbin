import { View } from 'react-native';

import { Drawing } from '@/components/drawing';
import { drawingOf, type PartLike } from '@/lib/drawing';

/** The part as it looks on the bench, so a row can be matched to it by eye. Nothing when there is no drawing of it. */
export function PartDrawing({ part, width = 48, height = 32 }: { part: PartLike; width?: number; height?: number }) {
  const drawing = drawingOf(part);
  if (!drawing) return null;
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width, height, alignItems: 'center', justifyContent: 'center' }}>
      <Drawing drawing={drawing} fit={[width, height]} />
    </View>
  );
}
