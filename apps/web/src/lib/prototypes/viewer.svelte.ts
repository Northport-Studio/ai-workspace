/**
 * A prototype's page as a viewer (A45): the items of a round (its screens in their order, then its recordings), the
 * one looked at, and what the stage shows of it. The stage keeps the item before on screen until the next one's
 * picture is read and decoded, so changing item or round never shows an empty stage. `PrototypeOpen` finds the
 * prototype a page's address names and reads its manifest. Made by
 * `routes/(app)/[org]/[scope]/prototypes/[proto]/+page.svelte`.
 */
import { readProtoManifest, type ClipKind, type ProtoClip, type ProtoRound, type PrototypeManifestV2 } from "@yard/shared/objects";
import { formatBytes } from "@yard/shared";
import { errorText } from "#lib/format/nav.ts";
import { dataUrl, legacyDir, mimeOf, type ObjectFileDto, type ObjectSummaryDto, type PrototypeLibraryEntry, type PrototypesClient } from "./client.ts";
import { bundleKey } from "./prototypes-list.svelte.ts";
import { StageView } from "./stage-view.svelte.ts";

/** A clip's files, ready to show: an address for a picture or a recording, the text of a page. */
export interface ClipMedia {
	/** A picture, a video or a recording; for a page, its picture. */
	url: string | null;
	/** A page's HTML, shown in a sandboxed frame. */
	html: string | null;
	/** A page's picture at phone size. */
	phone: string | null;
	error: string | null;
}

/** Reads a clip's files. */
export interface MediaSource {
	load(clip: ProtoClip): Promise<ClipMedia>;
}

/** What the stage draws: one item, with everything it needs already read. */
export interface Shown {
	id: string;
	round: number;
	name: string;
	kind: "picture" | "page" | "video" | "audio" | "none";
	/** A picture or a recording. */
	url: string | null;
	/** A page's HTML. */
	html: string | null;
	/** Its own size, in pixels. */
	w: number;
	h: number;
	/** `none`: why there is nothing to see. */
	note: string | null;
}

/** The size a page is drawn at when it has no picture to go by, and at phone size. */
const PAGE = { w: 1280, h: 800 };
const PHONE = { w: 390, h: 844 };
/** How many of a round's files are read at a time. */
const READS = 3;

export const CLIP_ICON: Record<ClipKind, "file-code" | "image" | "video" | "audio-lines"> = { html: "file-code", image: "image", video: "video", audio: "audio-lines" };

/** An item's name: its own, or its file's. */
export function clipName(clip: Pick<ProtoClip, "name" | "src">): string {
	return clip.name ?? clip.src.split("/").at(-1) ?? clip.src;
}

/** The newest round, or the one numbered `n`. */
export function roundOf(m: PrototypeManifestV2, n: number | null): ProtoRound {
	const sorted = m.rounds.toSorted((a, b) => a.round - b.round);
	return (n === null ? undefined : sorted.find((r) => r.round === n)) ?? sorted.at(-1)!;
}

/** A round's screens, in their order. */
export function screensOf(round: ProtoRound): ProtoClip[] {
	return round.tracks.filter((t) => t.kind === "screen").flatMap((t) => t.clips).toSorted((a, b) => a.startMs - b.startMs);
}

/** Everything in a round, in the order it is looked through: the screens, then the videos and the other recordings. */
export function itemsOf(round: ProtoRound): ProtoClip[] {
	const rest = round.tracks.filter((t) => t.kind !== "screen").flatMap((t) => t.clips);
	const last = (c: ProtoClip) => (c.kind === "audio" ? 1 : 0);
	return [...screensOf(round), ...rest.toSorted((a, b) => last(a) - last(b) || a.startMs - b.startMs)];
}

/** A picture's own size, once it is decoded (so drawing it takes no time); an SVG without one gets a page's. */
async function decodedSize(url: string): Promise<{ w: number; h: number }> {
	const img = new Image();
	img.src = url;
	await img.decode();
	return img.naturalWidth > 0 && img.naturalHeight > 0 ? { w: img.naturalWidth, h: img.naturalHeight } : PAGE;
}

