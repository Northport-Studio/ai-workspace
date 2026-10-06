/**
 * The view each canvas was last left at, remembered on this browser. Stored as
 * the canvas point at the centre of the screen plus the zoom, so a view saved
 * in a wide window comes back centred on the same place in a narrower one.
 */
import { clampZoom, type Viewport } from "./geometry.ts";

const KEY = "yard:canvas-viewport.v1";
/** Only the canvases used most recently are kept. */
const KEEP = 50;

interface Saved {
	cx: number;
	cy: number;
	zoom: number;
	at: number;
}

type Size = { w: number; h: number };

function read(): Record<string, Saved> {
	try {
		const raw = localStorage.getItem(KEY);
		const parsed: unknown = raw ? JSON.parse(raw) : null;
		return parsed && typeof parsed === "object" ? (parsed as Record<string, Saved>) : {};
	} catch {
		return {};
	}
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** The view this canvas was left at, for a canvas area of `size`; null when there is none (or storage is unavailable). */
export function loadViewport(docId: string, size: Size): Viewport | null {
	const saved = read()[docId];
	if (!saved || !finite(saved.cx) || !finite(saved.cy) || !finite(saved.zoom) || saved.zoom <= 0) return null;
	const zoom = clampZoom(saved.zoom);
	return { zoom, x: size.w / 2 - saved.cx * zoom, y: size.h / 2 - saved.cy * zoom };
}

export function saveViewport(docId: string, viewport: Viewport, size: Size): void {
	if (size.w <= 0 || size.h <= 0) return;
	const { x, y, zoom } = viewport;
	const entry: Saved = { cx: (size.w / 2 - x) / zoom, cy: (size.h / 2 - y) / zoom, zoom, at: Date.now() };
	if (!finite(entry.cx) || !finite(entry.cy)) return;
	try {
		const all = read();
		all[docId] = entry;
		const kept = Object.entries(all)
			.filter(([, saved]) => saved && finite(saved.at))
			.sort((a, b) => b[1].at - a[1].at)
			.slice(0, KEEP);
		localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(kept)));
	} catch {
		// Storage is full or blocked: the canvas opens fitted next time.
	}
}
