/**
 * The part of a long chat the feed draws: the messages around what is in view, with room standing in for the rest
 * above and below. A message drawn once has its height measured; one never drawn counts as the average of those that were.
 * The feed keeps the window by message ids (`FeedWindow`), so messages put in above or added below do not move it.
 */

/** The gap between the feed's messages (`gap-[11px]`). */
export const GAP = 11;
/** A chat this short is drawn whole. */
export const SMALL = 80;
/** How many messages are drawn past what is in view, either way. */
export const OVERSCAN = 10;
/** A chat opens on this many of its newest messages, until it knows what fits. */
export const FIRST = 30;
/** What a message never drawn counts as, before any has been measured. */
const GUESS = 120;

/** The messages drawn, by id: from `from` to `to`, or to the end while `to` is null (new messages join it). */
export interface FeedWindow {
	from: string;
	to: string | null;
}

/** The messages drawn, as indexes: `start` included, `end` not. No window yet, or one whose messages are gone, is the newest ones. */
export function spanOf(ids: readonly string[], window: FeedWindow | null): { start: number; end: number } {
	const count = ids.length;
	if (count <= SMALL) return { start: 0, end: count };
	const start = window ? ids.indexOf(window.from) : -1;
	const end = window?.to ? ids.indexOf(window.to) + 1 : count;
	if (start < 0 || end <= start) return { start: Math.max(0, count - FIRST), end: count };
	return { start, end };
}

/** The window of `start` to `end` (indexes), as ids. */
export function windowOf(ids: readonly string[], start: number, end: number): FeedWindow {
	return { from: ids[Math.max(0, start)]!, to: end >= ids.length ? null : ids[end - 1]! };
}

/** What a message not drawn yet counts as: the average of those measured. */
export function estimateOf(heights: ReadonlyMap<string, number>): number {
	let sum = 0;
	let count = 0;
	for (const height of heights.values()) {
		if (height <= 0) continue;
		sum += height;
		count++;
	}
	return count ? Math.round(sum / count) : GUESS;
}

/** A message's height, measured or estimated; 0 for one drawn as nothing (it takes no gap either). */
const heightOf = (id: string, heights: ReadonlyMap<string, number>, estimate: number) => heights.get(id) ?? estimate;

/**
 * The room the messages `ids` take in the feed, the gaps between them included but not the one after the last: what
 * stands in for them, which the feed's own gap then follows.
 */
export function roomOf(ids: readonly string[], heights: ReadonlyMap<string, number>, estimate: number): number {
	let room = 0;
	for (const id of ids) {
		const height = heightOf(id, heights, estimate);
		if (height > 0) room += height + GAP;
	}
	return Math.max(0, room - GAP);
}

/** The index of the message `offset` pixels below the top of message `from`, measured as `roomOf` does; the last one past the end. */
export function indexAt(ids: readonly string[], from: number, offset: number, heights: ReadonlyMap<string, number>, estimate: number): number {
	let at = 0;
	for (let i = Math.max(0, from); i < ids.length; i++) {
		const height = heightOf(ids[i]!, heights, estimate);
		if (height <= 0) continue;
		at += height + GAP;
		if (at > offset) return i;
	}
	return Math.max(0, ids.length - 1);
}

/**
 * The window to draw once messages `first` to `last` (indexes, included) are in view, or null while the one drawn
 * still does: it moves only once what is in view comes near one of its ends, or is far from it, so scrolling a little
 * draws nothing new.
 */
export function follow(count: number, span: { start: number; end: number }, first: number, last: number, overscan = OVERSCAN): { start: number; end: number } | null {
	const near = Math.floor(overscan / 2);
	const far = overscan * 2;
	const above = first - span.start;
	const below = span.end - 1 - last;
	const start = above < near || above > far ? Math.max(0, first - overscan) : span.start;
	const end = below < near || below > far ? Math.min(count, last + 1 + overscan) : span.end;
	return start === span.start && end === span.end ? null : { start, end };
}