/** What a clip's files are kept by: the same item has other files in another round. */
const mediaKey = (clip: ProtoClip) => [clip.src, clip.image, clip.phone].join("\n");

export class ViewerState {
	/** Where the item sits on the stage. */
	readonly view = new StageView();
	manifest = $state.raw<PrototypeManifestV2 | null>(null);
	/** The round looked at; null: the newest. */
	roundNo = $state<number | null>(null);
	/** The item looked at; null: the round's first. */
	itemId = $state<string | null>(null);
	/** A page itself, running in its frame, instead of its picture. */
	live = $state(false);
	/** A page at phone size. */
	phone = $state(false);
	/** What is on the stage: the item looked at, or the one before it while that is read. */
	shown = $state.raw<Shown | null>(null);

	#media = $state.raw<Record<string, ClipMedia>>({});
	/** The stage is waiting for an item's files. */
	waiting = $state(false);
	#queue: ProtoClip[] = [];
	#asked = new Set<string>();
	#running = 0;
	#seq = 0;
	#gen = 0;

	constructor(
		private readonly source: () => MediaSource | null,
		private readonly sizeOf: (url: string) => Promise<{ w: number; h: number }> = decodedSize,
	) {}

	readonly round = $derived<ProtoRound | null>(this.manifest ? roundOf(this.manifest, this.roundNo) : null);
	readonly rounds = $derived((this.manifest?.rounds ?? []).map((r) => r.round).toSorted((a, b) => a - b));
	readonly items = $derived(this.round ? itemsOf(this.round) : []);
	readonly item = $derived(this.items.find((c) => c.id === this.itemId) ?? this.items[0] ?? null);
	readonly index = $derived(this.item ? this.items.indexOf(this.item) : -1);

	mediaOf(clip: ProtoClip): ClipMedia | undefined {
		return this.#media[mediaKey(clip)];
	}

	/** An item's small picture, when it has one. */
	thumb(clip: ProtoClip): string | null {
		return clip.kind === "html" || clip.kind === "image" ? (this.mediaOf(clip)?.url ?? null) : null;
	}

	/** Starts on a prototype: on `at`'s round and item when it has them. */
	open(manifest: PrototypeManifestV2, at: { round?: number | null; item?: string | null } = {}): void {
		this.#gen++;
		this.#seq++;
		this.manifest = manifest;
		this.#media = {};
		this.#asked.clear();
		this.shown = null;
		this.roundNo = at.round ?? null;
		this.itemId = at.item ?? null;
		this.#changed();
	}

	/** Another prototype is being read: this one is no longer shown. */
	clear(): void {
		this.#gen++;
		this.#seq++;
		this.#queue = [];
		this.#asked.clear();
		this.#media = {};
		this.manifest = null;
		this.shown = null;
		this.waiting = false;
	}

	/** The prototype changed on disk: the same round and item, read again behind what is on screen. */
	refresh(manifest: PrototypeManifestV2): void {
		// Looking at the newest round stays on that round when another one comes in.
		this.roundNo ??= this.round?.round ?? null;
		this.itemId ??= this.item?.id ?? null;
		this.#gen++;
		this.manifest = manifest;
		this.#asked.clear();
		this.#changed();
	}

	select(id: string): void {
		if (!this.items.some((c) => c.id === id)) return;
		this.itemId = id;
		this.#changed();
	}

	/** The item `by` places on; nothing past either end. */
	step(by: number): void {
		const next = this.items[this.index + by];
		if (next) this.select(next.id);
	}

	/** Another round, on the same item when it has it (to see what changed), else the one at the same place. */
	setRound(n: number): void {
		const at = this.index;
		const id = this.item?.id ?? null;
		this.roundNo = n;
		this.itemId = this.items.some((c) => c.id === id) ? id : (this.items[at]?.id ?? null);
		this.#changed();
	}

