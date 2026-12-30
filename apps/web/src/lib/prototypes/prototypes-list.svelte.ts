/**
 * The Prototypes list (A44): a project's prototypes in one list, the `.yproto` bundles of its `.yard/prototypes`
 * folder and the ones still kept as blocks of its canvas (until A76 moves them), each with its picture, its rounds and
 * screens. Made by `routes/(app)/[org]/[scope]/prototypes/+page.svelte` and handed to `PrototypesList`.
 */
import { plural, timeAgo } from "@yard/shared";
import { protoSummary, readProtoManifest, type PrototypeManifestV2 } from "@yard/shared/objects";
import { errorText } from "#lib/format/nav.ts";
import { dataUrl, mimeOf, type ObjectSummaryDto, type PrototypeLibraryEntry, type PrototypesClient } from "./client.ts";

/** How many bundles have their manifest read for the list (each is one request). */
export const SUMMARY_READS = 24;

export type PrototypeSource = "bundle" | "canvas";
export type SourceFilter = "all" | PrototypeSource;

/** One prototype as the list shows it. */
export interface PrototypeRow {
	/** What its page is addressed by: the bundle's name, or the block id. */
	key: string;
	id: string;
	title: string;
	source: PrototypeSource;
	/** Its picture (a data URL or a file address); null: none yet. */
	image: string | null;
	/** "Round 2 · 4 screens · 0:20". */
	meta: string;
	/** The item it was made in (`SHED-41`). */
	madeBy: string | null;
	updatedAt: string | null;
	archived: boolean;
	/** The manifest could not be read: what is wrong with it. */
	broken: string | null;
}

/** "onboarding.yproto" → "onboarding". */
export const bundleKey = (o: Pick<ObjectSummaryDto, "name">): string => o.name.replace(/\.yproto$/, "");

