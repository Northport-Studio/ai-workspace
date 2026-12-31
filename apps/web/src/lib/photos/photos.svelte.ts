/**
 * The Photos app (A39, A42, §2.5): a project's photos grouped by day in justified rows, the places of its column
 * (All, Favourites, Recently added, the albums, the albums shared with a client, Recently deleted), the toolbar's
 * search, filters, sort and thumbnail size, the selection and what the bulk bar does with it.
 * Made by the Photos route; the views (`PhotosPage`, `JustifiedGrid`) get its fields and call its methods.
 * Thumbnails are read once each, as tiles come on screen, and kept as data URLs while the page is open.
 */
import { PHOTO_TRASH_DAYS, type Album, type Photo, type PhotoEdit } from "@yard/shared/contract";
import type { Notice } from "#lib/files/folder.svelte.ts";
import { errorText } from "#lib/format/nav.ts";
import { photosApi, type PhotosClient } from "./photos-client.ts";

export type PhotosPlace = "all" | "favourites" | "recent" | "deleted" | { album: string };
export type PhotoSort = "taken" | "added";
export type KindFilter = "all" | "photo" | "video" | "mockup";

/** Recently added: what came into the index in the last week. */
export const RECENT_DAYS = 7;
export const SIZE_MIN = 96;
export const SIZE_MAX = 280;
export const SIZE_DEFAULT = 168;

export interface PhotoDay {
	key: string;
	label: string;
	/** Where most of the day's photos were taken, from their GPS (`photo.place`); null when none says. */
	place?: string | null;
	photos: Photo[];
}

export interface JustifiedTile {
	photo: Photo;
	/** Width over height. */
	ar: number;
}

export interface JustifiedRow {
	tiles: JustifiedTile[];
	height: number;
	/** Fills the width (every row but a day's last, short one). */
	full: boolean;
}

/** Width over height: the file's own, a video 16:9, a photo 3:2 when the index does not know. */
export function aspectOf(p: Pick<Photo, "width" | "height" | "kind">): number {
	if (p.width && p.height) return Math.min(3, Math.max(0.4, p.width / p.height));
	return p.kind === "video" ? 16 / 9 : 1.5;
}

/** A video's length as `0:42` or `1:02:05`. */
export function durationText(ms: number | null): string | null {
	if (ms === null) return null;
	const s = Math.round(ms / 1000);
	const h = Math.floor(s / 3600);
	const m = Math.floor((s % 3600) / 60);
	const sec = String(s % 60).padStart(2, "0");
	return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** "Today", "Yesterday", "Monday 14 December", or with the year when it is not this one. */
export function dayLabel(key: string, now: Date): string {
	if (key === "undated") return "No date";
	const today = dayKey(now);
	const y = new Date(now);
	y.setDate(y.getDate() - 1);
	if (key === today) return "Today";
	if (key === dayKey(y)) return "Yesterday";
	const [yy, mm, dd] = key.split("-").map(Number) as [number, number, number];
	const d = new Date(yy, mm - 1, dd);
	return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", ...(yy === now.getFullYear() ? {} : { year: "numeric" }) });
}

/** The date a photo sorts by: when it was taken (the index's date when the file says nothing), or when it came in. */
export function dateOf(p: Photo, sort: PhotoSort): Date | null {
	const s = sort === "taken" ? (p.takenAt ?? p.addedAt) : p.addedAt;
	return s ? new Date(s) : null;
}

/** The photos newest first, one group per day. */
export function groupByDay(photos: Photo[], sort: PhotoSort, now: Date): PhotoDay[] {
	const sorted = [...photos].sort((a, b) => (dateOf(b, sort)?.getTime() ?? 0) - (dateOf(a, sort)?.getTime() ?? 0));
	const days = new Map<string, Photo[]>();
	for (const p of sorted) {
		const d = dateOf(p, sort);
		const key = d ? dayKey(d) : "undated";
		const list = days.get(key);
		if (list) list.push(p);
		else days.set(key, [p]);
	}
	return [...days].map(([key, list]) => ({ key, label: dayLabel(key, now), place: dayPlace(list), photos: list }));
}

/** A day's place: the one most of its photos were taken at ("Bergen, Norway"), with "and N more" when there were others. */
export function dayPlace(photos: readonly Photo[]): string | null {
	const counts = new Map<string, number>();
	for (const p of photos) if (p.place) counts.set(p.place, (counts.get(p.place) ?? 0) + 1);
	if (!counts.size) return null;
	const [top] = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]!;
	return counts.size > 1 ? `${top} and ${counts.size - 1} more` : top;
}

