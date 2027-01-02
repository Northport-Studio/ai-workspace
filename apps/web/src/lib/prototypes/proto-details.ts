/**
 * What a prototype's Details say, worked out from its round and its files (Inside, Size, Edited). Pure: the page reads
 * the manifest and the tree, these only count.
 */
import { formatBytes } from "@yard/shared";
import type { ProtoClip } from "@yard/shared/objects";
import type { RawTreeEntry } from "#lib/objects/raw.svelte.ts";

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
