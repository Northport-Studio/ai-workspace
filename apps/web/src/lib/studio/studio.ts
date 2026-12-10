/**
 * Studio, pure: reading the `studio.*` entities as rows, the Showcase setting, which footage shows an old build
 * (and which outputs that sends to Needs a look), templates from videos, and the ✦ Suggestions. The page state
 * (`studio.svelte.ts`) fetches and writes; this shapes.
 */
import type { StoredEntity } from "@yard/shared/contract";

export type StudioTab = "pipeline" | "videos" | "templates" | "library" | "brief";
export const STUDIO_TABS: { value: StudioTab; label: string }[] = [
	{ value: "pipeline", label: "Pipeline" },
	{ value: "videos", label: "Videos" },
	{ value: "templates", label: "Templates" },
	{ value: "library", label: "Library" },
	{ value: "brief", label: "Design brief" },
];
export const isStudioTab = (value: string | null): value is StudioTab => STUDIO_TABS.some((tab) => tab.value === value);

/** The line under the Studio's head, per tab (the Library's by its filter). */
export const STUDIO_LINES: Record<StudioTab | "voice", string> = {
	pipeline: "Lives in studio/ on the workspace, not in a project. Projects come and go; videos, assets and the brief stay.",
	videos: "One master per video. Every format is made from it and follows each change, unless you adjust one by hand.",
	templates: "A template is a finished video's shape: its sections, pacing, music, graphics and voice. Not its footage.",
	library: "Every clip remembers where it came from: build, commit, project and how it was captured.",
	voice: "Phrases are cut from your finished voice-overs. Reuse one instead of recording it again.",
	brief: "How your videos look and sound. The Studio agent follows it for every video.",
};

export type LibraryFilter = "all" | "clips" | "music" | "graphics" | "voice";

/** What a Library item is: footage, a music track or a graphic (a title card, a lower third). */
export type AssetKind = "clip" | "music" | "graphic";
/** By its `music` or `graphic(s)` tag, else by its file: audio is music, a still image a graphic, the rest footage. */
export function assetKindOf(tags: string[], file: string | null | undefined): AssetKind {
	if (tags.includes("music")) return "music";
	if (tags.includes("graphic") || tags.includes("graphics")) return "graphic";
	if (/\.(mp3|wav|ogg|flac|m4a|aac)$/i.test(file ?? "")) return "music";
	return mediaOf(file) === "image" ? "graphic" : "clip";
}
/** The Library filter an asset shows under. */
export const FILTER_OF: Record<AssetKind, LibraryFilter> = { clip: "clips", music: "music", graphic: "graphics" };
export type VideoTab = "plan" | "outputs";

/** A poster's tint, steady per id: the hue of the tile drawn when a clip has no picture of its own. */
export function tintOf(id: string): number {
	let h = 0;
	for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360;
	return h;
}

/** What a file shows as: a picture, a video, or neither (a tinted tile then). */
export const mediaOf = (path: string | null | undefined): "image" | "video" | null => (!path ? null : /\.(png|jpe?g|gif|webp|avif|svg)$/i.test(path) ? "image" : /\.(mp4|webm|mov|m4v)$/i.test(path) ? "video" : null);

