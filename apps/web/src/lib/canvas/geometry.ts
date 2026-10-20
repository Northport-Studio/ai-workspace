import type { BlockType } from "@yard/shared/canvas";

export interface Point {
	x: number;
	y: number;
}

export interface Rect {
	x: number;
	y: number;
	w: number;
	h: number;
}

export interface Viewport {
	/** Screen offset of the canvas origin, in px. */
	x: number;
	y: number;
	/** 1 = 100%. */
	zoom: number;
}

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 2;
export const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];

export const clampZoom = (zoom: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

export const intersects = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

export const contains = (rect: Rect, point: Point): boolean => point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;

/** How far a point is from a box: 0 inside it, else the distance to its nearest edge. */
export function distanceToRect(point: Point, rect: Rect): number {
	const dx = Math.max(rect.x - point.x, 0, point.x - (rect.x + rect.w));
	const dy = Math.max(rect.y - point.y, 0, point.y - (rect.y + rect.h));
	return Math.hypot(dx, dy);
}

/** Index of the box nearest to a point (the first of equally near ones), or -1 when there are none. */
export function nearestRect(point: Point, rects: readonly Rect[]): number {
	let best = -1;
	let bestDistance = Infinity;
	rects.forEach((rect, index) => {
		const distance = distanceToRect(point, rect);
		if (distance < bestDistance) [best, bestDistance] = [index, distance];
	});
	return best;
}

export function rectFromPoints(a: Point, b: Point): Rect {
	return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

export const toCanvas = (viewport: Viewport, screen: Point): Point => ({ x: (screen.x - viewport.x) / viewport.zoom, y: (screen.y - viewport.y) / viewport.zoom });

export const toScreen = (viewport: Viewport, point: Point): Point => ({ x: point.x * viewport.zoom + viewport.x, y: point.y * viewport.zoom + viewport.y });

/** The viewport after zooming to `zoom` while keeping the canvas point under `about` (screen px) where it is. */
export function zoomAbout(viewport: Viewport, zoom: number, about: Point): Viewport {
	const next = clampZoom(zoom);
	const anchor = toCanvas(viewport, about);
	return { zoom: next, x: about.x - anchor.x * next, y: about.y - anchor.y * next };
}

/** Height to assume for a block whose content has not been measured yet (it is off screen). */
export const ESTIMATED_HEIGHT: Record<BlockType, number> = {
	note: 150,
	image: 165,
	file: 84,
	link: 84,
	// One that sizes itself (made before new ones were given a height): label row, branch and head, counts, its projects, Explore.
	repo: 240,
	code: 130,
	context: 220,
	container: 270,
	chatlog: 96,
	setup: 240,
	mirror: 150,
	tree: 240,
	// Head, environment row, a few steps, the run row.
	flow: 300,
	cron: 190,
	insight: 220,
	environment: 220,
	spec: 300,
	prototype: 360,
	stat: 200,
	report: 560,
	goal: 260,
};

