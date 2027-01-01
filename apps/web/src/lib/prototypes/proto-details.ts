/**
 * What the prototype's object page (A45, round-3 `files-open`) shows around its player, worked out from the round and
 * the bundle's files: the kind filter's counts, the "In this round" filmstrip, the stage's badges and the Details
 * inspector (Inside, Size, Edited). Pure: the page reads the manifest and the tree, these only count.
 */
import type { ClipKind, ProtoClip, ProtoRound, ProtoTrack } from "@yard/shared/objects";
import { formatBytes } from "@yard/shared";
import type { RawTreeEntry } from "#lib/objects/raw.svelte.ts";

export type KindFilter = "all" | ClipKind;

/** A clip's name: its own, or its file's. */
export function clipName(clip: Pick<ProtoClip, "name" | "src">): string {
	return clip.name ?? clip.src.split("/").at(-1) ?? clip.src;
}

/** Every clip of a round, on any track, in time order (screens before recordings that start with them). */
export function roundClips(round: ProtoRound | null): ProtoClip[] {
	if (!round) return [];
	const order = (t: ProtoTrack) => (t.kind === "screen" ? 0 : 1);
	return round.tracks
		.toSorted((a, b) => order(a) - order(b))
		.flatMap((t) => t.clips)
		.toSorted((a, b) => a.startMs - b.startMs);
}

export type KindCounts = Record<KindFilter, number>;

export function kindCounts(clips: readonly Pick<ProtoClip, "kind">[]): KindCounts {
	const out: KindCounts = { all: clips.length, html: 0, image: 0, video: 0, audio: 0 };
	for (const c of clips) out[c.kind] += 1;
	return out;
}

const KIND_LABEL: Record<KindFilter, string> = { all: "All", html: "HTML", image: "Image", video: "Video", audio: "Audio" };

/** The Segmented's items: "All 9", "HTML 5", then the kinds the round has (all of them, so the row does not jump). */
export function kindItems(counts: KindCounts): { value: KindFilter; label: string }[] {
	return (Object.keys(KIND_LABEL) as KindFilter[]).map((k) => ({ value: k, label: counts[k] ? `${KIND_LABEL[k]} ${counts[k]}` : KIND_LABEL[k] }));
}

export function filterClips<T extends Pick<ProtoClip, "kind">>(clips: readonly T[], kind: KindFilter): T[] {
	return kind === "all" ? [...clips] : clips.filter((c) => c.kind === kind);
}

const NOUN: Record<ClipKind, [string, string]> = { html: ["HTML screen", "HTML screens"], image: ["image", "images"], video: ["video", "videos"], audio: ["recording", "recordings"] };

/** "5 HTML screens and an image": what the filmstrip holds. */
export function roundSummary(counts: KindCounts): string {
	const parts = (["html", "image", "video", "audio"] as ClipKind[])
		.filter((k) => counts[k] > 0)
		.map((k) => (counts[k] === 1 ? `${k === "image" || k === "audio" ? "an" : "a"} ${NOUN[k][0]}` : `${counts[k]} ${NOUN[k][1]}`));
	if (parts.length === 0) return "Nothing in this round yet";
	if (parts.length === 1) return parts[0]!;
	return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/** "round-1/ 5 · title-card.png · recording.mp4": the round's files, a folder by its count, a loose file by its name. */
export function insideText(clips: readonly Pick<ProtoClip, "src">[]): string {
	const out = new Map<string, number>();
	for (const c of clips) {
		const slash = c.src.indexOf("/");
		const key = slash > 0 ? `${c.src.slice(0, slash)}/` : c.src;
		out.set(key, (out.get(key) ?? 0) + 1);
	}
	return [...out].map(([k, n]) => (k.endsWith("/") ? `${k} ${n}` : k)).join(" · ") || "Nothing yet";
}

/** The folder most of the round's screens are in ("round-1/"), for the filmstrip's head. */
export function screensFolder(clips: readonly Pick<ProtoClip, "src">[]): string | null {
	const dirs = clips.map((c) => (c.src.includes("/") ? `${c.src.slice(0, c.src.lastIndexOf("/"))}/` : null));
	const first = dirs[0] ?? null;
	return first && dirs.every((d) => d === first) ? first : null;
}

/** The stage's badges: the recordings playing with the screen, then "Step 3 of 5 · record.html". */
export function stageBadges(screen: ProtoClip | null, screens: readonly ProtoClip[], playing: readonly { clip: ProtoClip }[]): string[] {
	const out = playing.filter((p) => p.clip.kind === "video").map((p) => clipName(p.clip));
	const i = screen ? screens.findIndex((s) => s.id === screen.id) : -1;
	if (screen && i >= 0) out.push(screens.length > 1 ? `Step ${i + 1} of ${screens.length} · ${clipName(screen)}` : clipName(screen));
	return out;
}

const SIZE_GROUP: [RegExp, string][] = [
	[/\.html?$/i, "HTML"],
	[/\.(png|jpe?g|gif|webp|svg|avif)$/i, "images"],
	[/\.(mp4|webm|mov|m4v)$/i, "video"],
	[/\.(mp3|wav|m4a|ogg|aac|flac)$/i, "audio"],
];

export interface BundleSize {
	files: number;
	bytes: number;
	/** "HTML 40.1 KB · images 2.1 MB · video 18.0 MB", biggest first. */
	breakdown: string;
	/** The newest file's time, in ms. */
	editedMs: number | null;
}

/** What the bundle's tree adds up to: its files (not its `.meta`), their size by kind and when one last changed. */
export function bundleSize(entries: readonly RawTreeEntry[]): BundleSize {
	const files = entries.filter((e) => !e.dir && !e.path.startsWith(".meta/"));
	const by = new Map<string, number>();
	let bytes = 0;
	let editedMs: number | null = null;
	for (const f of files) {
		bytes += f.size;
		const group = SIZE_GROUP.find(([re]) => re.test(f.path))?.[1] ?? "other";
		by.set(group, (by.get(group) ?? 0) + f.size);
		if (f.mtimeMs !== undefined && (editedMs === null || f.mtimeMs > editedMs)) editedMs = f.mtimeMs;
	}
	const breakdown = [...by].toSorted((a, b) => b[1] - a[1]).map(([g, n]) => `${g} ${formatBytes(n)}`).join(" · ");
	return { files: files.length, bytes, breakdown, editedMs };
}

/** "Prototype · round 1 of 2 · 9 files · by Ingrid Aas". */
export function protoSubtitle(round: number | null, rounds: number, files: number | null, by: string | null): string {
	const parts = ["Prototype"];
	if (round !== null) parts.push(rounds > 1 ? `round ${round} of ${rounds}` : `round ${round}`);
	if (files !== null) parts.push(`${files} ${files === 1 ? "file" : "files"}`);
	if (by) parts.push(`by ${by}`);
	return parts.join(" · ");
}
