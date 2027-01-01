/**
 * What a custom playground (an example's `index.html`, run in the locked sandbox) may tell the page, and how that is
 * kept. Pure, so it is unit-tested. The page sends, with `parent.postMessage(msg, "*")`:
 *
 *   { type: "yard:measure", name: "fps", value: 60, unit?: "fps" }   a figure, shown under Live in the inspector
 *   { type: "yard:log", text: "converged after 40 steps" }            a line in the inspector's log
 *
 * A message counts only when it comes from the example's own frame (its window, and the sandbox's opaque origin
 * "null"), and when it is small: at most `MESSAGE_MAX_BYTES` as JSON, a name of `NAME_MAX`, a unit of `UNIT_MAX`, a
 * log line of `LOG_TEXT_MAX`. At most `MAX_MEASURES` names are kept (a new name past that is dropped) and the last
 * `MAX_LOGS` lines.
 */

export const MESSAGE_MAX_BYTES = 4096;
export const NAME_MAX = 60;
export const UNIT_MAX = 16;
export const LOG_TEXT_MAX = 2000;
export const MAX_MEASURES = 40;
export const MAX_LOGS = 200;

export type PlaygroundMessage =
	| { type: "yard:measure"; name: string; value: number | string; unit?: string }
	| { type: "yard:log"; text: string };

export interface Measure {
	name: string;
	value: number | string;
	unit?: string;
	/** Which side sent it, when variants run side by side. */
	variant?: string;
}

export interface PlaygroundState {
	measures: Measure[];
	logs: { text: string; variant?: string }[];
	/** Messages turned away (too big, wrong shape). */
	dropped: number;
}

export const EMPTY_PLAYGROUND: PlaygroundState = { measures: [], logs: [], dropped: 0 };

/** A message from the frame's own window, in the sandbox (origin "null"); anything else is not the playground. */
export function fromFrame(event: { source: unknown; origin: string }, frame: unknown): boolean {
	return !!frame && event.source === frame && event.origin === "null";
}

const clean = (s: string): string => s.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim();

/** The message, if it is one of the two the contract allows and within its limits; else null. */
export function readPlaygroundMessage(data: unknown): PlaygroundMessage | null {
	if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
	let size: number;
	try {
		size = new TextEncoder().encode(JSON.stringify(data)).length;
	} catch {
		return null;
	}
	if (size > MESSAGE_MAX_BYTES) return null;
	const m = data as Record<string, unknown>;
	if (m.type === "yard:measure") {
		if (typeof m.name !== "string") return null;
		const name = clean(m.name);
		if (!name || name.length > NAME_MAX) return null;
		let value: number | string;
		if (typeof m.value === "number") {
			if (!Number.isFinite(m.value)) return null;
			value = m.value;
		} else if (typeof m.value === "string") {
			value = clean(m.value);
			if (value.length > NAME_MAX * 2) return null;
		} else return null;
		if (m.unit !== undefined && typeof m.unit !== "string") return null;
		const unit = typeof m.unit === "string" ? clean(m.unit) : "";
		if (unit.length > UNIT_MAX) return null;
		return { type: "yard:measure", name, value, ...(unit ? { unit } : {}) };
	}
	if (m.type === "yard:log") {
		if (typeof m.text !== "string") return null;
		const text = m.text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");
		if (!text.trim() || text.length > LOG_TEXT_MAX) return null;
		return { type: "yard:log", text };
	}
	return null;
}

/** Whether data is meant for the playground contract at all (a `yard:` type), so a bad one is counted as dropped. */
export const looksLikePlayground = (data: unknown): boolean =>
	typeof data === "object" && data !== null && typeof (data as { type?: unknown }).type === "string" && (data as { type: string }).type.startsWith("yard:");

/** The state after one message from the page (a figure replaces the one of the same name and side). */
export function applyPlaygroundMessage(state: PlaygroundState, data: unknown, variant?: string): PlaygroundState {
	const msg = readPlaygroundMessage(data);
	if (!msg) return looksLikePlayground(data) ? { ...state, dropped: state.dropped + 1 } : state;
	if (msg.type === "yard:log") {
		const logs = [...state.logs, { text: msg.text, ...(variant ? { variant } : {}) }];
		return { ...state, logs: logs.length > MAX_LOGS ? logs.slice(logs.length - MAX_LOGS) : logs };
	}
	const measure: Measure = { name: msg.name, value: msg.value, ...(msg.unit ? { unit: msg.unit } : {}), ...(variant ? { variant } : {}) };
	const at = state.measures.findIndex((x) => x.name === msg.name && x.variant === variant);
	if (at >= 0) return { ...state, measures: state.measures.map((x, i) => (i === at ? measure : x)) };
	if (state.measures.length >= MAX_MEASURES) return { ...state, dropped: state.dropped + 1 };
	return { ...state, measures: [...state.measures, measure] };
}

/** A figure as the inspector shows it: `60 fps`, `0.0042 s`. */
export function measureText(m: Pick<Measure, "value" | "unit">): string {
	const v = typeof m.value === "number" ? (Number.isInteger(m.value) ? m.value.toLocaleString("en") : Number(m.value.toPrecision(4)).toString()) : m.value;
	return m.unit ? `${v} ${m.unit}` : v;
}
