// The boards a build guide can be laid out on (pure, shared by the Mac app and its server).

/** Hole counts are the usual ones for these sizes. */
export const BOARDS = {
  breadboard: { label: 'Breadboard', board: { kind: 'breadboard' } },
  perf4x6: { label: '4×6 cm perfboard', board: { kind: 'perfboard', columns: 20, rows: 14 } },
  perf5x7: { label: '5×7 cm perfboard', board: { kind: 'perfboard', columns: 24, rows: 18 } },
  perf3x7: { label: '3×7 cm perfboard', board: { kind: 'perfboard', columns: 24, rows: 10 } },
} as const;
export type BoardName = keyof typeof BOARDS;

/** A guide as the Mac app shows it; the pictures come from the server's /photos/guides/. */
export type GuideView = {
  /** Changes with the guide, so an old picture is never shown for a new one. */
  version: string;
  title: string;
  board: string;
  needs: string[];
  steps: { text: string; width: number; height: number }[];
};
