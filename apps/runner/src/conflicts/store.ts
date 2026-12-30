import { rmdirSync } from "node:fs";
import { newId } from "@yard/shared";
import { titleFromMarkdown } from "@yard/shared/doc";
import type { ConflictActor, ConflictRecord, ConflictResolution, DocRef, GitAuthor, WorkspaceAccount } from "@yard/shared/protocol";
import { ConflictRecord as ConflictSchema } from "@yard/shared/protocol";
import { containerDir, runtimePath } from "../fs/layout.ts";
import { statPath } from "../fs/ops.ts";
import { assertChildOfRoot } from "../fs/jail.ts";
import { safeList, safeRead, safeReadText, safeRemove, safeWrite } from "../fs/safe.ts";
import { withLock } from "../git/ops.ts";
import { log } from "../log.ts";
import { RpcError } from "../rpc.ts";
import { updateOriginBase, writeBlockBase } from "./bases.ts";

/**
 * Open conflicts of a workspace, kept on the runner beside the files they
 * are about: `~/.yard/conflicts/<id>/` (`~/.yard/runtime/conflicts/<id>/` on layout v2) holds `meta.json` and the three
 * versions (`base`, `ours`, `theirs`). Outside the history (it is
 * bookkeeping), but in the home, so it is synced and moves with it.
 */
const conflictsDir = (home: string) => runtimePath(home, "conflicts");
const ID = /^cfl_[0-9a-z]{26}$/;
const MAX = 64 * 1024 * 1024;

/** What to bring up to date once a conflict is settled: the starting point of the project copy that brought `theirs`. */
export interface FollowUp {
	blockBase?: { container: string; blockId: string };
	originBase?: { container: string; path: string };
}

interface Meta {
	record: ConflictRecord;
	/** One conflict per change: a newer conflict with the same key replaces the older one. */
	key: string | null;
	followUp: FollowUp;
}

export interface NewConflict {
	account: WorkspaceAccount;
	container: string | null;
	path: string;
	kind: ConflictRecord["kind"];
	source: ConflictRecord["source"];
	blockId?: string | null;
	ours: ConflictActor;
	theirs: ConflictActor;
	base: Buffer | string | null;
	oursData: Buffer | string;
	theirsData: Buffer | string;
	key?: string;
	followUp?: FollowUp;
}

export interface ConflictStoreDeps {
	emitOpened(record: ConflictRecord): void;
	emitResolved(workspaceId: string, id: string, resolution: "ours" | "theirs" | "both" | "merged" | "superseded", by: string | null): void;
	/** Gives a file the runner wrote to the workspace user. */
	chown(abs: string, account: WorkspaceAccount): void;
	/** Writes out what the canvas has not written yet, so the result is written over the text that was on screen. */
	flush(ref: DocRef): Promise<void>;
	/** The canvas picks up what was written (a note file) and the change is committed; resolves to the new head. */
	commit(ref: DocRef, message: string, author: GitAuthor): Promise<string | null>;
	changed(account: WorkspaceAccount, container: string | null, paths: string[]): void;
}

export class ConflictStore {
	constructor(private readonly deps: ConflictStoreDeps) {}

	private meta(account: WorkspaceAccount, id: string): Meta | null {
		if (!ID.test(id)) return null;
		try {
			const parsed = JSON.parse(safeReadText(account.home, `${conflictsDir(account.home)}/${id}/meta.json`) ?? "") as Meta;
			const record = ConflictSchema.safeParse(parsed.record);
			return record.success && record.data.workspaceId === account.workspaceId ? { record: record.data, key: typeof parsed.key === "string" ? parsed.key : null, followUp: parsed.followUp ?? {} } : null;
		} catch {
			return null;
		}
	}

	private metas(account: WorkspaceAccount): Meta[] {
		return safeList(account.home, conflictsDir(account.home))
			.flatMap((id) => this.meta(account, id) ?? [])
			.sort((a, b) => a.record.createdAt.localeCompare(b.record.createdAt));
	}

	list(account: WorkspaceAccount): ConflictRecord[] {
		return this.metas(account).map((m) => m.record);
	}