/** "0:20", "1:05:00". */
export function clock(ms: number): string {
	const s = Math.max(0, Math.round(ms / 1000));
	const h = Math.floor(s / 3600);
	const m = Math.floor((s % 3600) / 60);
	const sec = String(s % 60).padStart(2, "0");
	return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/** A bundle's row, from its index entry and (when it was read) its manifest. */
export function bundleRow(o: ObjectSummaryDto, read: { manifest: PrototypeManifestV2 | null; error: string | null; image: string | null } | null): PrototypeRow {
	let meta = o.broken ? "Broken: open it to see why" : "Prototype";
	if (read?.manifest) {
		const s = protoSummary(read.manifest);
		const round = Math.max(...read.manifest.rounds.map((r) => r.round));
		meta = [`Round ${round}`, plural(s.screens, "screen"), s.durationMs ? clock(s.durationMs) : null].filter(Boolean).join(" · ");
	}
	return { key: bundleKey(o), id: o.id, title: o.title || read?.manifest?.title || bundleKey(o), source: "bundle", image: read?.image ?? null, meta, madeBy: o.madeBy, updatedAt: o.updatedAt, archived: o.deleted, broken: read?.error ?? (o.broken ? "broken" : null) };
}

/** A prototype that is still a canvas block. */
export function canvasRow(p: PrototypeLibraryEntry, image: string | null): PrototypeRow {
	return { key: p.id, id: p.id, title: p.title || "Untitled prototype", source: "canvas", image, meta: p.round ? `Round ${p.round} · on the canvas` : "Being made · on the canvas", madeBy: null, updatedAt: null, archived: p.archived, broken: null };
}

/** The rows shown: by source, by the search, archived ones only when asked; newest first, canvas blocks after. */
export function shownRows(rows: readonly PrototypeRow[], filter: { source: SourceFilter; query: string; archived: boolean }): PrototypeRow[] {
	const q = filter.query.trim().toLowerCase();
	return rows
		.filter((r) => (filter.source === "all" || r.source === filter.source) && (filter.archived || !r.archived) && (!q || r.title.toLowerCase().includes(q) || r.key.toLowerCase().includes(q) || (r.madeBy ?? "").toLowerCase().includes(q)))
		.toSorted((a, b) => (a.source === b.source ? (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "") : a.source === "bundle" ? -1 : 1));
}

/** "Changed 3 h ago", "Made by SHED-41". */
export function rowWhen(row: PrototypeRow, now = Date.now()): string {
	return [row.madeBy ? `Made by ${row.madeBy}` : null, row.updatedAt ? timeAgo(row.updatedAt, { now }) : null].filter(Boolean).join(" · ");
}

export class PrototypesListState {
	rows = $state.raw<PrototypeRow[]>([]);
	loaded = $state(false);
	loading = $state(false);
	error = $state<string | null>(null);
	/** The library (canvas blocks) could not be read: the bundles still show. */
	libraryError = $state<string | null>(null);
	source = $state<SourceFilter>("all");
	query = $state("");
	archived = $state(false);

	#seq = 0;

	constructor(
		private readonly project: () => string | null,
		private readonly client: PrototypesClient,
	) {}

	get shown(): PrototypeRow[] {
		return shownRows(this.rows, { source: this.source, query: this.query, archived: this.archived });
	}

	get filtered(): boolean {
		return this.source !== "all" || this.query.trim() !== "";
	}

	/** How many of each source, for the filter. */
	get counts(): Record<SourceFilter, number> {
		const live = this.rows.filter((r) => this.archived || !r.archived);
		return { all: live.length, bundle: live.filter((r) => r.source === "bundle").length, canvas: live.filter((r) => r.source === "canvas").length };
	}

	async load(): Promise<void> {
		const project = this.project();
		const seq = ++this.#seq;
		if (!project) {
			this.rows = [];
			this.loaded = true;
			return;
		}
		this.loading = true;
		this.error = null;
		this.libraryError = null;
		try {
			const [bundles, library] = await Promise.all([
				this.client.bundles(project),
				this.client.library(project).catch((err) => {
					this.libraryError = errorText(err);
					return [] as PrototypeLibraryEntry[];
				}),
			]);
			if (seq !== this.#seq) return;
			const bundled = new Set(bundles.map((b) => b.refId));
			const canvas = library.filter((p) => !bundled.has(p.id)).map((p) => canvasRow(p, p.image ? this.client.workspaceFileUrl(project, p.image) : null));
			this.rows = [...bundles.map((b) => bundleRow(b, null)), ...canvas];
			this.loaded = true;
			// Each bundle's manifest, for its rounds, screens and picture: the rows fill in as they come.
			const reads = await Promise.all(bundles.slice(0, SUMMARY_READS).map((b) => this.#summary(b)));
			if (seq !== this.#seq) return;
			const byId = new Map(reads.map((r, i) => [bundles[i]!.id, r]));
			this.rows = this.rows.map((row) => (row.source === "bundle" && byId.has(row.id) ? bundleRow(bundles.find((b) => b.id === row.id)!, byId.get(row.id)!) : row));
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) {
				this.loading = false;
				this.loaded = true;
			}
		}
	}

	async #summary(o: ObjectSummaryDto): Promise<{ manifest: PrototypeManifestV2 | null; error: string | null; image: string | null }> {
		try {
			const file = await this.client.file(o.id, "prototype.json");
			const read = readProtoManifest(JSON.parse(file.content));
			if (!read.ok) return { manifest: null, error: read.error, image: null };
			const current = read.manifest.rounds.toSorted((a, b) => b.round - a.round)[0]!;
			const first = current.tracks.find((t) => t.kind === "screen")?.clips[0];
			const poster = first ? (first.kind === "image" ? first.src : first.image) : undefined;
			let image: string | null = null;
			if (poster) image = await this.client.file(o.id, poster).then((f) => dataUrl(f, mimeOf(poster)), () => null);
			return { manifest: read.manifest, error: null, image };
		} catch (err) {
			return { manifest: null, error: errorText(err), image: null };
		}
	}
}
