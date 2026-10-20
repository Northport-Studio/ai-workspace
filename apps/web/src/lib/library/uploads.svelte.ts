/**
 * A library's Uploads: everything people uploaded, pasted or dropped (and what came in with a message), newest first,
 * grouped by day. Nothing is filed for anyone: a row is moved to a folder, to its kind's group or into a doc, and
 * stays listed (dimmed, saying where it went) until "Not moved yet" hides it. Moving keeps a block's id, so every doc
 * and chat that uses it keeps working.
 */
import { type Block, fileGroupOf, FILE_GROUP_LABELS, folderCounts, type FileGroupId } from "@yard/shared/canvas";
import type { IconName, MoveToOption, UploadRow } from "@yard/shared/ui";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { relativeTime } from "#lib/workspace/time.ts";
import { blockIcon, formatBytes, type LibraryState } from "./library.svelte.ts";
import type { DocChatsState } from "./doc-chats.svelte.ts";

/** What a block is, for the kind filter. */
export const UPLOAD_KINDS = ["all", "images", "files", "notes", "links"] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];
const KIND_OF: Record<string, UploadKind> = { image: "images", file: "files", note: "notes", link: "links" };

const extOf = (name: string): string => (name.includes(".") ? (name.split(".").pop() ?? "").toUpperCase().slice(0, 5) : "");
const isUpload = (block: Block): boolean => block.filed === false || (!!block.cameFrom && block.cameFrom.via !== "agent");

/** The day a row is listed under: Today, Yesterday, or the date. */
export function dayOf(iso: string | undefined, now = new Date()): string {
	if (!iso) return "Earlier";
	const at = new Date(iso);
	const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
	const days = Math.round((start(now) - start(at)) / 86_400_000);
	if (days <= 0) return "Today";
	if (days === 1) return "Yesterday";
	return at.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
}

export class UploadsState {
	query = $state("");
	kind = $state<UploadKind>("all");
	/** "Not moved yet": the moved ones are hidden. */
	notMoved = $state(false);
	selected = $state.raw<ReadonlySet<string>>(new Set());
	/** Move to… is open: for these rows, hanging from this element. */
	moving = $state.raw<{ ids: string[]; anchor: HTMLElement } | null>(null);
	moveQuery = $state("");
	/** "New folder…" is being named. */
	naming = $state(false);
	newFolder = $state("");
	/** Delete is being confirmed, for these rows. */
	deleting = $state.raw<string[] | null>(null);

	constructor(
		readonly session: WorkspaceSession,
		readonly library: LibraryState,
		readonly chats: DocChatsState,
	) {}

	get uploads(): Block[] {
		return this.library.canvas.blocks.filter((b) => !b.archived && isUpload(b)).sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
	}

	cameFrom(block: Block): string {
		const from = block.cameFrom;
		const doc = from?.docId ? this.library.docs.find((d) => d.id === from.docId)?.title || "a doc" : null;
		switch (from?.via) {
			case "composer": {
				const doing = from.mode === "work" ? "working" : from.mode === "prototype" ? "prototyping" : from.mode === "spec" ? "writing a spec" : from.mode === "refine" ? "refining" : "asking";
				return doc ? `Composer, ${doing} on ${doc}` : `Composer, ${doing}`;
			}
			case "side":
				return doc ? `Dropped on ${doc}` : "Dropped on the side";
			case "paste":
				return "Pasted into the composer";
			case "upload":
				return "Uploaded here";
			case "canvas": {
				const canvas = from.sheetId ? this.session.sheets?.byId(from.sheetId) : undefined;
				return canvas ? `Added on the canvas ${canvas.name}` : "Added on a canvas";
			}
			case "agent":
				return "The agent";
			default:
				return "Added to the library";
		}
	}

	usedIn(block: Block): string {
		const uses: string[] = [];
		const chatId = block.cameFrom?.chatId;
		if (chatId) {
			const chat = this.session.chatTabs.chats.find((c) => c.id === chatId);
			uses.push(`Chat · ${chat?.title || "a chat"}`);
		}
		for (const doc of this.library.placedIn(block.id)) uses.push(`Doc · ${doc.title || "Untitled"}`);
		for (const project of this.library.canvas.projectsOf(block.id)) uses.push(`Project · ${project.title}`);
		return uses.length ? uses.join(", ") : "Not used yet";
	}