/**
 * Justified rows: tiles side by side at `height` until the row is wider than `width`, then the row is scaled down to
 * fit it exactly. The last row keeps `height` (it is not stretched to the edge).
 */
export function justify(photos: Photo[], width: number, height: number, gap = 4): JustifiedRow[] {
	if (width <= 0) return [{ tiles: photos.map((photo) => ({ photo, ar: aspectOf(photo) })), height, full: false }];
	const rows: JustifiedRow[] = [];
	let tiles: JustifiedTile[] = [];
	let sum = 0;
	for (const photo of photos) {
		const ar = aspectOf(photo);
		tiles.push({ photo, ar });
		sum += ar;
		const wide = sum * height + gap * (tiles.length - 1);
		if (wide >= width) {
			rows.push({ tiles, height: Math.round((width - gap * (tiles.length - 1)) / sum), full: true });
			tiles = [];
			sum = 0;
		}
	}
	if (tiles.length) rows.push({ tiles, height, full: false });
	return rows;
}

/** The words of a place, for the head and the empty state. */
export function placeTitle(place: PhotosPlace, albums: Album[]): string {
	if (typeof place === "object") return albums.find((a) => a.id === place.album)?.title ?? "Album";
	return { all: "All photos", favourites: "Favourites", recent: "Recently added", deleted: "Recently deleted" }[place];
}

export const samePlace = (a: PhotosPlace, b: PhotosPlace) => (typeof a === "object" && typeof b === "object" ? a.album === b.album : a === b);

/** `?album=<id>` or `?place=favourites` as a place. */
export function placeFromParams(params: { get(name: string): string | null }): PhotosPlace {
	const album = params.get("album");
	if (album) return { album };
	const p = params.get("place");
	return p === "favourites" || p === "recent" || p === "deleted" ? p : "all";
}

export function placeQuery(place: PhotosPlace): string {
	if (typeof place === "object") return `?album=${encodeURIComponent(place.album)}`;
	return place === "all" ? "" : `?place=${place}`;
}

/** A date range of the toolbar's chip: the last days, or any time. */
export type DateRange = "any" | "7d" | "30d" | "year";
export const DATE_RANGES: { value: DateRange; label: string }[] = [
	{ value: "any", label: "Any date" },
	{ value: "7d", label: "Last 7 days" },
	{ value: "30d", label: "Last 30 days" },
	{ value: "year", label: "This year" },
];

/** The first moment a range takes in, or null for any time. */
export function rangeStart(range: DateRange, now: Date): number | null {
	if (range === "any") return null;
	if (range === "year") return new Date(now.getFullYear(), 0, 1).getTime();
	const d = new Date(now);
	d.setHours(0, 0, 0, 0);
	d.setDate(d.getDate() - (range === "7d" ? 6 : 29));
	return d.getTime();
}

const short = (d: Date, withMonth: boolean) => (withMonth ? d.toLocaleDateString("en-GB", { month: "short", day: "numeric" }) : String(d.getDate()));

/** "18 Dec – 29", "30 Nov – 4 Dec", one day as "18 Dec": the span of the photos shown, for the date chip. */
export function spanLabel(photos: readonly Photo[], sort: PhotoSort): string | null {
	const times = photos.map((p) => dateOf(p, sort)?.getTime()).filter((t): t is number => t !== undefined && !Number.isNaN(t));
	if (!times.length) return null;
	const from = new Date(Math.min(...times));
	const to = new Date(Math.max(...times));
	const sameDay = dayKey(from) === dayKey(to);
	if (sameDay) return short(from, true);
	const sameMonth = from.getFullYear() === to.getFullYear() && from.getMonth() === to.getMonth();
	const year = from.getFullYear() !== to.getFullYear() ? ` ${to.getFullYear()}` : "";
	return `${short(from, true)} – ${short(to, !sameMonth)}${year}`;
}

/** Who shot the photos, for the "Shot by" filter: each name once, most photos first. */
export function shotByNames(photos: readonly Photo[]): string[] {
	const n = new Map<string, number>();
	for (const p of photos) if (p.shotBy) n.set(p.shotBy, (n.get(p.shotBy) ?? 0) + 1);
	return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name);
}