	/** The open conflict about this file, if there is one. */
	at(account: WorkspaceAccount, container: string | null, path: string): ConflictRecord | null {
		return this.list(account).find((r) => r.container === container && r.path === path) ?? null;
	}

	private write(account: WorkspaceAccount, rel: string, data: Buffer | string): void {
		this.deps.chown(safeWrite(account.home, rel, data), account);
	}

	/** Records a conflict and keeps all three versions. A conflict about the same change that is still open is replaced. */
	create(input: NewConflict): Promise<ConflictRecord> {
		const { account } = input;
		return withLock(`conflicts:${account.workspaceId}`, async () => {
			if (input.key) {
				for (const old of this.metas(account).filter((m) => m.key === input.key)) {
					this.drop(account, old.record.id);
					this.deps.emitResolved(account.workspaceId, old.record.id, "superseded", null);
				}
			}
			const record: ConflictRecord = {
				id: newId("cfl"),
				workspaceId: account.workspaceId,
				container: input.container,
				path: input.path,
				title: titleOf(input),
				kind: input.kind,
				source: input.source,
				blockId: input.blockId ?? null,
				ours: input.ours,
				theirs: input.theirs,
				hasBase: input.base !== null,
				createdAt: new Date().toISOString(),
			};
			const dir = `${conflictsDir(account.home)}/${record.id}`;
			if (input.base !== null) this.write(account, `${dir}/base`, input.base);
			this.write(account, `${dir}/ours`, input.oursData);
			this.write(account, `${dir}/theirs`, input.theirsData);
			this.write(account, `${dir}/meta.json`, `${JSON.stringify({ record, key: input.key ?? null, followUp: input.followUp ?? {} } satisfies Meta, null, 2)}\n`);
			log.info("conflict_opened", { workspaceId: account.workspaceId, id: record.id, path: record.path, source: record.source, kind: record.kind });
			this.deps.emitOpened(record);
			return record;
		});
	}

	private drop(account: WorkspaceAccount, id: string): void {
		for (const name of ["base", "ours", "theirs", "proposal", "meta.json"]) safeRemove(account.home, `${conflictsDir(account.home)}/${id}/${name}`);
		// The emptied directory itself: removed by name, never followed.
		try {
			const abs = assertChildOfRoot(account.home, `${conflictsDir(account.home)}/${id}`);
			rmdirSync(abs);
		} catch {
			// Not empty (something else was put there) or already gone: left alone.
		}
	}

	private blob(account: WorkspaceAccount, id: string, side: "base" | "ours" | "theirs"): Buffer | null {
		return safeRead(account.home, `${conflictsDir(account.home)}/${id}/${side}`, MAX);
	}

	/** What is in the file now: `ours` is that, not what it was when the conflict began (someone may have edited it since). */
	private async current(account: WorkspaceAccount, record: ConflictRecord): Promise<Buffer | null> {
		await this.deps.flush({ workspaceId: account.workspaceId, container: record.container }).catch(() => {});
		return safeRead(record.container ? containerDir(account, record.container) : account.home, record.path, MAX);
	}

	async read(account: WorkspaceAccount, id: string): Promise<{ conflict: ConflictRecord; base: string | null; ours: string | null; theirs: string | null; proposal: string | null }> {
		const meta = this.meta(account, id);
		if (!meta) throw new RpcError("not_found", "That conflict is not open any more.");
		const text = (side: "base" | "ours" | "theirs") => (meta.record.kind === "text" ? (this.blob(account, id, side)?.toString("utf8") ?? null) : null);
		const now = meta.record.kind === "text" ? await this.current(account, meta.record) : null;
		const proposal = meta.record.kind === "text" ? (safeRead(account.home, `${conflictsDir(account.home)}/${id}/proposal`, MAX)?.toString("utf8") ?? null) : null;
		return { conflict: meta.record, base: text("base"), ours: now?.toString("utf8") ?? text("ours"), theirs: text("theirs"), proposal };
	}

