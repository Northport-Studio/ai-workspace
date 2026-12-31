/**
 * The photo lightbox (A40, §2.5): one photo of the place being looked at, "name 12 of 148", Prev / Next and the
 * filmstrip, zoom, the side tabs (Info, Comments n, History) and its pins: comments anchored to a point of the photo
 * (`region` anchors), numbered in the order they were first made. While the Comments tab is open a click on the
 * photo puts a pin down and opens the composer for it. The crop tool (A41) keeps its crop, quarter turns and
 * straighten here until it is saved or put away.
 *
 * Made by the Photos route with the `PhotosState`; the views (`Lightbox`, `PinLayer`, `CropTool`) read its fields
 * and call its methods. A photo's comments are its file's object's (`/files/object`), so they are the same threads
 * the Files page shows for that file.
 */
import type { FileCopy, FileObject, FileVersions, Photo, PhotoEdit } from "@yard/shared/contract";
import { anchorGroups, anchorKey, pointAnchor, type AnchorGroup } from "#lib/comments/anchors.ts";
import { ObjectComments } from "#lib/comments/object-comments.svelte.ts";
import { aspectRatio, type AspectId, clampRect, type CropHandle, type CropRect, dragCrop, editOf, fitAspect, FULL, nextTurn, type QuarterTurn, STRAIGHTEN_MAX, turnedSize } from "./crop.ts";
import type { PhotosClient } from "./photos-client.ts";
import { photosApi } from "./photos-client.ts";
import type { PhotosState } from "./photos.svelte.ts";

export type LightboxTab = "info" | "comments" | "history";
export const ZOOMS = [1, 1.5, 2, 3, 4] as const;

/** What the lightbox reads of a file: its object (for comments) and its versions (History). */
export interface LightboxFiles {
	object(project: string, path: string): Promise<FileObject>;
	versions(project: string, path: string, limit?: number): Promise<FileVersions>;
	/** The machines with a copy of the file (Info's "Stored on"); left out, Info shows none. */
	copies?(project: string, path: string): Promise<{ copies: FileCopy[] }>;
}

export interface LightboxDeps {
	photos: PhotosState;
	project: () => string | null;
	files: LightboxFiles;
	client?: PhotosClient;
	comments?: ObjectComments;
}

/** A pin: a group of threads at one point, with its number. */
export interface Pin {
	n: number;
	key: string;
	x: number;
	y: number;
	open: number;
	resolved: boolean;
	group: AnchorGroup;
}

/** The pins of a photo's threads, numbered in the order they were made. */
export function pinsOf(groups: readonly AnchorGroup[]): Pin[] {
	return groups
		.filter((g) => g.anchor.kind === "region")
		.map((g) => ({ g, at: g.threads.reduce((min, t) => (t.createdAt < min ? t.createdAt : min), g.threads[0]?.createdAt ?? "") }))
		.toSorted((a, b) => a.at.localeCompare(b.at))
		.map(({ g }, i) => {
			const a = g.anchor as { x: number; y: number; w: number; h: number };
			return { n: i + 1, key: g.key, x: a.x + a.w / 2, y: a.y + a.h / 2, open: g.open, resolved: g.resolved, group: g };
		});
}

export const photoName = (p: Pick<Photo, "path">) => p.path.split("/").pop() || p.path;

/** "IMG_2041.jpg 12 of 148" */
export function counterText(index: number, count: number): string {
	return count > 0 && index >= 0 ? `${index + 1} of ${count}` : "";
}

/** The filmstrip's window: up to `size` photos with the current one in the middle where it can be. */
export function stripWindow<T>(list: readonly T[], index: number, size = 9): { items: T[]; start: number } {
	if (list.length <= size) return { items: [...list], start: 0 };
	const start = Math.min(Math.max(0, index - Math.floor(size / 2)), list.length - size);
	return { items: list.slice(start, start + size), start };
}

export class LightboxState {
	/** The photo open, or null (closed). */
	id = $state<string | null>(null);
	tab = $state<LightboxTab>("info");
	zoom = $state(1);
	/** The full-size picture (the 1024 thumbnail) of each photo, read once. */
	full = $state.raw<ReadonlyMap<string, string>>(new Map());
	versions = $state.raw<FileVersions["versions"]>([]);
	versionsLoading = $state(false);
	/** Info's "Stored on": the machines with a copy of the photo's file. */
	copies = $state.raw<FileCopy[]>([]);
	/** The crop tool is open. */
	cropping = $state(false);
	crop = $state.raw<CropRect>(FULL);
	rotate = $state<QuarterTurn>(0);
	straighten = $state(0);
	aspect = $state<AspectId>("free");
	/** Replace original was pressed: the confirm is open. */
	confirmReplace = $state(false);
	saving = $state(false);
	readonly comments: ObjectComments;

