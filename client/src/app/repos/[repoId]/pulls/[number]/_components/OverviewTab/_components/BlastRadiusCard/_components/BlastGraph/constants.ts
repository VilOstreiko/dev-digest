export const COLUMN_X = { symbol: 0, caller: 230, target: 470 } as const;
export const NODE_WIDTH = 190;
export const NODE_HEIGHT = 26;
export const ROW_GAP = 12;
export const PADDING = 12;
export const LABEL_FONT_SIZE = 12;
export const LABEL_PADDING_X = 10;
export const MONO_CHAR_EM = 0.62;
export const LABEL_MAX_CHARS = Math.floor(
  (NODE_WIDTH - LABEL_PADDING_X * 2) / (LABEL_FONT_SIZE * MONO_CHAR_EM),
);
export const GRAPH_WIDTH = COLUMN_X.target + NODE_WIDTH + PADDING * 2;