	async readBlob(account: WorkspaceAccount, id: string, side: "base" | "ours" | "theirs"): Promise<{ content: string; size: number }> {
		const meta = this.meta(account, id);
		if (!meta) throw new RpcError("not_found", "That conflict is not open any more.");
		const data = side === "ours" ? ((await this.current(account, meta.record)) ?? this.blob(account, id, side)) : this.blob(account, id, side);
		if (data === null) throw new RpcError("not_found", "That version is not known.");
		return { content: data.toString("base64"), size: data.length };
	}

	/** Settles a conflict: writes what was decided, brings the project's starting point up to date, commits, and forgets the versions. */
	resolve(account: WorkspaceAccount, id: string, resolution: ConflictResolution, author: GitAuthor): Promise<{ path: string; keptAs: string | null; sha: string | null }> {
		return withLock(`conflicts:${account.workspaceId}`, async () => {
			const meta = this.meta(account, id);
			if (!meta) throw new RpcError("not_found", "That conflict is not open any more.");
			const { record } = meta;
			const root = record.container ? containerDir(account, record.container) : account.home;
			const theirs = this.blob(account, id, "theirs");
			if (theirs === null) throw new RpcError("conflict_unreadable", "The other version of this file could not be read.");
			const ref = { workspaceId: account.workspaceId, container: record.container };
			await this.deps.flush(ref).catch((err) => log.warn("conflict_flush_failed", { id, error: String(err) }));
			let keptAs: string | null = null;
			let how: "ours" | "theirs" | "both" | "merged";
			if ("content" in resolution) {
				if (record.kind !== "text") throw new RpcError("invalid_params", "Only text can be merged by hand. Pick one version or keep both.");
				this.deps.chown(safeWrite(root, record.path, resolution.content), account);
				how = "merged";
			} else if (resolution.pick === "theirs") {
				this.deps.chown(safeWrite(root, record.path, theirs), account);
				how = "theirs";
			} else if (resolution.pick === "both") {
				keptAs = freeName(root, record.path);
				this.deps.chown(safeWrite(root, keptAs, theirs), account);
				how = "both";
			} else how = "ours";

			// Whatever was decided, the version the project brought has been dealt with: later changes there start from it.
			const { blockBase, originBase } = meta.followUp;
			try {
				if (blockBase) writeBlockBase(containerDir(account, blockBase.container), blockBase.blockId, theirs, (abs) => this.deps.chown(abs, account));
				if (originBase) updateOriginBase(containerDir(account, originBase.container), originBase.path, theirs, (abs) => this.deps.chown(abs, account));
			} catch (err) {
				log.warn("conflict_base_update_failed", { id, error: String(err) });
			}
			this.drop(account, id);
			this.deps.changed(account, record.container, keptAs ? [record.path, keptAs] : [record.path]);
			const name = record.path.split("/").pop() ?? record.path;
			const words = { ours: "kept the current version", theirs: `took ${record.theirs.name}'s version`, both: `kept both (${keptAs?.split("/").pop()})`, merged: "merged" }[how];
			const sha = await this.deps.commit(ref, `Resolved conflict in ${name}: ${words}`, author).catch((err) => {
				log.warn("conflict_commit_failed", { id, error: String(err) });
				return null;
			});
			this.deps.emitResolved(account.workspaceId, id, how, author.name);
			return { path: record.path, keptAs, sha };
		});
	}
}

/** A note goes by its title (the first line of its text); other files by their name. */
function titleOf(input: NewConflict): string | null {
	if (!input.blockId || !/(^|\/)(canvas\/[^/]+|spec)\.md$/.test(input.path)) return null;
	const text = typeof input.oursData === "string" ? input.oursData : input.oursData.toString("utf8");
	return titleFromMarkdown(text, "").slice(0, 200) || null;
}

/** A name beside `path` that is free: `plan-2.md`, `plan-3.md`, … */
export function freeName(root: string, path: string): string {
	const slash = path.lastIndexOf("/");
	const dir = slash >= 0 ? path.slice(0, slash + 1) : "";
	const name = path.slice(slash + 1);
	const dot = name.lastIndexOf(".");
	const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
	for (let n = 2; ; n++) {
		const candidate = `${dir}${stem}-${n}${ext}`;
		if (!statPath(root, candidate)) return candidate;
	}
}
