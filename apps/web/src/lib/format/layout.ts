/** The panel at the right of a board (the doc's chats and the files opened beside them): its default widths, and how far its left edge is dragged. */
export const DOC_PANEL = { width: 420, file: 460, min: 320, max: 960 } as const;

/** How wide the board's right panel is drawn: the chosen width or the default for what it shows, never more than three fifths of the board. */
export function docPanelWidth(rowWidth: number, wanted: number | null = null, file = false): number {
	const most = rowWidth > 0 ? Math.max(DOC_PANEL.min, Math.min(DOC_PANEL.max, Math.floor(rowWidth * 0.6))) : DOC_PANEL.max;
	return Math.max(DOC_PANEL.min, Math.min(wanted ?? (file ? DOC_PANEL.file : DOC_PANEL.width), most));
}