	setLive(on: boolean): void {
		this.live = on;
		void this.#settle();
	}

	setPhone(on: boolean): void {
		this.phone = on;
		void this.#settle();
	}

	#changed(): void {
		// What is looked at first, then its neighbours, then the rest; a recording only once it is looked at.
		const from = Math.max(0, this.index);
		const near = this.items.map((c, i) => ({ c, d: Math.abs(i - from) })).toSorted((a, b) => a.d - b.d);
		this.#queue = near.filter(({ c, d }) => d === 0 || c.kind === "html" || c.kind === "image").map(({ c }) => c);
		this.#pump();
		void this.#settle();
	}

	#pump(): void {
		const source = this.source();
		if (!source) return;
		while (this.#running < READS && this.#queue.length) {
			const clip = this.#queue.shift()!;
			const key = mediaKey(clip);
			if (this.#asked.has(key)) continue;
			this.#asked.add(key);
			this.#running++;
			const gen = this.#gen;
			void source
				.load(clip)
				.then((media) => {
					if (gen !== this.#gen) return;
					this.#media = { ...this.#media, [key]: media };
					if (this.item && mediaKey(this.item) === key) void this.#settle();
				})
				.finally(() => {
					this.#running--;
					this.#pump();
				});
		}
	}

	/** Puts the item looked at on the stage, once all of it is there. */
	async #settle(): Promise<void> {
		const seq = ++this.#seq;
		const clip = this.item;
		const round = this.round?.round ?? 0;
		if (!clip) {
			this.shown = null;
			this.waiting = false;
			return;
		}
		const media = this.mediaOf(clip);
		this.waiting = !media;
		if (!media) return;
		const next = await this.#drawing(clip, media);
		if (seq !== this.#seq) return;
		const was = this.shown;
		this.shown = { id: clip.id, round, name: clipName(clip), ...next };
		// The same screen in another round, or read again, stays where it was looked at.
		this.view.setPicture(next.w, next.h, was?.id === clip.id);
	}

	async #drawing(clip: ProtoClip, media: ClipMedia): Promise<Omit<Shown, "id" | "round" | "name">> {
		const none = (note: string) => ({ kind: "none" as const, url: null, html: null, ...PAGE, note });
		if (media.error) return none(media.error);
		if (clip.kind === "video" || clip.kind === "audio") return { kind: clip.kind, url: media.url, html: null, ...(clip.kind === "video" ? { w: 1280, h: 720 } : { w: 480, h: 120 }), note: null };
		const picture = this.phone && media.phone ? media.phone : media.url;
		try {
			if (clip.kind === "html" && (this.live || !picture)) {
				if (!media.html) return none("This page is empty.");
				const size = this.phone ? PHONE : media.url ? await this.sizeOf(media.url) : PAGE;
				return { kind: "page", url: null, html: media.html, ...size, note: null };
			}
			if (!picture) return none("This screen has no picture.");
			return { kind: "picture", url: picture, html: null, ...(await this.sizeOf(picture)), note: null };
		} catch {
			return none("This picture could not be read.");
		}
	}
}

/** Where the prototype a page opens is kept: a bundle, or a folder of the workspace (one made before bundles). */
export type OpenedPrototype =
	| { source: "bundle"; object: ObjectSummaryDto; manifest: PrototypeManifestV2 }
	| { source: "folder"; entry: PrototypeLibraryEntry; manifest: PrototypeManifestV2 };

/** A bundle's files come whole up to a size; one that was cut short would draw as a broken picture. */
const whole = (file: ObjectFileDto): ObjectFileDto => {
	if (file.truncated) throw new Error(`This file is too large to show here (${formatBytes(file.size)}). Open it in Files.`);
	return file;
};

