import { mkdirSync } from "node:fs";
import { join, posix } from "node:path";
import { ConflictStore } from "../conflicts/store.ts";
import { DocStore } from "../doc/store.ts";
import { resolveRoot, sheetPath } from "../fs/layout.ts";
import { YARD_AUTHOR } from "../git/ops.ts";
import { log } from "../log.ts";
import type { Runner, RunnerOptions } from "../runner.ts";
import { stateFile } from "../state.ts";
import { SyncEngine } from "../sync/engine.ts";

/** Bucket sync of every workspace: its files, and a bundle of its history repo when that moved on. */
export function createSyncEngine(this: Runner, stateDir: string): SyncEngine {
	const bundled = stateFile(stateDir, "bundles", { heads: {} as Record<string, string> });
	return new SyncEngine({
		stateDir,
		held: (workspaceId) => !!this.recovery.get().held[workspaceId],
		homeMissing: (workspaceId) => {
			if (this.homeExpected(workspaceId)) this.api.emit("workspace.homeMissing", { workspaceId });
		},
		sign: (workspaceId, items) => this.api.call("storage.sign", { workspaceId, items }),
		bundle: async (account) => {
			const spec = await this.boxes.ensure(this.boxes.spec(account, null));
			const head = await this.gitOps.head(spec, account.home);
			const key = `${account.workspaceId}:workspace`;
			if (!head || bundled.get().heads[key] === head) return [];
			// A history that does not grow out of the backed-up one (a home re-initialised from nothing) must not replace it.
			const last = bundled.get().heads[key];
			if (last) {
				const related = await this.git.run(spec, account.home, ["merge-base", "--is-ancestor", last, head], { allowFail: true });
				if (related.code !== 0) {
					log.error("bundle_refused_unrelated", { workspaceId: account.workspaceId, last, head });
					return [];
				}
			}
			// Written through the box's run directory, which is outside the tracked tree.
			mkdirSync(join(spec.runDir, "bundles"), { recursive: true });
			this.accounts.chownTree(join(spec.runDir, "bundles"), account);
			const ok = await this.gitOps.bundle(spec, account.home, posix.join(this.driver.runPath(spec), "bundles", "workspace.bundle"));
			if (!ok) return [];
			return [
				{
					name: "workspace.bundle",
					file: join(spec.runDir, "bundles", "workspace.bundle"),
					uploaded: () =>
						bundled.update((s) => {
							s.heads[key] = head;
						}),
				},
			];
		},
		onDone: (workspaceId, uploaded) => this.api.emit("sync.done", { workspaceId, at: new Date().toISOString(), uploaded }),
	});
}

/** The live canvas documents of workspaces, projects and sheets, wired to git, the API and the conflict store. */
export function createDocStore(this: Runner, timings: RunnerOptions["docTimings"]): DocStore {
	return new DocStore({
		dirFor: (ref) => {
			const account = this.account(ref.workspaceId);
			if (ref.sheet && !ref.container) return { account, dir: this.sheetDir(account, ref.sheet) };
			return { account, dir: resolveRoot(account, ref.container ? { workspaceId: ref.workspaceId, scope: "container", container: ref.container } : { workspaceId: ref.workspaceId, scope: "workspace" }) };
		},
		chown: (path, account) => this.accounts.chownTree(path, account),
		// A sheet is part of the workspace's history repo: committed from the home (one lock for the repo), restored on its own directory only.
		commit: async (ref, dir, message, author) => this.commitHistory(await this.boxFor(ref), ref.sheet ? this.account(ref.workspaceId).home : dir, message, author),
		restore: async (ref, dir, sha, author) => (ref.sheet ? this.gitOps.restorePathTo(await this.boxFor(ref), this.account(ref.workspaceId).home, sha, sheetPath(ref.sheet), author) : this.gitOps.restoreTo(await this.boxFor(ref), dir, sha, author)),
		head: async (ref, dir) => this.gitOps.head(await this.boxFor(ref), dir),
		emitUpdate: (ref, update) => this.api.emit("doc.update", { ...ref, update }),
		emitDirty: (ref, changes, blocks) => this.api.emit("canvas.dirty", { ...ref, changes, blocks }),
		emitHistory: (ref, head) => this.api.emit("history.changed", { ...ref, head }),
		emitProgress: (ref, progress) => {
			if (ref.container) this.api.emit("container.progress", { workspaceId: ref.workspaceId, container: ref.container, progress });
		},
		emitReport: (ref, report) => {
			if (ref.container) this.api.emit("container.report", { workspaceId: ref.workspaceId, container: ref.container, report });
		},
		touched: (account) => this.sync.schedule(account),
		// Only the workspace's own home: a project directory vanishing is a different problem.
		rootGone: (ref) => {
			if (!ref.container && !ref.sheet && this.homeExpected(ref.workspaceId)) this.api.emit("workspace.homeMissing", { workspaceId: ref.workspaceId });
		},
		conflict: (ref, account, input) =>
			void this.conflicts
				.create({
					account,
					container: ref.container,
					// Conflicts are kept per workspace or project: a sheet's file is named from the workspace home.
					path: ref.sheet ? `${sheetPath(ref.sheet)}/${input.path}` : input.path,
					kind: "text",
					source: "canvas",
					blockId: input.blockId,
					ours: { kind: "person", name: input.author.name === YARD_AUTHOR.name ? "The canvas" : input.author.name },
					theirs: this.diskActor(ref.workspaceId, ref.container),
					base: input.base,
					oursData: input.ours,
					theirsData: input.theirs,
					key: `canvas:${ref.container ?? ""}:${ref.sheet ? `${sheetPath(ref.sheet)}/` : ""}${input.path}`,
				})
				.catch((err) => log.warn("conflict_record_failed", { path: input.path, error: String(err) })),
		timings,
	});
}

/** Conflicts kept for a person to resolve, committed with the canvas. */
export function createConflictStore(this: Runner): ConflictStore {
	return new ConflictStore({
		emitOpened: (conflict) => this.api.emit("conflict.opened", { workspaceId: conflict.workspaceId, conflict }),
		emitResolved: (workspaceId, id, resolution, by) => this.api.emit("conflict.resolved", { workspaceId, id, resolution, by }),
		chown: (path, account) => this.accounts.chownTree(path, account),
		flush: (ref) => this.docs.rescan(ref),
		// The canvas takes in what was written (a note) before the change is committed with everything else unsaved.
		commit: async (ref, message, author) => {
			await this.docs.rescan(ref);
			return this.docs.save(ref, message, author);
		},
		changed: (account, container, paths) => this.changed(account, container ? { workspaceId: account.workspaceId, scope: "container", container } : { workspaceId: account.workspaceId, scope: "workspace" }, paths),
	});
}