/** The Library's counts, from the whole library's list. */
export interface LibraryCounts {
	all: number;
	favourites: number;
	videos: number;
	mockups: number;
}

export function libraryCounts(photos: readonly Photo[]): LibraryCounts {
	return {
		all: photos.length,
		favourites: photos.filter((p) => p.favourite).length,
		videos: photos.filter((p) => p.kind === "video").length,
		mockups: photos.filter((p) => p.kind === "mockup").length,
	};
}

/** What deleting a photo takes with it, for the Delete dialog: "Its 3 comments and the links from FJB-41 go with it." */
export function deleteWarning(comments: number, linkedFrom: readonly string[]): string | null {
	const parts: string[] = [];
	if (comments) parts.push(comments === 1 ? "its comment" : `its ${comments} comments`);
	if (linkedFrom.length) {
		const names = linkedFrom.length > 3 ? `${linkedFrom.slice(0, 3).join(", ")} and ${linkedFrom.length - 3} more` : linkedFrom.length === 1 ? linkedFrom[0]! : `${linkedFrom.slice(0, -1).join(", ")} and ${linkedFrom.at(-1)}`;
		parts.push(`the links from ${names}`);
	}
	if (!parts.length) return null;
	const text = parts.join(" and ");
	return `${text[0]!.toUpperCase()}${text.slice(1)} go with it.`;
}

/** Days left before a photo in Recently deleted goes for good (to the project's trash). */
export function daysLeft(deletedAt: string | null, now: Date): number {
	if (!deletedAt) return PHOTO_TRASH_DAYS;
	const gone = new Date(deletedAt).getTime() + PHOTO_TRASH_DAYS * 86_400_000;
	return Math.max(0, Math.ceil((gone - now.getTime()) / 86_400_000));
}

export interface PhotosScope {
	project: string | null;
	place: PhotosPlace;
}

export class PhotosState {
	photos = $state.raw<Photo[]>([]);
	albums = $state.raw<Album[]>([]);
	/** How many are in Recently deleted, for the column. */
	deletedCount = $state(0);
	loading = $state(false);
	error = $state<string | null>(null);
	query = $state("");
	kind = $state<KindFilter>("all");
	sort = $state<PhotoSort>("taken");
	/** The "Shot by" filter: one person's photos, or null for everyone's. */
	shotBy = $state<string | null>(null);
	/** The date chip's range. */
	range = $state<DateRange>("any");
	/** The Library's counts, once the whole library was read (All photos); null before. */
	counts = $state.raw<LibraryCounts | null>(null);
	/** The row height of the grid, in pixels. */
	size = $state(SIZE_DEFAULT);
	selected = $state.raw<ReadonlySet<string>>(new Set());
	thumbs = $state.raw<ReadonlyMap<string, string>>(new Map());
	busy = $state(false);
	/** The Delete dialog is open for the selection. */
	confirmDelete = $state(false);
	now = $state(new Date());

	readonly #client: PhotosClient;
	readonly #notify: Notice;
	readonly #scope: () => PhotosScope;
	#asked = new Set<string>();
	#seq = 0;

	constructor(scope: () => PhotosScope, deps: { client?: PhotosClient; notify?: Notice } = {}) {
		this.#scope = scope;
		this.#client = deps.client ?? photosApi;
		this.#notify = deps.notify ?? (() => {});
	}

	get place(): PhotosPlace {
		return this.#scope().place;
	}

	get title(): string {
		return placeTitle(this.place, this.albums);
	}

	get album(): Album | null {
		const p = this.place;
		return typeof p === "object" ? (this.albums.find((a) => a.id === p.album) ?? null) : null;
	}

	/** What the grid shows: the place's photos, narrowed by the search and the kind chip. */
	get shown(): Photo[] {
		const q = this.query.trim().toLowerCase();
		const cutoff = this.now.getTime() - RECENT_DAYS * 86_400_000;
		const since = rangeStart(this.range, this.now);
		return this.photos.filter((p) => {
			if (this.kind !== "all" && p.kind !== this.kind) return false;
			if (this.place === "recent" && new Date(p.addedAt).getTime() < cutoff) return false;
			if (this.shotBy && p.shotBy !== this.shotBy) return false;
			if (since !== null && (dateOf(p, this.sort)?.getTime() ?? 0) < since) return false;
			if (q && ![p.path, p.caption ?? "", p.shotBy ?? ""].some((s) => s.toLowerCase().includes(q))) return false;
			return true;
		});
	}