/** Reads a bundle's clips from its files: pictures and recordings as data URLs, pages as their text. */
export function bundleMedia(client: PrototypesClient, objectId: string): MediaSource {
	const asUrl = (path: string) => client.file(objectId, path).then((f) => dataUrl(whole(f), mimeOf(path)));
	return { load: (clip) => loadClip(clip, asUrl, (path) => client.file(objectId, path).then((f) => (f.encoding === "utf8" ? f.content : new TextDecoder().decode(Uint8Array.from(atob(f.content), (c) => c.charCodeAt(0)))))) };
}

/** Reads an older prototype's clips from the workspace folder it keeps them in (`prototypes/<slug>/…`). */
export function workspaceMedia(client: PrototypesClient, project: string, dir: string): MediaSource {
	return { load: (clip) => loadClip(clip, async (path) => client.workspaceFileUrl(project, `${dir}/${path}`), (path) => client.workspaceText(project, `${dir}/${path}`)) };
}

async function loadClip(clip: ProtoClip, url: (path: string) => Promise<string>, text: (path: string) => Promise<string>): Promise<ClipMedia> {
	try {
		if (clip.kind === "html") {
			const [html, poster, phone] = await Promise.all([text(clip.src), clip.image ? url(clip.image).catch(() => null) : null, clip.phone ? url(clip.phone).catch(() => null) : null]);
			return { url: poster, html, phone, error: null };
		}
		return { url: await url(clip.src), html: null, phone: null, error: null };
	} catch (err) {
		return { url: null, html: null, phone: null, error: errorText(err) };
	}
}

/**
 * Opens the prototype a page's address names: a bundle by its name (`onboarding`) or id, a bundle that was a block
 * before by that block's id, else one that is still a folder of the workspace.
 */
export class PrototypeOpen {
	opened = $state.raw<OpenedPrototype | null>(null);
	error = $state<string | null>(null);
	/** Nothing of that name or id. */
	missing = $state(false);
	media = $state.raw<MediaSource | null>(null);

	#seq = 0;

	constructor(private readonly client: PrototypesClient) {}

	get title(): string {
		if (!this.opened) return "Prototype";
		return (this.opened.source === "bundle" ? this.opened.object.title : this.opened.entry.title) || this.opened.manifest.title;
	}

	async load(project: string, key: string): Promise<void> {
		const seq = ++this.#seq;
		this.error = null;
		this.missing = false;
		this.opened = null;
		this.media = null;
		try {
			const bundles = await this.client.bundles(project);
			if (seq !== this.#seq) return;
			const object = bundles.find((o) => o.id === key || bundleKey(o) === key || o.refId === key);
			if (object) {
				const manifest = await this.#manifest(object.id);
				if (seq !== this.#seq) return;
				this.media = bundleMedia(this.client, object.id);
				this.opened = { source: "bundle", object, manifest };
				return;
			}
			const entry = (await this.client.library(project)).find((p) => p.id === key);
			if (seq !== this.#seq) return;
			if (!entry) {
				this.missing = true;
				return;
			}
			const dir = legacyDir(entry.image);
			if (!dir) throw new Error("Its first round is not in yet: there is nothing to see.");
			const read = readProtoManifest(JSON.parse(await this.client.workspaceText(project, `${dir}/prototype.json`)));
			if (seq !== this.#seq) return;
			if (!read.ok) throw new Error(read.error);
			this.media = workspaceMedia(this.client, project, dir);
			this.opened = { source: "folder", entry, manifest: read.manifest };
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		}
	}

	/** Reads the bundle's manifest again (its files changed); null when it cannot be read just now (half written). */
	async again(): Promise<PrototypeManifestV2 | null> {
		const opened = this.opened;
		if (opened?.source !== "bundle") return null;
		const seq = this.#seq;
		const manifest = await this.#manifest(opened.object.id).catch(() => null);
		return seq === this.#seq ? manifest : null;
	}

	async #manifest(objectId: string): Promise<PrototypeManifestV2> {
		const read = readProtoManifest(JSON.parse((await this.client.file(objectId, "prototype.json")).content));
		if (!read.ok) throw new Error(read.error);
		return read.manifest;
	}
}
