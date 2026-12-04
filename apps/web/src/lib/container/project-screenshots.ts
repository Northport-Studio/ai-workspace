/*
 * The pictures a project's page shows under Screenshots: what its agent and "Take a screenshot" saved in
 * `.yard/screenshots/`, then the pictures in its `uploads/` (where they went before). Plain logic, tested on its own.
 *
 * `screenshotSets` sorts them into sets by what they show, read from their names (the convention the agent is told,
 * docs/public/features/projects-and-specs.md → Screenshots):
 *   - `bulk-bar-before.png` and `bulk-bar-after.png` are one set, a before and an after (`today` counts as before:
 *     a prototype's capture of the page as it is);
 *   - `bulk-bar-v2.png`, `bulk-bar-round-3.png` or `bulk-bar-20261018-101500.png` are later versions of `bulk-bar.png`,
 *     and so is `round-2/bulk-bar.png`;
 *   - a folder (`.yard/screenshots/billing/`) groups its pictures under its name.
 * A name with nothing but a generic word and a time (`screenshot-20261018-101500.png`, what "Take a screenshot"
 * saves) stays a picture of its own: two of those need not show the same thing.
 */
import { SCREENSHOTS_DIR } from "@yard/shared";
import { previewKind } from "#lib/files/preview-kind.ts";

const DIRS = [`${SCREENSHOTS_DIR}/`, "uploads/"];

/** The pictures among a project's files (paths relative to its directory): `.yard/screenshots/` first, each folder newest name first. */
export function projectScreenshots(paths: readonly string[]): string[] {
	return DIRS.flatMap((dir) =>
		paths
			.filter((path) => path.startsWith(dir) && previewKind(path) === "image")
			.sort()
			.reverse(),
	);
}

/** One picture of a set: where it is, and what its name says about it. */
export interface Shot {
	path: string;
	/** `before` for the state before the change; `after` for the result, also when the name says neither. */
	side: "before" | "after";
	/** 1 for a name without a version; the number of `v2`, `round-3`; a time (`20261018101500`) for a dated name. */
	version: number;
	/** How it is named to a person in the set: "Before", "After · v2", "18 Oct, 10:15". */
	label: string;
}

/** Pictures of one subject: the latest of each side shows, the earlier ones are its history. */
export interface ScreenshotSet {
	key: string;
	/** What the pictures show, from their names and folder: "Bulk bar phone", "Billing / Invoice list". */
	title: string;
	/** From `uploads/`: pictures people attached, not ones the agent took. */
	attached: boolean;
	/** Before the change, newest first. */
	before: Shot[];
	/** The result (or the only state), newest first. */
	after: Shot[];
}

const BEFORE = new Set(["before", "today", "baseline"]);
const AFTER = new Set(["after"]);
/** Words that say nothing about what a picture shows: on their own they never join pictures into a set. */
const GENERIC = new Set(["screenshot", "screenshots", "screen", "shot", "capture", "image", "picture", "img", "snap"]);
const VERSION_WORD = /^(?:v|ver|version|round|r|iteration|iter|take)$/;
const VERSION_JOINED = /^(?:v|ver|version|round|r|iteration|iter|take)(\d{1,4})$/;
const DATE = /^(?:19|20)\d{6}$/;
const TIME = /^\d{4}(?:\d{2})?$/;

interface Parsed {
	subject: string[];
	side: "before" | "after" | null;
	version: number | null;
	stamp: string | null;
}

/** What a picture's base name (no folder, no extension) says: its subject words, its side, its version or time. */
function parseName(base: string): Parsed {
	const words = base
		.toLowerCase()
		.split(/[-_.\s]+/)
		.filter(Boolean);
	const subject: string[] = [];
	let side: Parsed["side"] = null;
	let version: number | null = null;
	let stamp: string | null = null;
	for (let i = 0; i < words.length; i++) {
		const word = words[i]!;
		const joined = VERSION_JOINED.exec(word);
		if (BEFORE.has(word)) side = "before";
		else if (AFTER.has(word)) side = "after";
		else if (joined) version = Number(joined[1]);
		else if (VERSION_WORD.test(word) && /^\d{1,4}$/.test(words[i + 1] ?? "")) version = Number(words[++i]);
		else if (DATE.test(word)) {
			stamp = word;
			if (TIME.test(words[i + 1] ?? "")) stamp += words[++i]!.padEnd(6, "0");
			else stamp += "000000";
		} else subject.push(word);
	}
	return { subject, side, version, stamp };
}

