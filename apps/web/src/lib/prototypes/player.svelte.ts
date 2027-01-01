/**
 * The prototype player (A45): a prototype's round played as a timeline, the Screen track's pages one after another
 * with the Video, Voice and Music tracks under them, a playhead that runs, pauses and is dragged, and a round picker.
 * `PlayerState` keeps the time and what is shown; `PrototypeOpen` finds the prototype a page's address names (a
 * `.yproto` bundle by its name or id, or a prototype still kept as a canvas block, by the block id an old address had)
 * and reads its manifest and its clips' files. Made by `routes/(app)/[org]/[scope]/prototypes/[proto]/+page.svelte`
 * and handed to `Player` and `Timeline`.
 */
import { readProtoManifest, roundDurationMs, type ClipKind, type ProtoClip, type ProtoRound, type ProtoTrack, type PrototypeManifestV2, type TrackKind } from "@yard/shared/objects";
import type { PrototypeStage } from "@yard/shared/ui";
import { errorText } from "#lib/format/nav.ts";
import { dataUrl, legacyDir, mimeOf, type ObjectSummaryDto, type PrototypeLibraryEntry, type PrototypesClient } from "./client.ts";
import { bundleKey } from "./prototypes-list.svelte.ts";
import { prototypeStage } from "./stage.ts";

/** A clip's file, ready to show: an address for a picture or a recording, the text of a page. */
export interface ClipMedia {
	/** A picture, a video or a recording; for a page, its poster. */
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

/** The clip of a track that plays at `t`, or null in a gap. */
export function clipAt(track: Pick<ProtoTrack, "clips">, t: number): ProtoClip | null {
	return track.clips.find((c) => t >= c.startMs && t < c.startMs + c.durationMs) ?? null;
}

/** The newest round, or the one numbered `n`. */
export function roundOf(m: PrototypeManifestV2, n: number | null): ProtoRound {
	const sorted = m.rounds.toSorted((a, b) => a.round - b.round);
	return (n === null ? undefined : sorted.find((r) => r.round === n)) ?? sorted.at(-1)!;
}

/** Where a clip sits on a round of `duration`, in percent: its left edge and its width. */
export function span(clip: Pick<ProtoClip, "startMs" | "durationMs">, duration: number): { x: number; w: number } {
	if (duration <= 0) return { x: 0, w: 0 };
	return { x: (clip.startMs / duration) * 100, w: (clip.durationMs / duration) * 100 };
}

/** The Screen track's clips in order: the chapters of the round. */
export function screensOf(round: ProtoRound): ProtoClip[] {
	return round.tracks.filter((t) => t.kind === "screen").flatMap((t) => t.clips).toSorted((a, b) => a.startMs - b.startMs);
}

/** Ticks under the timeline every few seconds, few enough to read: their times in ms. */
export function axisTicks(duration: number, most = 8): number[] {
	if (duration <= 0) return [0];
	const steps = [1000, 2000, 5000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000];
	const step = steps.find((s) => duration / s <= most) ?? Math.ceil(duration / most / 60_000) * 60_000;
	const out: number[] = [];
	for (let t = 0; t <= duration; t += step) out.push(t);
	return out;
}

export const TRACK_ICON: Record<TrackKind, "monitor" | "video" | "mic" | "music"> = { screen: "monitor", video: "video", voice: "mic", music: "music" };
export const TRACK_WORDS: Record<TrackKind, string> = { screen: "Screens", video: "Video", voice: "Voice", music: "Music" };
export const CLIP_ICON: Record<ClipKind, "file-code" | "image" | "video" | "audio-lines"> = { html: "file-code", image: "image", video: "video", audio: "audio-lines" };

export class PlayerState {
	manifest = $state.raw<PrototypeManifestV2 | null>(null);
	/** The round looked at; null: the newest. */
	roundNo = $state<number | null>(null);
	/** The playhead, in ms from the round's start. */
	t = $state(0);
	playing = $state(false);
	/** A page shown as its picture, or live in its frame. */
	live = $state(false);
	/** Phone size (390 wide) for a page that has a phone picture, and for the frame. */
	phone = $state(false);
	/** The clips' files as they were read, by clip id. */
	media = $state.raw<Record<string, ClipMedia>>({});
	/** A clip the timeline has selected (its name and file show under the player). */
	selected = $state<string | null>(null);