	get days(): PhotoDay[] {
		return groupByDay(this.shown, this.sort, this.now);
	}

	get selectedPhotos(): Photo[] {
		return this.photos.filter((p) => this.selected.has(p.id));
	}

	get sharedAlbums(): Album[] {
		return this.albums.filter((a) => a.sharedGroupId && !a.deleted);
	}

	async load(): Promise<void> {
		const { project, place } = this.#scope();
		if (!project) return;
		const seq = ++this.#seq;
		this.loading = true;
		this.error = null;
		this.now = new Date();
		try {
			const list =
				typeof place === "object"
					? await this.#client.albumPhotos(place.album)
					: await this.#client.list(project, { favourite: place === "favourites" || undefined, trashed: place === "deleted" || undefined });
			if (seq !== this.#seq) return;
			this.photos = list.photos;
			this.selected = new Set();
			// The whole library, every page of it: what the Library's rows count.
			if (place === "all" && !list.nextCursor) this.counts = libraryCounts(list.photos);
			if (place === "deleted") this.deletedCount = list.photos.length;
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) this.loading = false;
		}
	}

	async loadAlbums(): Promise<void> {
		const { project } = this.#scope();
		if (!project) return;
		try {
			this.albums = (await this.#client.albums(project)).albums.filter((a) => !a.deleted);
		} catch {
			this.albums = [];
		}
		try {
			this.deletedCount = (await this.#client.list(project, { trashed: true })).photos.length;
		} catch {
			// Guests have no Recently deleted: the column shows none.
		}
	}

	/** A tile came on screen: read its thumbnail once. */
	want(id: string): void {
		if (this.#asked.has(id)) return;
		this.#asked.add(id);
		void this.#client
			.thumb(id, this.size > 200 ? "1024" : "256")
			.then((src) => (this.thumbs = new Map(this.thumbs).set(id, src)))
			.catch(() => {
				// No thumbnail (the computer is offline, the file is not an image): the tile keeps its placeholder.
			});
	}

	toggle(id: string, on?: boolean): void {
		const next = new Set(this.selected);
		if (on ?? !next.has(id)) next.add(id);
		else next.delete(id);
		this.selected = next;
	}

	/** The day's Select all: every photo of it, or none when all of them already are. */
	selectDay(day: PhotoDay): void {
		const all = day.photos.every((p) => this.selected.has(p.id));
		const next = new Set(this.selected);
		for (const p of day.photos) {
			if (all) next.delete(p.id);
			else next.add(p.id);
		}
		this.selected = next;
	}

	clear(): void {
		this.selected = new Set();
	}

	#put(photo: Photo): void {
		this.photos = this.photos.map((p) => (p.id === photo.id ? photo : p));
	}

	/**
	 * The crop tool saved (A41): a copy joins the list beside its original; a replaced photo's thumbnail is read again.
	 * Answers with the photo the edit made, or null (and says why) when it failed.
	 */
	async saveEdit(photo: Photo, body: PhotoEdit): Promise<Photo | null> {
		this.busy = true;
		try {
			const made = await this.#client.edit(photo.id, body);
			if (made.id === photo.id) {
				this.#put(made);
				this.#asked.delete(made.id);
				const thumbs = new Map(this.thumbs);
				thumbs.delete(made.id);
				this.thumbs = thumbs;
				this.want(made.id);
				this.#notify("The photo is replaced; the original is kept in .yard/photos/originals");
			} else {
				const at = this.photos.findIndex((p) => p.id === photo.id);
				this.photos = at < 0 ? [made, ...this.photos] : [...this.photos.slice(0, at), made, ...this.photos.slice(at)];
				this.#notify(`Saved a copy: ${made.path.split("/").pop()}`);
			}
			return made;
		} catch (err) {
			this.#notify(`The photo could not be saved: ${errorText(err)}`, "error");
			return null;
		} finally {
			this.busy = false;
		}
	}

	async favourite(photo: Photo): Promise<void> {
		const want = !photo.favourite;
		this.#put({ ...photo, favourite: want });
		try {
			const saved = await this.#client.favourite(photo.id, want);
			if (this.place === "favourites" && !saved.favourite) this.photos = this.photos.filter((p) => p.id !== saved.id);
			else this.#put(saved);
		} catch (err) {
			this.#put(photo);
			this.#notify(`The photo could not be starred: ${errorText(err)}`, "error");
		}
	}

	/** Delete: the selection moves to Recently deleted (the files stay; they go to the trash after 30 days). */
	async remove(ids = [...this.selected]): Promise<void> {
		if (!ids.length) return;
		this.busy = true;
		const done: string[] = [];
		try {
			for (const id of ids) {
				try {
					await this.#client.remove(id);
					done.push(id);
				} catch (err) {
					this.#notify(`A photo could not be deleted: ${errorText(err)}`, "error");
					break;
				}
			}
		} finally {
			this.busy = false;
			this.confirmDelete = false;
		}
		if (!done.length) return;
		const gone = new Set(done);
		this.photos = this.photos.filter((p) => !gone.has(p.id));
		this.selected = new Set([...this.selected].filter((id) => !gone.has(id)));
		this.deletedCount += done.length;
		this.#notify(`${done.length === 1 ? "1 photo" : `${done.length} photos`} moved to Recently deleted`, "default", () => void this.restore(done));
	}

	async restore(ids = [...this.selected]): Promise<void> {
		if (!ids.length) return;
		this.busy = true;
		let back = 0;
		try {
			for (const id of ids) {
				try {
					await this.#client.restore(id);
					back++;
				} catch (err) {
					this.#notify(`A photo could not be restored: ${errorText(err)}`, "error");
					break;
				}
			}
		} finally {
			this.busy = false;
		}
		this.deletedCount = Math.max(0, this.deletedCount - back);
		if (back) this.#notify(back === 1 ? "1 photo restored" : `${back} photos restored`);
		void this.load();
	}

	/** Add to album: the selection is listed at the album's end (the files never move). */
	async addToAlbum(albumId: string, ids = [...this.selected]): Promise<void> {
		if (!ids.length) return;
		this.busy = true;
		try {
			const album = await this.#client.editAlbum(albumId, ids, []);
			this.albums = this.albums.map((a) => (a.id === album.id ? album : a));
			this.#notify(`Added ${ids.length === 1 ? "1 photo" : `${ids.length} photos`} to ${album.title}`);
			this.clear();
		} catch (err) {
			this.#notify(`The photos could not be added: ${errorText(err)}`, "error");
		} finally {
			this.busy = false;
		}
	}

	/** Out of the album open now (the photos stay in All photos). */
	async removeFromAlbum(ids = [...this.selected]): Promise<void> {
		const album = this.album;
		if (!album || !ids.length) return;
		this.busy = true;
		try {
			const saved = await this.#client.editAlbum(album.id, [], ids);
			this.albums = this.albums.map((a) => (a.id === saved.id ? saved : a));
			const gone = new Set(ids);
			this.photos = this.photos.filter((p) => !gone.has(p.id));
			this.clear();
		} catch (err) {
			this.#notify(`The photos could not be taken out: ${errorText(err)}`, "error");
		} finally {
			this.busy = false;
		}
	}

	/** + in the Albums group: a new album, with the selection in it when there is one. */
	async newAlbum(title: string): Promise<Album | null> {
		const { project } = this.#scope();
		const name = title.trim();
		if (!project || !name) return null;
		try {
			const album = await this.#client.createAlbum(project, name);
			this.albums = [...this.albums, album];
			if (this.selected.size) await this.addToAlbum(album.id);
			return album;
		} catch (err) {
			this.#notify(`The album could not be made: ${errorText(err)}`, "error");
			return null;
		}
	}

	/** Shares the album with a client's group (guests see it, without where the photos were taken), or stops. */
	async share(album: Album, groupId: string | null): Promise<void> {
		try {
			const saved = await this.#client.share(album.id, groupId?.trim() || null);
			this.albums = this.albums.map((a) => (a.id === saved.id ? saved : a));
			this.#notify(saved.sharedGroupId ? `${saved.title} is shared with ${saved.sharedGroupId}` : `${saved.title} is no longer shared`);
		} catch (err) {
			this.#notify(`The album could not be shared: ${errorText(err)}`, "error");
		}
	}

	async rescan(): Promise<void> {
		const { project } = this.#scope();
		if (!project) return;
		this.busy = true;
		try {
			const r = await this.#client.scan(project);
			this.#notify(r.indexed ? `${r.indexed} new or changed` : "Nothing new in the folder");
			await this.load();
		} catch (err) {
			this.#notify(`The folder could not be read: ${errorText(err)}`, "error");
		} finally {
			this.busy = false;
		}
	}
}