	/** Where a moved row went: "In Images", "In Research › interviews". */
	whereNow(block: Block): string | null {
		if (block.filed === false) return null;
		if (block.folder) return `In ${block.folder.split("/").join(" › ")}`;
		const group = fileGroupOf({ ...block, filed: true } as Block);
		return group ? `In ${FILE_GROUP_LABELS[group]}` : "Moved";
	}

	row(block: Block): UploadRow {
		const name = this.library.titleOf(block);
		const ext = extOf(name) || (block.type === "note" ? "MD" : block.type === "link" ? "URL" : "");
		const size = block.type === "file" ? formatBytes(block.size) : "";
		const transcript = block.type === "note" && /^Transcript of /.test(name);
		return {
			id: block.id,
			name,
			kind: ext,
			icon: blockIcon(block),
			thumb: block.type === "image" && block.file ? this.session.fileUrl(block.file) : undefined,
			detail: [ext, size, transcript ? "transcribed" : ""].filter(Boolean).join(" · ") || (block.type === "link" ? block.url.replace(/^https?:\/\//, "") : ""),
			cameFrom: this.cameFrom(block),
			usedIn: this.usedIn(block),
			moved: this.whereNow(block),
			uploading: "uploading" in block && !!block.uploading,
		};
	}

	/** The rows on screen, by day. */
	get days(): { day: string; rows: UploadRow[] }[] {
		const q = this.query.trim().toLowerCase();
		const now = new Date();
		const out: { day: string; rows: UploadRow[] }[] = [];
		for (const block of this.uploads) {
			if (this.kind !== "all" && KIND_OF[block.type] !== this.kind) continue;
			if (this.notMoved && block.filed !== false) continue;
			const row = this.row(block);
			if (q && !row.name.toLowerCase().includes(q)) continue;
			const day = dayOf(block.createdAt, now);
			const group = out.find((g) => g.day === day);
			if (group) group.rows.push(row);
			else out.push({ day, rows: [row] });
		}
		return out;
	}

	toggle(id: string): void {
		const next = new Set(this.selected);
		if (!next.delete(id)) next.add(id);
		this.selected = next;
	}

	// ── Delete ─────────────────────────────────────────────────────────────

	askDelete(ids: string[]): void {
		if (this.library.readOnly || !ids.length) return;
		this.moving = null;
		this.deleting = ids;
	}

	/** What the confirm says: the one row's name, and what uses the rows (a doc that placed one loses it). */
	get deleteSummary(): { title: string; used: string[] } | null {
		const ids = this.deleting;
		if (!ids) return null;
		const blocks = ids.flatMap((id) => this.library.canvas.byId.get(id) ?? []);
		const used = blocks.map((b) => this.usedIn(b)).filter((u) => u !== "Not used yet");
		return { title: blocks.length === 1 ? this.library.titleOf(blocks[0]!) : `${blocks.length} files`, used };
	}

	/** Deletes the rows' blocks: one undo step, and the toast's Undo brings them back. */
	confirmDelete(): void {
		const ids = this.deleting;
		this.deleting = null;
		if (!ids || this.library.readOnly) return;
		const canvas = this.library.canvas;
		canvas.deleteBlocks(ids);
		this.selected = new Set([...this.selected].filter((id) => !ids.includes(id)));
		this.session.toast(`Deleted ${ids.length === 1 ? "1 file" : `${ids.length} files`}.`, "default", { label: "Undo", run: () => canvas.undo() });
	}

	// ── Move to… ─────────────────────────────────────────────────────────

	openMove(ids: string[], anchor: HTMLElement): void {
		if (!ids.length) return;
		this.moving = { ids, anchor };
		this.moveQuery = "";
		this.naming = false;
		this.newFolder = "";
	}

	/** The kind's group a block goes to by default ("Images · for the picture"). */
	#kindGroup(block: Block): FileGroupId | null {
		return fileGroupOf({ ...block, filed: true, folder: undefined } as Block);
	}

	get moveOptions(): { suggested: MoveToOption[]; folders: MoveToOption[]; docs: MoveToOption[] } {
		const moving = this.moving;
		if (!moving) return { suggested: [], folders: [], docs: [] };
		const blocks = moving.ids.flatMap((id) => this.library.canvas.byId.get(id) ?? []);
		const filed = this.library.canvas.blocks.filter((b) => !b.archived && b.filed !== false);
		const q = this.moveQuery.trim().toLowerCase();
		const match = (label: string) => !q || label.toLowerCase().includes(q);
		const suggested: MoveToOption[] = [];
		// Where files like these already are: the folder holding most blocks of the same kind and extension.
		const first = blocks[0];
		if (first) {
			const ext = extOf(this.library.titleOf(first));
			const like = filed.filter((b) => b.folder && b.type === first.type && (!ext || extOf(this.library.titleOf(b)) === ext));
			const byFolder = new Map<string, number>();
			for (const b of like) byFolder.set(b.folder!, (byFolder.get(b.folder!) ?? 0) + 1);
			const best = [...byFolder.entries()].sort((a, b) => b[1] - a[1])[0];
			if (best) suggested.push({ id: `folder:${best[0]}`, icon: "folder", label: best[0].split("/").join(" › "), note: `where the other ${best[1]} ${best[1] === 1 ? "is" : "are"}` });
			const group = this.#kindGroup(first);
			if (group && group !== "uploads") suggested.push({ id: `group:${group}`, icon: blockIcon(first), label: FILE_GROUP_LABELS[group], note: `for the ${first.type === "image" ? "picture" : first.type === "note" ? "note" : first.type === "link" ? "link" : "file"}` });
		}
		const counts = folderCounts(filed);
		const groups = this.library.groups.filter((g) => !["uploads", "research", "projects", "repos", "prototypes", "specs", "monitors", "stats"].includes(g.id));
		const folders: MoveToOption[] = [
			...groups.map((g) => ({ id: `group:${g.id}`, icon: (g.id === "images" ? "image" : g.id === "notes" ? "note" : g.id === "links" ? "link" : g.id === "code" ? "code" : "file") as IconName, label: g.label, note: String(g.count) })),
			...counts
				.filter((c) => !c.folder.includes("/"))
				.map((c) => {
					const inner = counts.filter((o) => o.folder.startsWith(`${c.folder}/`) && o.folder.split("/").length === c.folder.split("/").length + 1).length;
					return { id: `folder:${c.folder}`, icon: "folder" as IconName, label: c.folder, note: inner ? `${inner} folder${inner === 1 ? "" : "s"}` : String(c.count) };
				}),
			...(q ? counts.filter((c) => c.folder.includes("/")).map((c) => ({ id: `folder:${c.folder}`, icon: "folder" as IconName, label: c.folder.split("/").join(" › "), note: String(c.count) })) : []),
		];
		const docs: MoveToOption[] = this.library.docs.map((d) => ({ id: `doc:${d.id}`, icon: "file-text" as IconName, label: d.title || "Untitled", note: "place in it" }));
		return { suggested: suggested.filter((o) => match(o.label)), folders: folders.filter((o) => match(o.label)), docs: q ? docs.filter((o) => match(o.label)) : [] };
	}

	/** Moves the rows: into a folder, to their kind's group, or into a doc (placed there, filed by kind). */
	move(optionId: string): void {
		const moving = this.moving;
		if (!moving) return;
		const ids = moving.ids;
		const [kind, ...rest] = optionId.split(":");
		const target = rest.join(":");
		if (kind === "folder") this.library.file(ids, target);
		else if (kind === "group") this.library.file(ids, null);
		else if (kind === "doc") {
			this.library.file(ids, null);
			this.library.place(ids, "end", target);
		}
		const where = kind === "folder" ? target.split("/").join(" › ") : kind === "group" ? (FILE_GROUP_LABELS[target as FileGroupId] ?? target) : (this.library.docs.find((d) => d.id === target)?.title ?? "the doc");
		this.session.toast(`Moved ${ids.length === 1 ? "1 file" : `${ids.length} files`} to ${where}. Every doc and chat that uses ${ids.length === 1 ? "it" : "them"} keeps working.`);
		this.moving = null;
		this.selected = new Set([...this.selected].filter((id) => !ids.includes(id)));
	}

	/**
	 * "New folder…": named, made by moving the rows into it. Lowercase with dashes, as the library's rules say; a folder
	 * that exists by another case is that folder (Research stays Research).
	 */
	makeFolder(): void {
		const existing = folderCounts(this.library.canvas.blocks).map((c) => c.folder);
		let path = "";
		for (const raw of this.newFolder.trim().split("/")) {
			const part = raw
				.toLowerCase()
				.replace(/[^a-z0-9 ._-]+/g, "")
				.trim()
				.replace(/\s+/g, "-");
			if (!part) continue;
			const next = path ? `${path}/${part}` : part;
			const known = existing.find((folder) => folder.toLowerCase() === next.toLowerCase()) ?? (next === "research" ? "Research" : null);
			path = known ?? next;
		}
		if (!path) return;
		this.move(`folder:${path}`);
	}
}
