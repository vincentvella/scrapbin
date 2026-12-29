// The boards a build guide can be laid out on (pure, shared by the Mac app and its server).

/** What `type` and `size` say together, in the picker. Hole counts are the usual ones for these sizes. */
export const BOARDS = {
  breadboard: { type: 'Breadboard', size: 'Half', label: 'Half-size breadboard', board: { kind: 'breadboard' } },
  breadboardFull: { type: 'Breadboard', size: 'Full', label: 'Full-size breadboard', board: { kind: 'breadboard', size: 'full' } },
  breadboardMini: { type: 'Breadboard', size: 'Mini', label: 'Mini breadboard', board: { kind: 'breadboard', size: 'mini' } },
  perf5x7: { type: 'Perfboard', size: '5×7 cm', label: '5×7 cm perfboard', board: { kind: 'perfboard', columns: 24, rows: 18 } },
  perf4x6: { type: 'Perfboard', size: '4×6 cm', label: '4×6 cm perfboard', board: { kind: 'perfboard', columns: 20, rows: 14 } },
  perf3x7: { type: 'Perfboard', size: '3×7 cm', label: '3×7 cm perfboard', board: { kind: 'perfboard', columns: 24, rows: 10 } },
  perf1in: {
    type: 'Perfboard',
    size: '1 inch',
    label: '1 inch perfboard (9×9 holes)',
    board: { kind: 'perfboard', columns: 9, rows: 9 },
    note: 'The real board is printed with A to I across the top and 1 to 9 down the side. In step 1, tell the reader to give it a quarter turn anticlockwise, so A is at the bottom left and its letters and numbers match the drawing.',
  },
  stripsBreadboard: { type: 'Joined strips', size: 'Breadboard style', label: 'Solderable breadboard', board: { kind: 'protoboard', name: 'solderable breadboard' } },
  strips7x7: { type: 'Joined strips', size: '7×7 holes', label: '7×7 strip board', board: { kind: 'protoboard', name: '7x7 strips' } },
  strips4x4: { type: 'Joined strips', size: '4×4 holes', label: '4×4 strip board', board: { kind: 'protoboard', name: '4x4 strips' } },
} as const;
export type BoardName = keyof typeof BOARDS;

/** Said beside the drawings, on both apps. */
export const GUIDE_NOTES = {
  turnedOver:
    'The board is turned over like a page, so column 1 is on the right. Solder at every ringed hole and nowhere else. Bare wire must not touch a track with another number unless they meet at a ringed hole.',
  bareWire:
    'Bare wire is metal wire with no plastic on it, like the legs you cut off resistors. No bare wire? Use insulated wire, or a jumper with its ends cut off: strip both ends of each piece and solder one piece from each ringed hole to the next. Jumpers are thin, so use them for signals and small currents, not for motors, LED strips or their supply.',
  checked:
    'The layout is checked against the circuit Claude planned, but nothing checks that the circuit itself works. Look it over before you power it. Parts off the board are not to scale, so go by the names printed on yours.',
};

/** A guide as the Mac app shows it; the pictures come from the server's /photos/guides/. */
export type GuideView = {
  /** Changes with the guide, so an old picture is never shown for a new one. */
  version: string;
  title: string;
  board: string;
  needs: string[];
  steps: { text: string; /** What to solder beneath the board, numbered as in the drawing. */ joins: string[]; width: number; height: number }[];
};
