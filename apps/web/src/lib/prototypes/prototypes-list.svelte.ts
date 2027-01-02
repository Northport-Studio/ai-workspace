/**
 * The Prototypes list (A44): a project's prototypes, each with its picture, its rounds and screens, where it stands
 * and when it last changed. The `.yproto` bundles of the project, and the ones made before bundles, which are still
 * folders of its workspace. It starts from what it showed last time and reads again behind it. Made by
 * `routes/(app)/[org]/[scope]/prototypes/+page.svelte` and handed to `PrototypesList`.
 */
import { plural, timeAgo } from "@yard/shared";
import { protoSummary, readProtoManifest, type PrototypeManifestV2 } from "@yard/shared/objects";
import { errorText } from "#lib/format/nav.ts";
import { recall, remember } from "#lib/state/recall.ts";
import { dataUrl, mimeOf, type ObjectSummaryDto, type PrototypeLibraryEntry, type PrototypesClient } from "./client.ts";

/** How many bundles have their manifest read for the list (each is two requests: the manifest and the comments), and how many pictures at a time. */
export const SUMMARY_READS = 60;
const PICTURE_READS = 4;

/** One prototype as the list shows it. */
export interface PrototypeRow {
	/** What its page is addressed by: the bundle's name, or an older one's id. */
	key: string;
	id: string;
	title: string;
	/** Its bundle's folder in the project; null for an older one, which has none to move or show. */
	path: string | null;
	/** Its picture (a data URL or a file address); null: none yet. */
	image: string | null;
	/** "2 rounds · 4 screens"; empty until its manifest is read. */
	meta: string;
	state: { label: string; tone: "" | "info" | "warning" | "danger" | "outline" } | null;
	/** The item it was made in (`SHED-41`). */
	madeBy: string | null;
	updatedAt: string | null;
	archived: boolean;
	/** The manifest could not be read: what is wrong with it. */
	broken: string | null;
}

interface Read {
	manifest: PrototypeManifestV2 | null;
	error: string | null;
	/** When the manifest was last written; the index's own time is when the project was last listed. */
	updatedAt: string | null;
}

/** "onboarding.yproto" → "onboarding". */
export const bundleKey = (o: Pick<ObjectSummaryDto, "name">): string => o.name.replace(/\.yproto$/, "");

/** Where a prototype stands, in a few words; null until its manifest is read. */
function stateOf(o: { archived: boolean; broken: string | null; screens: number | null; comments: number }): PrototypeRow["state"] {
	if (o.broken) return { label: "Cannot be read", tone: "danger" };
	if (o.archived) return { label: "Archived", tone: "outline" };
	if (o.screens === null) return null;
	if (o.screens === 0) return { label: "No screens yet", tone: "outline" };
	return o.comments ? { label: plural(o.comments, "open comment"), tone: "warning" } : { label: "In review", tone: "info" };
}

/** A bundle's row, from its index entry and (when it was read) its manifest. */
export function bundleRow(o: ObjectSummaryDto, read: Read | null, comments = 0, image: string | null = null): PrototypeRow {
	const s = read?.manifest ? protoSummary(read.manifest) : null;
	const broken = read?.error ?? (o.broken ? "Open it to see why." : null);
	const archived = o.deleted || !!o.archived;
	return {
		key: bundleKey(o),
		id: o.id,
		title: o.title || read?.manifest?.title || bundleKey(o),
		path: o.path,
		image,
		meta: s ? `${plural(s.rounds, "round")} · ${plural(s.screens, "screen")}` : "",
		state: stateOf({ archived, broken, screens: s?.screens ?? null, comments }),
		madeBy: o.madeBy,
		updatedAt: read?.updatedAt ?? null,
		archived,
		broken,
	};
}

/** The row of a prototype made before bundles. */
export function olderRow(p: PrototypeLibraryEntry, image: string | null): PrototypeRow {
	return { key: p.id, id: p.id, title: p.title || "Untitled prototype", path: null, image, meta: p.round ? plural(p.round, "round") : "", state: stateOf({ archived: p.archived, broken: null, screens: p.round ? 1 : 0, comments: 0 }), madeBy: null, updatedAt: null, archived: p.archived, broken: null };
}

/** The rows shown: by the search, archived ones only when asked; the last changed first, older ones after. */
export function shownRows(rows: readonly PrototypeRow[], filter: { query: string; archived: boolean }): PrototypeRow[] {
	const q = filter.query.trim().toLowerCase();
	return rows
		.filter((r) => (filter.archived || !r.archived) && (!q || [r.title, r.key, r.madeBy ?? ""].some((t) => t.toLowerCase().includes(q))))
		.toSorted((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "") || a.title.localeCompare(b.title));
}

