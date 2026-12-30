/**
 * The rich chrome's keyboard and number formatting (F29), as pure functions: the editor toolbar's roving focus,
 * zoom steps for the canvas and the image viewer, the media player's keys and clock. The components call these;
 * the tests call them directly.
 */

/** Toolbar roving focus: Left/Right move (wrapping), Home/End first and last; -1 when the key does not move. */
export function toolbarMove(key: string, at: number, count: number): number {
	if (count === 0) return -1;
	switch (key) {
		case "ArrowRight":
			return (at + 1) % count;
		case "ArrowLeft":
			return (at - 1 + count) % count;
		case "Home":
			return 0;
		case "End":
			return count - 1;
		default:
			return -1;
	}
}

/** Zoom levels a step goes through (the canvas allows 0.1 to 4). */
export const ZOOM_STEPS = [0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4] as const;

/** The next zoom level in or out from `z`, clamped to [min, max]. */
export function zoomStep(z: number, dir: 1 | -1, min = 0.1, max = 4): number {
	const steps = ZOOM_STEPS.filter((s) => s >= min && s <= max);
	const next = dir > 0 ? steps.find((s) => s > z + 1e-6) : [...steps].reverse().find((s) => s < z - 1e-6);
	return next ?? (dir > 0 ? max : min);
}

/** "125%". */
export function zoomLabel(z: number): string {
	return `${Math.round(z * 100)}%`;
}

/** What a key on the canvas asks for. */
export type CanvasAction = { kind: "zoom"; zoom: number } | { kind: "nudge"; dx: number; dy: number } | { kind: "fit" } | { kind: "clear" } | null;

type Key = Pick<KeyboardEvent, "key" | "shiftKey" | "metaKey" | "ctrlKey">;

/** Mod+= and Mod+- zoom, Mod+0 fits, Mod+1 is 100%; arrows nudge the selection 1px (Shift 10px); Esc clears. */
export function canvasKey(e: Key, zoom: number): CanvasAction {
	const mod = e.metaKey || e.ctrlKey;
	if (mod && (e.key === "=" || e.key === "+")) return { kind: "zoom", zoom: zoomStep(zoom, 1) };
	if (mod && e.key === "-") return { kind: "zoom", zoom: zoomStep(zoom, -1) };
	if (mod && e.key === "0") return { kind: "fit" };
	if (mod && e.key === "1") return { kind: "zoom", zoom: 1 };
	if (mod) return null;
	const d = e.shiftKey ? 10 : 1;
	switch (e.key) {
		case "ArrowLeft":
			return { kind: "nudge", dx: -d, dy: 0 };
		case "ArrowRight":
			return { kind: "nudge", dx: d, dy: 0 };
		case "ArrowUp":
			return { kind: "nudge", dx: 0, dy: -d };
		case "ArrowDown":
			return { kind: "nudge", dx: 0, dy: d };
		case "Escape":
			return { kind: "clear" };
		default:
			return null;
	}
}

/** What a key on the image viewer asks for. */
export type ViewerAction = { kind: "index"; index: number } | { kind: "zoom"; zoom: number } | { kind: "fit"; fit: "contain" | "actual" } | { kind: "close" } | null;

/** Left/Right previous and next (wrapping), +/- zoom, 0 fit, 1 actual size, Esc closes. */
export function viewerKey(key: string, index: number, count: number, zoom: number): ViewerAction {
	switch (key) {
		case "ArrowLeft":
			return count > 1 ? { kind: "index", index: (index - 1 + count) % count } : null;
		case "ArrowRight":
			return count > 1 ? { kind: "index", index: (index + 1) % count } : null;
		case "+":
		case "=":
			return { kind: "zoom", zoom: zoomStep(zoom, 1, 0.25, 4) };
		case "-":
			return { kind: "zoom", zoom: zoomStep(zoom, -1, 0.25, 4) };
		case "0":
			return { kind: "fit", fit: "contain" };
		case "1":
			return { kind: "fit", fit: "actual" };
		case "Escape":
			return { kind: "close" };
		default:
			return null;
	}
}

/** What a key on the media player asks for. */
export type MediaAction = { kind: "toggle" } | { kind: "seek"; by: number } | { kind: "mute" } | { kind: "captions" } | { kind: "fullscreen" } | null;

/** Space or K play/pause; J/L back and forward 10s; Left/Right 5s; M mute; C captions; F fullscreen. */
export function mediaKey(key: string): MediaAction {
	switch (key.length === 1 ? key.toLowerCase() : key) {
		case " ":
		case "k":
			return { kind: "toggle" };
		case "j":
			return { kind: "seek", by: -10 };
		case "l":
			return { kind: "seek", by: 10 };
		case "ArrowLeft":
			return { kind: "seek", by: -5 };
		case "ArrowRight":
			return { kind: "seek", by: 5 };
		case "m":
			return { kind: "mute" };
		case "c":
			return { kind: "captions" };
		case "f":
			return { kind: "fullscreen" };
		default:
			return null;
	}
}

/** Seconds as "m:ss", or "h:mm:ss" past an hour. */
export function clock(seconds: number): string {
	const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
	const h = Math.floor(s / 3600);
	const m = Math.floor((s % 3600) / 60);
	const ss = String(s % 60).padStart(2, "0");
	return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