	#frame: number | null = null;
	#last = 0;
	#reading = new Set<string>();

	constructor(private readonly source: () => MediaSource | null) {}

	get round(): ProtoRound | null {
		return this.manifest ? roundOf(this.manifest, this.roundNo) : null;
	}

	get rounds(): number[] {
		return (this.manifest?.rounds ?? []).map((r) => r.round).toSorted((a, b) => a - b);
	}

	get duration(): number {
		return this.round ? roundDurationMs(this.round) : 0;
	}

	get tracks(): ProtoTrack[] {
		return this.round?.tracks ?? [];
	}

	get screens(): ProtoClip[] {
		return this.round ? screensOf(this.round) : [];
	}

	/** The screen shown at the playhead; the last one once the round is over. */
	get screen(): ProtoClip | null {
		const screens = this.screens;
		return screens.find((c) => this.t >= c.startMs && this.t < c.startMs + c.durationMs) ?? (this.t >= this.duration ? (screens.at(-1) ?? null) : null);
	}

	/** What plays at the playhead on each track that is not a Screen track. */
	get playingClips(): { track: ProtoTrack; clip: ProtoClip }[] {
		return this.tracks.filter((t) => t.kind !== "screen" && !t.muted).flatMap((track) => {
			const clip = clipAt(track, this.t);
			return clip ? [{ track, clip }] : [];
		});
	}

	get selectedClip(): ProtoClip | null {
		return this.tracks.flatMap((t) => t.clips).find((c) => c.id === this.selected) ?? null;
	}

	/** Starts with a manifest; `screen` (an old `?screen=` link) puts the playhead on that screen. */
	open(manifest: PrototypeManifestV2, screen: string | null = null): void {
		this.pause();
		this.manifest = manifest;
		this.roundNo = null;
		this.media = {};
		this.#reading.clear();
		this.t = 0;
		if (screen) this.seekClip(screen);
		this.#readAround();
	}

	setRound(n: number | null): void {
		this.pause();
		this.roundNo = n;
		this.t = 0;
		this.selected = null;
		this.#readAround();
	}

	seek(ms: number): void {
		this.t = Math.min(Math.max(0, Math.round(ms)), this.duration);
		this.#readAround();
	}

	/** Puts the playhead at a clip's start (a screen, or one of another track) and selects it. */
	seekClip(id: string): void {
		const clip = this.tracks.flatMap((t) => t.clips).find((c) => c.id === id);
		if (!clip) return;
		this.selected = id;
		this.seek(clip.startMs);
	}

	next(): void {
		const next = this.screens.find((c) => c.startMs > this.t);
		if (next) this.seek(next.startMs);
		else this.seek(this.duration);
	}

	prev(): void {
		// Well into a screen: back to its start; at its start: the screen before.
		const current = this.screen;
		if (current && this.t - current.startMs >= 800 && this.t < this.duration) return this.seek(current.startMs);
		const before = this.screens.filter((c) => c.startMs < (current?.startMs ?? this.t));
		this.seek(before.at(-1)?.startMs ?? 0);
	}

	play(): void {
		if (this.playing || !this.duration) return;
		if (this.t >= this.duration) this.t = 0;
		this.playing = true;
		this.#last = performance.now();
		this.#loop();
	}

	pause(): void {
		this.playing = false;
		if (this.#frame !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(this.#frame);
		this.#frame = null;
	}

	toggle(): void {
		if (this.playing) this.pause();
		else this.play();
	}

	/** Moves the playhead on by `dt` ms; stops at the end. */
	advance(dt: number): void {
		const next = this.t + dt;
		if (next >= this.duration) {
			this.t = this.duration;
			this.pause();
		} else this.t = next;
		this.#readAround();
	}

	/** Keys over the player: Space or K play and pause, Left and Right a screen back or on, Home the start. */
	key(e: KeyboardEvent): void {
		if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable=true]")) return;
		if (e.key === " " || e.key === "k") this.toggle();
		else if (e.key === "ArrowRight" || e.key === "l") this.next();
		else if (e.key === "ArrowLeft" || e.key === "j") this.prev();
		else if (e.key === "Home") this.seek(0);
		else if (e.key === "End") this.seek(this.duration);
		else return;
		e.preventDefault();
	}

	destroy(): void {
		this.pause();
	}

