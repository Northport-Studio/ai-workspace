import type { SegmentedItem } from "../controls/Segmented.svelte";

/** A file shown rendered (Markdown as a page, JSON as a tree) or as its text. */
export type FileView = "preview" | "raw";
/** How a tab's blocks are shown: placed on the canvas, or as a list in sections. */
export type BoardView = "canvas" | "list";
export type CanvasMode = "select" | "hand";

export const fileViewItems = (labels?: Record<FileView, string>): SegmentedItem[] => [
	{ value: "preview", label: labels?.preview ?? "View", data: { "data-view": "preview" } },
	{ value: "raw", label: labels?.raw ?? "Raw", data: { "data-view": "raw" } },
];
export const BOARD_VIEW_ITEMS: SegmentedItem[] = [
	{ value: "canvas", label: "Canvas", icon: "frame", data: { "data-board-view": "canvas" } },
	{ value: "list", label: "List", icon: "list", data: { "data-board-view": "list" } },
];
export const CANVAS_MODE_ITEMS: SegmentedItem[] = [
	{ value: "select", label: "Select", hint: "V", icon: "mouse-pointer-2", title: "Select (V)", data: { "data-mode": "select" } },
	{ value: "hand", label: "Hand", hint: "H", icon: "hand", title: "Hand (H)", data: { "data-mode": "hand" } },
];