/** "20261018101500" → "18 Oct, 10:15". */
function stampLabel(stamp: string): string {
	const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
	const month = months[Number(stamp.slice(4, 6)) - 1] ?? stamp.slice(4, 6);
	const time = stamp.slice(8, 12);
	return `${Number(stamp.slice(6, 8))} ${month}${time === "0000" ? "" : `, ${time.slice(0, 2)}:${time.slice(2)}`}`;
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The pictures (as `projectScreenshots` lists them) sorted into sets by subject: the agent's first, then the attached ones. */
export function screenshotSets(paths: readonly string[]): ScreenshotSet[] {
	const sets = new Map<string, ScreenshotSet & { generic: string | null }>();
	for (const path of paths) {
		const dir = DIRS.find((d) => path.startsWith(d));
		if (!dir) continue;
		const rest = path.slice(dir.length);
		const parts = rest.split("/");
		const file = parts.pop()!;
		const base = file.replace(/\.[^.]+$/, "");
		const parsed = parseName(base);
		// A folder named for a version (`round-2/`) or a side (`before/`) says that of the pictures in it; any other folder groups them.
		const folders: string[] = [];
		for (const folder of parts) {
			const named = parseName(folder);
			if (named.subject.length === 0 && (named.version !== null || named.side)) {
				parsed.version ??= named.version;
				parsed.side ??= named.side;
			} else folders.push(folder);
		}
		const meaningful = parsed.subject.filter((word) => !GENERIC.has(word));
		// Nothing but a generic word and a time: a picture of its own, never joined with another.
		const generic = meaningful.length === 0 && !parsed.side && parsed.version === null ? (parsed.stamp ?? base) : null;
		const subject = parsed.subject.length > 0 ? parsed.subject : parsed.side ? ["page"] : [base.toLowerCase()];
		const key = `${dir}${folders.join("/")}${folders.length ? "/" : ""}${generic ? `\0${file}` : subject.join("-")}`;
		const words = generic ? (parsed.stamp ? `${capital(parsed.subject.join(" ") || "screenshot")} ${stampLabel(parsed.stamp)}` : base) : capital(subject.join(" "));
		const title = [...folders.map((folder) => capital(folder.replace(/[-_]+/g, " "))), words].join(" / ");
		let set = sets.get(key);
		if (!set) {
			set = { key, title, attached: dir === "uploads/", before: [], after: [], generic };
			sets.set(key, set);
		}
		const side = parsed.side ?? "after";
		const version = parsed.version ?? (parsed.stamp ? Number(parsed.stamp) : 1);
		(side === "before" ? set.before : set.after).push({ path, side, version, label: "" });
	}
	const out = [...sets.values()];
	for (const set of out) {
		for (const list of [set.before, set.after]) {
			list.sort((a, b) => b.version - a.version || b.path.localeCompare(a.path));
			const many = list.length > 1;
			for (const shot of list) {
				const sideName = set.before.length > 0 ? (shot.side === "before" ? "Before" : "After") : "";
				const when = !many && !set.generic ? "" : shot.version > 1e9 ? stampLabel(String(shot.version)) : `v${shot.version}`;
				shot.label = [sideName, set.generic ? "" : when].filter(Boolean).join(" · ") || set.title;
			}
		}
	}
	// The agent's before the attached; in each, before-and-after pairs first, then sets with versions, then single
	// pictures by title, and the generic dated ones last, newest first.
	const rank = (set: ScreenshotSet & { generic: string | null }) => (set.generic ? 3 : set.before.length && set.after.length ? 0 : set.before.length + set.after.length > 1 ? 1 : 2);
	out.sort((a, b) => Number(a.attached) - Number(b.attached) || rank(a) - rank(b) || (a.generic && b.generic ? b.generic.localeCompare(a.generic) : a.title.localeCompare(b.title, undefined, { numeric: true })));
	return out.map(({ generic: _generic, ...set }) => set);
}

/** Every picture of a set, as it is stepped through: the result first (newest first), then what was before. */
export function setShots(set: ScreenshotSet): Shot[] {
	return [...set.after, ...set.before];
}

/** The two pictures a set compares at first: the latest before with the latest after, else the two latest versions (older left). */
export function comparePair(set: ScreenshotSet): [Shot, Shot] | null {
	if (set.before[0] && set.after[0]) return [set.before[0], set.after[0]];
	const list = set.after.length > 1 ? set.after : set.before;
	return list.length > 1 ? [list[1]!, list[0]!] : null;
}