/** "Updated 3h ago · AL-41". */
export function rowWhen(row: PrototypeRow, now = Date.now()): string {
	return [row.updatedAt ? `Updated ${timeAgo(row.updatedAt, { now })}` : null, row.madeBy].filter(Boolean).join(" · ");
}

export class PrototypesListState {
	rows = $state.raw<PrototypeRow[]>([]);
	/** Something is known to show: this time's answer, or the last one. */
	loaded = $state(false);
	error = $state<string | null>(null);
	query = $state("");
	archived = $state(false);

	#seq = 0;
	#project: string | null = null;

	constructor(private readonly client: PrototypesClient) {}

	readonly shown = $derived(shownRows(this.rows, { query: this.query, archived: this.archived }));
	readonly archivedCount = $derived(this.rows.filter((r) => r.archived).length);

	get filtered(): boolean {
		return this.query.trim() !== "";
	}

	async load(project: string): Promise<void> {
		const seq = ++this.#seq;
		const key = `prototypes:${project}`;
		if (project !== this.#project) {
			this.#project = project;
			const last = recall<PrototypeRow[]>(key);
			this.rows = last ?? [];
			this.loaded = !!last;
		}
		this.error = null;
		try {
			const [bundles, older] = await Promise.all([this.client.bundles(project), this.client.library(project).catch((): PrototypeLibraryEntry[] => [])]);
			if (seq !== this.#seq) return;
			const bundled = new Set(bundles.map((b) => b.refId));
			const rest = older.filter((p) => !bundled.has(p.id)).map((p) => olderRow(p, p.image ? this.client.workspaceFileUrl(project, p.image) : null));
			// The manifests before anything shows: they say when each changed, and so the order, which then stays.
			const looked = bundles.slice(0, SUMMARY_READS);
			const [reads, comments] = await Promise.all([Promise.all(looked.map((b) => this.#read(b))), Promise.all(looked.map((b) => this.client.openComments(b.id).catch(() => 0)))]);
			if (seq !== this.#seq) return;
			// A card seen before keeps its picture until that is read again.
			const known = new Map(this.rows.map((r) => [r.id, r.image]));
			this.rows = remember(key, [...bundles.map((b, i) => bundleRow(b, reads[i] ?? null, comments[i], known.get(b.id) ?? null)), ...rest]);
			this.loaded = true;
			const wanted = bundles.flatMap((b, i) => (reads[i]?.manifest ? [{ id: b.id, manifest: reads[i].manifest }] : []));
			const next = async (): Promise<void> => {
				const one = wanted.shift();
				if (!one) return;
				const image = await this.#picture(one.id, one.manifest);
				if (seq !== this.#seq) return;
				if (image && image !== known.get(one.id)) this.rows = remember(key, this.rows.map((r) => (r.id === one.id ? { ...r, image } : r)));
				return next();
			};
			await Promise.all(Array.from({ length: PICTURE_READS }, next));
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) this.loaded = true;
		}
	}

	/** Takes a card away before the next reading (it was moved to the trash). */
	drop(id: string): void {
		this.#seq++;
		this.rows = this.rows.filter((r) => r.id !== id);
		if (this.#project) remember(`prototypes:${this.#project}`, this.rows);
	}

	async #read(o: ObjectSummaryDto): Promise<Read> {
		try {
			const file = await this.client.file(o.id, "prototype.json");
			const read = readProtoManifest(JSON.parse(file.content));
			const updatedAt = file.mtimeMs ? new Date(file.mtimeMs).toISOString() : null;
			return read.ok ? { manifest: read.manifest, error: null, updatedAt } : { manifest: null, error: read.error, updatedAt };
		} catch (err) {
			return { manifest: null, error: errorText(err), updatedAt: null };
		}
	}

	/** The newest round's first screen. */
	async #picture(id: string, manifest: PrototypeManifestV2): Promise<string | null> {
		const current = manifest.rounds.toSorted((a, b) => b.round - a.round)[0]!;
		const first = current.tracks.find((t) => t.kind === "screen")?.clips.toSorted((a, b) => a.startMs - b.startMs)[0];
		const path = first ? (first.kind === "image" ? first.src : first.image) : undefined;
		return path ? this.client.file(id, path).then((f) => (f.truncated ? null : dataUrl(f, mimeOf(path))), () => null) : null;
	}
}
