/**
 * The Canvas view of a folder (A7): its entries laid out on the board's ground, without state. Folders make the
 * first row, Yard objects the next, then images (bigger, they are looked at), then the other files, each band
 * wrapped at a width. Read-only: the layout follows the folder, nothing is saved.
 */
import type { FolderRow } from "./listing.ts";
import { previewKind } from "./preview-kind.ts";

export interface CanvasCard {
	row: FolderRow;
	x: number;
	y: number;
	w: number;
	h: number;
	band: CanvasBand;
}

export type CanvasBand = "folders" | "objects" | "images" | "files";

export const BAND_LABEL: Record<CanvasBand, string> = { folders: "Folders", objects: "Yard objects", images: "Images", files: "Files" };

const SIZE: Record<CanvasBand, { w: number; h: number }> = {
	folders: { w: 168, h: 56 },
	objects: { w: 200, h: 132 },
	images: { w: 220, h: 168 },
	files: { w: 168, h: 132 },
};

const GAP = 24;
const HEAD = 32;

export const bandOf = (row: FolderRow): CanvasBand => (row.bundle ? "objects" : row.dir ? "folders" : previewKind(row.name) === "image" ? "images" : "files");

export interface CanvasLayout {
	cards: CanvasCard[];
	/** Each band's label and where it starts. */
	heads: { band: CanvasBand; x: number; y: number; count: number }[];
	width: number;
	height: number;
}

/** Bands top to bottom, each wrapped to `width` (at least one card a row). */
export function layoutCanvas(rows: readonly FolderRow[], width = 1200, origin = { x: 40, y: 40 }): CanvasLayout {
	const cards: CanvasCard[] = [];
	const heads: CanvasLayout["heads"] = [];
	let y = origin.y;
	let right = origin.x;
	for (const band of ["folders", "objects", "images", "files"] as const) {
		const inBand = rows.filter((row) => bandOf(row) === band);
		if (!inBand.length) continue;
		const { w, h } = SIZE[band];
		const perRow = Math.max(1, Math.floor((width + GAP) / (w + GAP)));
		heads.push({ band, x: origin.x, y, count: inBand.length });
		y += HEAD;
		inBand.forEach((row, i) => {
			const x = origin.x + (i % perRow) * (w + GAP);
			cards.push({ row, x, y: y + Math.floor(i / perRow) * (h + GAP), w, h, band });
			right = Math.max(right, x + w);
		});
		y += Math.ceil(inBand.length / perRow) * (h + GAP) + GAP;
	}
	return { cards, heads, width: right + origin.x, height: y };
}
