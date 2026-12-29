// What a build guide says around its drawings. Apart from guide.ts because the Mac app can't load soldermate.
import { describe, partsList, type Guide } from 'soldermate';

import { BOARDS } from './guide';

export const boardLabel = (guide: Guide) => Object.values(BOARDS).find((b) => JSON.stringify(b.board) === JSON.stringify(guide.board))?.label ?? 'Board';

/** The "You will need" list. */
export const guideNeeds = (guide: Guide) => [
  ...partsList(guide).map(({ part, quantity }) => `${quantity}× ${describe(part)}`),
  ...(guide.steps.some((s) => s.add?.some((p) => p.part.kind === 'trace')) ? ['Bare wire: legs cut off resistors, or stripped wire'] : []),
  ...(guide.devices ?? []).map((d) => (d.kind === 'other' ? `1× ${d.name}` : `1× ${d.kind.replace(/-/g, ' ')} (“${d.id}”)`)),
];