	readonly #deps: LightboxDeps;
	readonly #client: PhotosClient;
	#asked = new Set<string>();
	#objectOf = new Map<string, string>();
	#seq = 0;

	constructor(deps: LightboxDeps) {
		this.#deps = deps;
		this.#client = deps.client ?? photosApi;
		this.comments = deps.comments ?? new ObjectComments();
		this.comments.only = "open";
	}

	// Read through getters: the photos and the comments come in with the constructor.
	/** The place's photos, in the grid's order. */
	get list(): Photo[] {
		return this.#deps.photos.shown;
	}
	get index(): number {
		return this.id ? this.list.findIndex((p) => p.id === this.id) : -1;
	}
	get photo(): Photo | null {
		const i = this.index;
		return i >= 0 ? this.list[i]! : this.id ? (this.#deps.photos.photos.find((p) => p.id === this.id) ?? null) : null;
	}
	get counter(): string {
		return counterText(this.index, this.list.length);
	}
	get pins(): Pin[] {
		return pinsOf(anchorGroups(this.comments.threads));
	}
	/** Pins that show: the Resolved filter shows the resolved ones, otherwise open ones only. */
	get shownPins(): Pin[] {
		const resolved = this.comments.only === "resolved";
		return this.pins.filter((p) => p.resolved === resolved);
	}
	/** Clicks on the photo put a pin down. */
	get pinning(): boolean {
		return this.tab === "comments" && !this.cropping && this.comments.objectId !== null;
	}
	get src(): string | null {
		const p = this.photo;
		return p ? (this.full.get(p.id) ?? this.#deps.photos.thumbs.get(p.id) ?? null) : null;
	}
	/** The frame the crop is drawn in: the photo after its quarter turns, in pixels. */
	get frame(): { width: number; height: number } {
		const p = this.photo;
		return p ? turnedSize(p.width ?? 3, p.height ?? 2, this.rotate) : { width: 3, height: 2 };
	}
	get ratio(): number | null {
		const p = this.photo;
		return p ? aspectRatio(this.aspect, { width: p.width ?? 3, height: p.height ?? 2 }) : null;
	}
	/** What Save would send (null: nothing changed). */
	get edit(): PhotoEdit | null {
		return editOf({ crop: this.crop, rotate: this.rotate, straighten: this.straighten }, "copy");
	}

	/** Opens `id` (from a tile, the filmstrip or `?photo=`). */
	open(id: string, tab?: LightboxTab): void {
		if (this.id !== id) {
			this.zoom = 1;
			this.closeCrop();
		}
		this.id = id;
		if (tab) this.tab = tab;
		void this.#load();
	}

	close(): void {
		this.id = null;
		this.closeCrop();
		void this.comments.load(null);
	}

	go(step: -1 | 1): void {
		if (this.index < 0 || this.cropping) return;
		const next = this.list[(this.index + step + this.list.length) % this.list.length];
		if (next) this.open(next.id);
	}
	prev = () => this.go(-1);
	next = () => this.go(1);

	setTab(tab: LightboxTab): void {
		this.tab = tab;
		if (tab === "history") void this.#loadVersions();
	}

	zoomIn(): void {
		this.zoom = ZOOMS.find((z) => z > this.zoom) ?? this.zoom;
	}
	zoomOut(): void {
		this.zoom = ZOOMS.findLast((z) => z < this.zoom) ?? 1;
	}
	zoomReset(): void {
		this.zoom = 1;
	}
	toggleZoom(): void {
		this.zoom = this.zoom === 1 ? 2 : 1;
	}

	/** A click on the photo at `x`,`y` of its `width`×`height` box: a pin there, and the composer for it. */
	pinAt(x: number, y: number, width: number, height: number): void {
		if (!this.pinning) return;
		const anchor = pointAnchor({ x, y, width, height });
		this.comments.place(anchor, anchorKey(anchor), `Pin ${this.pins.length + 1}`);
	}

	/** A pin pressed: its first thread comes first in the Comments tab. */
	focusPin(pin: Pin): void {
		this.tab = "comments";
		this.comments.only = pin.resolved ? "resolved" : "open";
		this.comments.focused = pin.group.threads[0]?.id ?? null;
	}

	// The crop tool.
	startCrop(turn = false): void {
		if (!this.photo || this.photo.kind !== "photo") return;
		if (!this.cropping) this.resetCrop();
		this.cropping = true;
		this.zoom = 1;
		if (turn) this.turn();
	}
	closeCrop(): void {
		this.cropping = false;
		this.confirmReplace = false;
	}
	resetCrop(): void {
		this.crop = FULL;
		this.rotate = 0;
		this.straighten = 0;
		this.aspect = "free";
	}
	setAspect(id: AspectId): void {
		this.aspect = id;
		this.crop = fitAspect(id === "free" ? this.crop : FULL, this.ratio, this.frame);
	}
	turn(): void {
		this.rotate = nextTurn(this.rotate);
		this.crop = this.ratio ? fitAspect(FULL, this.ratio, this.frame) : FULL;
	}
	setStraighten(deg: number): void {
		this.straighten = Math.max(-STRAIGHTEN_MAX, Math.min(STRAIGHTEN_MAX, deg));
	}
	dragCrop(from: CropRect, handle: CropHandle, dx: number, dy: number): void {
		this.crop = clampRect(dragCrop(from, handle, dx, dy, this.ratio, this.frame));
	}

	/** Save as copy (the default), or Replace original once it is confirmed. The copy opens when it is made. */
	async save(saveAs: "copy" | "replace"): Promise<void> {
		const photo = this.photo;
		const body = editOf({ crop: this.crop, rotate: this.rotate, straighten: this.straighten }, saveAs);
		if (!photo || !body) return;
		if (saveAs === "replace" && !this.confirmReplace) {
			this.confirmReplace = true;
			return;
		}
		this.saving = true;
		try {
			const made = await this.#deps.photos.saveEdit(photo, body);
			if (!made) return;
			this.closeCrop();
			if (made.id !== photo.id) this.open(made.id);
			else {
				this.full = new Map([...this.full].filter(([id]) => id !== made.id));
				this.#asked.delete(made.id);
				void this.#load();
			}
		} finally {
			this.saving = false;
			this.confirmReplace = false;
		}
	}

	async #load(): Promise<void> {
		const photo = this.photo;
		const project = this.#deps.project();
		if (!photo) return;
		const seq = ++this.#seq;
		if (!this.#asked.has(photo.id) && photo.kind !== "video") {
			this.#asked.add(photo.id);
			this.#client
				.thumb(photo.id, "1024")
				.then((src) => (this.full = new Map(this.full).set(photo.id, src)))
				.catch(() => {
					// No picture (offline, not an image): the 256 thumbnail or the placeholder stays.
				});
		}
		for (const p of stripWindow(this.list, this.index).items) this.#deps.photos.want(p.id);
		if (this.tab === "history") void this.#loadVersions();
		if (!project) return;
		void this.#loadCopies(project, photo, seq);
		let objectId = this.#objectOf.get(photo.id);
		if (!objectId) {
			try {
				objectId = (await this.#deps.files.object(project, photo.path)).id;
				this.#objectOf.set(photo.id, objectId);
			} catch {
				// No object (a guest, the file is gone): the photo has no comments to show.
				if (seq === this.#seq) void this.comments.load(null);
				return;
			}
		}
		if (seq === this.#seq) await this.comments.load(objectId);
	}

	async #loadCopies(project: string, photo: Photo, seq: number): Promise<void> {
		this.copies = [];
		if (!this.#deps.files.copies) return;
		try {
			const read = await this.#deps.files.copies(project, photo.path);
			if (seq === this.#seq) this.copies = read.copies;
		} catch {
			// No copies to tell of (offline, a guest): Info leaves "Stored on" out.
		}
	}

	async #loadVersions(): Promise<void> {
		const photo = this.photo;
		const project = this.#deps.project();
		if (!photo || !project) return;
		this.versionsLoading = true;
		try {
			const read = await this.#deps.files.versions(project, photo.path, 20);
			if (this.photo?.id === photo.id) this.versions = read.versions;
		} catch {
			if (this.photo?.id === photo.id) this.versions = [];
		} finally {
			this.versionsLoading = false;
		}
	}

	dispose(): void {
		this.comments.dispose();
	}
}