	#loop(): void {
		if (typeof requestAnimationFrame !== "function") return;
		this.#frame = requestAnimationFrame((now) => {
			if (!this.playing) return;
			this.advance(now - this.#last);
			this.#last = now;
			if (this.playing) this.#loop();
		});
	}

	/** Reads the files of what shows now and of the next screen, once each. */
	#readAround(): void {
		const source = this.source();
		if (!source) return;
		const screens = this.screens;
		const current = this.screen;
		const next = current ? screens[screens.indexOf(current) + 1] : screens[0];
		const want = [current, next, ...this.playingClips.map((p) => p.clip), this.selectedClip].filter((c): c is ProtoClip => !!c);
		for (const clip of want) {
			if (this.#reading.has(clip.id)) continue;
			this.#reading.add(clip.id);
			void source.load(clip).then((media) => {
				this.media = { ...this.media, [clip.id]: media };
			});
		}
	}
}

/** Where the prototype a page opens is kept. */
export type OpenedPrototype =
	| { source: "bundle"; object: ObjectSummaryDto; manifest: PrototypeManifestV2; from: 1 | 2 }
	| { source: "canvas"; entry: PrototypeLibraryEntry; dir: string; manifest: PrototypeManifestV2 };

/** Reads a bundle's clips from its files: pictures and recordings as data URLs, pages as their text. */
export function bundleMedia(client: PrototypesClient, objectId: string): MediaSource {
	const asUrl = (path: string) => client.file(objectId, path).then((f) => dataUrl(f, mimeOf(path)));
	return { load: (clip) => loadClip(clip, asUrl, (path) => client.file(objectId, path).then((f) => (f.encoding === "utf8" ? f.content : atob(f.content)))) };
}

/** Reads a canvas prototype's clips from the workspace folder it keeps them in (`prototypes/<slug>/…`). */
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
 * Opens the prototype a page's address names: a bundle by its name (`onboarding`) or id, a bundle that was a canvas
 * block by that block's id, else a prototype still kept as a canvas block.
 */
export class PrototypeOpen {
	opened = $state.raw<OpenedPrototype | null>(null);
	loading = $state(false);
	error = $state<string | null>(null);
	/** Nothing of that name or id. */
	missing = $state(false);
	media = $state.raw<MediaSource | null>(null);

	#seq = 0;

	constructor(private readonly client: PrototypesClient) {}

	get title(): string {
		if (!this.opened) return "Prototype";
		return this.opened.source === "bundle" ? this.opened.object.title || this.opened.manifest.title : this.opened.entry.title || this.opened.manifest.title;
	}

	/** Where it stands, in one word (stage.ts); a bundle knows no comments or specs yet. */
	get stage(): PrototypeStage | null {
		const m = this.opened?.manifest;
		if (!m) return null;
		return prototypeStage({ round: Math.max(...m.rounds.map((r) => r.round)), making: null, comments: 0, specs: 0, projects: [] });
	}

	async load(project: string, key: string): Promise<void> {
		const seq = ++this.#seq;
		this.loading = true;
		this.error = null;
		this.missing = false;
		this.opened = null;
		this.media = null;
		try {
			const bundles = await this.client.bundles(project);
			if (seq !== this.#seq) return;
			const object = bundles.find((o) => o.id === key || bundleKey(o) === key || o.refId === key);
			if (object) {
				const file = await this.client.file(object.id, "prototype.json");
				const read = readProtoManifest(JSON.parse(file.content));
				if (seq !== this.#seq) return;
				if (!read.ok) throw new Error(read.error);
				this.media = bundleMedia(this.client, object.id);
				this.opened = { source: "bundle", object, manifest: read.manifest, from: read.from };
				return;
			}
			const entry = (await this.client.library(project)).find((p) => p.id === key);
			if (seq !== this.#seq) return;
			if (!entry) {
				this.missing = true;
				return;
			}
			const dir = legacyDir(entry.image);
			if (!dir) throw new Error("Its first round is not in yet: there is nothing to play.");
			const read = readProtoManifest(JSON.parse(await this.client.workspaceText(project, `${dir}/prototype.json`)));
			if (seq !== this.#seq) return;
			if (!read.ok) throw new Error(read.error);
			this.media = workspaceMedia(this.client, project, dir);
			this.opened = { source: "canvas", entry, dir, manifest: read.manifest };
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) this.loading = false;
		}
	}
}