/** `0:08`, `1:30` → seconds; null when it is not a length. */
export function secondsOf(length: string | null | undefined): number | null {
	const m = /^(\d+):(\d{2})$/.exec(length?.trim() ?? "");
	return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
export const lengthText = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;

export interface Section {
	name: string;
	/** Its length in seconds, when the heading gives one (`## Hook (0:03)`). */
	seconds: number | null;
	/** The lines under it. */
	body: string;
}
/** A plan's or a template's sections: its `##` headings, each with its length and what is under it. */
export function sectionsOf(markdown: string): Section[] {
	const out: Section[] = [];
	for (const line of markdown.split("\n")) {
		const head = /^##\s+(.+?)\s*(?:\((\d+:\d{2})\))?\s*$/.exec(line);
		if (head) out.push({ name: head[1]!, seconds: secondsOf(head[2]), body: "" });
		else if (out.length) out[out.length - 1]!.body = `${out[out.length - 1]!.body}\n${line}`.trim();
	}
	return out;
}
/** The sum of the sections' lengths, or null when none has one. */
export function totalOf(sections: Section[]): number | null {
	const known = sections.map((s) => s.seconds).filter((s): s is number => s !== null);
	return known.length ? known.reduce((a, b) => a + b, 0) : null;
}

// ── The design brief ─────────────────────────────────────────────────

export interface Swatch {
	name: string;
	hex: string;
	use: string;
}
export interface BriefPart {
	title: string;
	/** Colour: its swatches (`- Night #0D1B2A background`). */
	swatches: Swatch[];
	/** Tone: its words (`- Moody`), and its Do / Don't lines. */
	words: string[];
	dos: string[];
	donts: string[];
	/** The rest of what is under the heading. */
	text: string;
}
/** The brief's `##` sections, with colours as swatches and a tone's words and do's and don'ts picked out. */
export function briefParts(markdown: string): BriefPart[] {
	const parts: BriefPart[] = [];
	for (const line of markdown.split("\n")) {
		const head = /^##\s+(.+?)\s*$/.exec(line);
		if (head) {
			parts.push({ title: head[1]!, swatches: [], words: [], dos: [], donts: [], text: "" });
			continue;
		}
		const part = parts[parts.length - 1];
		if (!part) continue;
		const swatch = /^[-*]\s+(.+?)\s+(#[0-9a-f]{6}|#[0-9a-f]{3})\b\s*(.*)$/i.exec(line);
		const dos = /^(do|don'?t):\s*(.+)$/i.exec(line.replace(/^[-*]\s+/, ""));
		const word = /^[-*]\s+(\S[^,.]{0,24})$/.exec(line);
		if (swatch) part.swatches.push({ name: swatch[1]!, hex: swatch[2]!, use: swatch[3]!.replace(/^[·:—-]\s*/, "") });
		else if (dos) (dos[1]!.toLowerCase() === "do" ? part.dos : part.donts).push(dos[2]!);
		else if (word && /tone|mood|voice/i.test(part.title)) part.words.push(word[1]!);
		else part.text = `${part.text}\n${line}`.trim();
	}
	return parts;
}

/** What `@Studio` offers in chat, to link to a project: the Library's clips and phrases, templates and videos. */
export const STUDIO_ASSET_KINDS = ["studio.clip", "studio.phrase", "studio.template", "studio.video"] as const;

export type ShowcaseLevel = "off" | "notable" | "everything";
/** The org's Showcase setting (mod kv `showcase`, scope org). */
export interface ShowcaseSetting {
	level: ShowcaseLevel;
	/** Draft a devlog on each tag. */
	devlog: boolean;
	/** Capture a clip when flagging. */
	clip: boolean;
	/** A weekly digest of what was flagged. */
	digest: boolean;
}
export const DEFAULT_SHOWCASE: ShowcaseSetting = { level: "notable", devlog: false, clip: true, digest: false };
export const SHOWCASE_LEVELS: { value: ShowcaseLevel; label: string; about: string }[] = [
	{ value: "off", label: "Off", about: "Projects never flag work" },
	{ value: "notable", label: "Notable only", about: "New features, striking visuals and releases" },
	{ value: "everything", label: "Everything", about: "Anything a player might like to see" },
];

/** The setting as kept, with anything missing or wrong read as the default. */
export function showcaseSetting(value: unknown): ShowcaseSetting {
	const v = value && typeof value === "object" ? (value as Partial<ShowcaseSetting>) : {};
	const level = SHOWCASE_LEVELS.some((l) => l.value === v.level) ? (v.level as ShowcaseLevel) : DEFAULT_SHOWCASE.level;
	return { level, devlog: typeof v.devlog === "boolean" ? v.devlog : DEFAULT_SHOWCASE.devlog, clip: typeof v.clip === "boolean" ? v.clip : DEFAULT_SHOWCASE.clip, digest: typeof v.digest === "boolean" ? v.digest : DEFAULT_SHOWCASE.digest };
}

// ── Reading entities ─────────────────────────────────────────────────

const data = <T>(entity: StoredEntity, type: string): T | undefined => entity.components[type]?.data as T | undefined;
export const titleOf = (e: StoredEntity): string => data<{ text: string }>(e, "Title")?.text ?? e.id;
export const textOf = (e: StoredEntity): string => data<{ markdown: string }>(e, "Text")?.markdown ?? "";
export const stateOf = (e: StoredEntity): string => data<{ state: string }>(e, "Status")?.state ?? "";
export const tagsOf = (e: StoredEntity): string[] => data<{ tags: string[] }>(e, "Tags")?.tags ?? [];
export const filesOf = (e: StoredEntity): string[] => data<{ paths: string[] }>(e, "Files")?.paths ?? [];
/** The value after `prefix:` among the tags (`project:p1` → `p1`). */
export const tagValue = (e: StoredEntity, prefix: string): string | null => tagsOf(e).find((t) => t.startsWith(`${prefix}:`))?.slice(prefix.length + 1) ?? null;

export interface SourceValue {
	project_id?: string;
	repo?: string;
	commit?: string;
	build?: string;
	captured_by?: string;
	recipe?: string;
	captured_at?: string;
}
export const sourceOf = (e: StoredEntity): SourceValue => data<SourceValue>(e, "Source") ?? {};

export interface ShowcaseRow {
	id: string;
	title: string;
	pitch: string;
	kind: string;
	state: string;
	clip: string | null;
	projectId: string | null;
	build: string | null;
	/** `0:08`, from its `length:` tag. */
	length: string | null;
	at: string;
}
export const showcaseRow = (e: StoredEntity): ShowcaseRow => ({
	id: e.id,
	title: titleOf(e),
	pitch: textOf(e),
	kind: tagValue(e, "kind") ?? "feature",
	state: stateOf(e) || "new",
	clip: filesOf(e)[0] ?? null,
	projectId: tagValue(e, "project") ?? sourceOf(e).project_id ?? null,
	build: sourceOf(e).build || null,
	length: tagValue(e, "length"),
	at: e.createdAt,
});

export const VIDEO_STATES: Record<string, { label: string; tone: "neutral" | "info" | "warn" | "ok" }> = {
	idea: { label: "Idea", tone: "neutral" },
	drafting: { label: "Drafting", tone: "info" },
	"needs review": { label: "Needs review", tone: "warn" },
	done: { label: "Published", tone: "ok" },
};
export const OUTPUT_STATES: Record<string, { label: string; tone: "neutral" | "info" | "warn" | "ok" }> = {
	follows: { label: "Follows master", tone: "ok" },
	adjusted: { label: "Adjusted", tone: "info" },
	"needs a look": { label: "Needs a look", tone: "warn" },
};

export interface OutputRow {
	id: string;
	title: string;
	format: string;
	state: string;
	reason: string;
	videoId: string | null;
	/** The cut everything else is made from (tag `master`). */
	master: boolean;
	/** Where it sits on the Outputs view: `Reels`, `Store page` (tag `family:`); by its format when it has none. */
	family: string;
	length: string | null;
	file: string | null;
	/** The clips it uses (tags `clip:<id>`); empty when it records none, and then a clip's Used in decides. */
	clips: string[];
}
const familyOf = (format: string): string => (format === "9:16" || format === "1:1" || format === "4:5" ? "Reels and shorts" : format === "16:9" ? "Wide" : "Other");
export const outputRow = (e: StoredEntity): OutputRow => {
	const format = tagValue(e, "format") ?? "";
	return {
		id: e.id,
		title: titleOf(e),
		format,
		state: stateOf(e) || "follows",
		reason: textOf(e),
		videoId: data<{ externalId: string }>(e, "Link")?.externalId ?? null,
		master: tagsOf(e).includes("master"),
		family: tagValue(e, "family") ?? familyOf(format),
		length: tagValue(e, "length"),
		file: filesOf(e)[0] ?? null,
		clips: tagsOf(e).filter((t) => t.startsWith("clip:")).map((t) => t.slice(5)),
	};
};
/** An output's thumbnail shape from its format: `9:16` → 9 / 16. */
export function aspectOf(format: string): number {
	const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(format);
	return m ? Number(m[1]) / Number(m[2]) : 16 / 9;
}

export interface VideoRow {
	id: string;
	title: string;
	state: string;
	plan: string;
	templateId: string | null;
	outputs: OutputRow[];
	/** How many of its outputs need a look. */
	needsLook: number;
	/** Its length: the master's, else the sum of its plan's sections. */
	length: string | null;
	/** The master's file, for its poster. */
	file: string | null;
	updatedAt: string;
}
export function videoRows(videos: StoredEntity[], outputs: StoredEntity[]): VideoRow[] {
	const rows = outputs.map(outputRow);
	return videos.map((v) => {
		const mine = rows.filter((o) => o.videoId === v.id);
		const master = mine.find((o) => o.master);
		const total = totalOf(sectionsOf(textOf(v)));
		return { id: v.id, title: titleOf(v), state: stateOf(v) || "idea", plan: textOf(v), templateId: tagValue(v, "template"), outputs: mine, needsLook: mine.filter((o) => o.state === "needs a look").length, length: master?.length ?? tagValue(v, "length") ?? (total ? lengthText(total) : null), file: master?.file ?? null, updatedAt: Object.values(v.components).reduce((a, c) => (c.updatedAt > a ? c.updatedAt : a), v.createdAt) };
	});
}

/** "2 need a look" / "1 needs a look". */
export const needsLookLabel = (n: number): string => `${n} ${n === 1 ? "needs" : "need"} a look`;

export interface PhraseRow {
	id: string;
	text: string;
	takes: string[];
	tags: string[];
	used: number;
	until: string | null;
	/** Past its end date (`today`, YYYY-MM-DD). */
	expired: boolean;
	length: string | null;
	/** Where it was cut from: `From Devlog #3`. */
	from: string;
}
export const phraseRow = (e: StoredEntity, today: string): PhraseRow => {
	const until = data<{ on: string }>(e, "Due")?.on ?? null;
	const tags = tagsOf(e).filter((t) => !t.startsWith("project:") && !t.startsWith("length:"));
	return { id: e.id, text: titleOf(e), takes: filesOf(e), tags, used: data<{ places: unknown[] }>(e, "UsedIn")?.places.length ?? 0, until, expired: !!until && until < today, length: tagValue(e, "length"), from: textOf(e) };
};

/** A take's name from its file: `studio/voice/wishlist-calm.wav` → `calm`. */
export const takeName = (path: string): string => path.split("/").pop()!.replace(/\.[a-z0-9]+$/i, "").split(/[-_]/).pop() || path;

/** The voice library's groups, by a phrase's first tag: "Calls to action", "Openers and sign-offs", … */
export function phraseGroups(phrases: PhraseRow[]): { name: string; phrases: PhraseRow[] }[] {
	const NAMES: Record<string, string> = { "call to action": "Calls to action", opener: "Openers and sign-offs", "sign-off": "Openers and sign-offs", launch: "Launches and news", name: "Names, said right" };
	const groups = new Map<string, PhraseRow[]>();
	for (const p of phrases) {
		const name = NAMES[p.tags[0] ?? ""] ?? (p.tags[0] ? p.tags[0][0]!.toUpperCase() + p.tags[0].slice(1) : "Other");
		groups.set(name, [...(groups.get(name) ?? []), p]);
	}
	return [...groups].map(([name, list]) => ({ name, phrases: list }));
}

// ── Builds and outdated footage ──────────────────────────────────────

/** A build's version as numbers: `v0.8.2` → [0, 8, 2]; null when it has none. */
export function versionOf(build: string | null | undefined): number[] | null {
	const match = /(\d+(?:\.\d+)*)/.exec(build ?? "");
	return match ? match[1]!.split(".").map(Number) : null;
}

/** Below zero when `a` is older than `b`; builds without a version compare equal. */
export function compareBuilds(a: string, b: string): number {
	const x = versionOf(a);
	const y = versionOf(b);
	if (!x || !y) return 0;
	for (let i = 0; i < Math.max(x.length, y.length); i++) {
		const d = (x[i] ?? 0) - (y[i] ?? 0);
		if (d) return d;
	}
	return 0;
}

/** The newest of these builds, or null. */
export function newestBuild(builds: (string | null | undefined)[]): string | null {
	let best: string | null = null;
	for (const b of builds) if (b && versionOf(b) && (!best || compareBuilds(b, best) > 0)) best = b;
	return best;
}

export interface ClipRow {
	id: string;
	title: string;
	file: string | null;
	source: SourceValue;
	tags: string[];
	/** Shows a build older than the newest. */
	outdated: boolean;
	/** The outputs and videos it is used in (`UsedIn` keys). */
	usedIn: string[];
	length: string | null;
	/** What its pitch or note says (`Text`). */
	note: string;
	capturedAt: string;
	/** Footage, music or a graphic. */
	asset: AssetKind;
}
export function clipRows(clips: StoredEntity[], newest: string | null): ClipRow[] {
	return clips.map((c) => {
		const source = sourceOf(c);
		return {
			id: c.id,
			title: titleOf(c),
			file: filesOf(c)[0] ?? null,
			source,
			tags: tagsOf(c).filter((t) => !t.startsWith("project:") && !t.startsWith("length:")),
			outdated: !!newest && !!source.build && compareBuilds(source.build, newest) < 0 && !tagsOf(c).includes(KEPT),
			usedIn: data<{ places: { key: string }[] }>(c, "UsedIn")?.places.map((p) => p.key) ?? [],
			length: tagValue(c, "length"),
			note: textOf(c),
			capturedAt: c.createdAt,
			asset: assetKindOf(tagsOf(c), filesOf(c)[0]),
		};
	});
}

/** The tag a clip gets when it is outdated: what changed since (`older than v0.9.0`). */
export const outdatedTag = (newest: string): string => `older than ${newest}`.slice(0, 60);
/** A clip someone chose to keep on its old build (Keep as is): it is not outdated any more. */
export const KEPT = "kept as is";

export interface OutdatedPlan {
	/** Clips to tag, with their tags after. */
	clips: { id: string; tags: string[] }[];
	/** Outputs of unpublished videos to set to Needs a look, with why. */
	outputs: { id: string; reason: string }[];
}

/**
 * What the outdated check changes: each outdated clip not yet tagged gets the tag; every output of an unpublished
 * video that uses one (the clip's `UsedIn` names the output, or its video) and does not need a look yet does, with a
 * reason. Published videos are left alone.
 */
export function outdatedPlan(clips: StoredEntity[], videos: StoredEntity[], outputs: StoredEntity[], newest: string | null): OutdatedPlan {
	if (!newest) return { clips: [], outputs: [] };
	const rows = clipRows(clips, newest).filter((c) => c.outdated);
	const tag = outdatedTag(newest);
	const published = new Set(videos.filter((v) => stateOf(v) === "done").map((v) => v.id));
	const plan: OutdatedPlan = { clips: [], outputs: [] };
	for (const clip of rows) {
		const entity = clips.find((c) => c.id === clip.id)!;
		if (!tagsOf(entity).includes(tag)) plan.clips.push({ id: clip.id, tags: [...tagsOf(entity), tag] });
	}
	for (const o of outputs.map(outputRow)) {
		if (!o.videoId || published.has(o.videoId) || o.state === "needs a look") continue;
		// An output that records its clips is flagged only by those; one that records none, by every clip its video uses.
		const clip = o.clips.length ? rows.find((c) => o.clips.includes(c.id)) : rows.find((c) => c.usedIn.includes(o.id) || c.usedIn.includes(o.videoId!));
		if (clip && !plan.outputs.some((p) => p.id === o.id)) plan.outputs.push({ id: o.id, reason: `“${clip.title}” is ${clip.source.build}; the newest build is ${newest}` });
	}
	return plan;
}

// ── Templates ────────────────────────────────────────────────────────

/**
 * A template's sections from a video's plan: its headings (with their lengths, music, graphics and voice lines),
 * without the footage: lines naming a clip or a file are left out.
 */
export function templateFromPlan(plan: string): string {
	const kept = plan.split("\n").filter((line) => !/studio\/clips\/|\.(mp4|mov|webm)\b/i.test(line));
	const text = kept.join("\n").trim();
	return text || "## Opening (0:05)\n\n## Body\n\n## Call to action (0:05)";
}

/** A new video's plan from a template: its sections, with a note to fill the footage. */
export const planFromTemplate = (title: string, sections: string): string => `${sections.trim()}\n\n_Made from the template “${title}”. Pick footage for each section from the Library._`;

// ── ✦ Suggestions ────────────────────────────────────────────────────

export interface Suggestion {
	id: string;
	label: string;
	/** What goes on the chat's composer. */
	prompt: string;
}

/** What the Studio agent could do next, from what the Studio holds; a few that always fit. */
export function suggestions(input: { showcase: ShowcaseRow[]; videos: VideoRow[]; clips: ClipRow[]; phrases: PhraseRow[] }): Suggestion[] {
	const out: Suggestion[] = [];
	const fresh = input.showcase.filter((s) => s.state === "new");
	if (fresh.length) out.push({ id: "reel", label: `Cut a short from ${fresh.length === 1 ? `“${fresh[0]!.title}”` : `the ${fresh.length} new Worth showing items`}`, prompt: `Make a 20-second vertical short from ${fresh.map((s) => `“${s.title}”`).join(", ")}. Use their clips, the design brief's graphics, and an outro from the voice library.` });
	const looking = input.videos.filter((v) => v.needsLook);
	if (looking.length) out.push({ id: "look", label: `Fix what needs a look in “${looking[0]!.title}”`, prompt: `In “${looking[0]!.title}”, ${needsLookLabel(looking[0]!.needsLook)}. Re-capture the outdated shots on the newest build and update those outputs.` });
	const old = input.clips.filter((c) => c.outdated);
	if (old.length) out.push({ id: "recapture", label: `Re-capture ${old.length} outdated ${old.length === 1 ? "clip" : "clips"}`, prompt: `Re-capture ${old.map((c) => `“${c.title}”`).join(", ")} on the newest build with their recipes, and add the new clips with studio.add-clip.` });
	const outro = input.phrases.find((p) => !p.expired && p.tags.includes("call to action"));
	out.push({ id: "devlog", label: "Draft this month's devlog", prompt: `Draft this month's devlog from the projects done since the last one: a script in studio/videos/<slug>/plan.md, with sections and lengths${outro ? `, ending on the phrase “${outro.text}”` : ""}.` });
	out.push({ id: "trailer", label: "Plan a 30-second trailer", prompt: "Plan a 30-second trailer: the hook in the first 3 seconds, three beats from the Library, and the end card from the design brief." });
	return out;
}
