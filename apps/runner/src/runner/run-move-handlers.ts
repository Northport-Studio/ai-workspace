import { isValidContainerSlug, mainWorktreeSlug } from "@yard/shared";
import { join } from "node:path";
import { checkpointRun, discardMove, packArgs, unpackArgs } from "../agent/checkpoint.ts";
import { resumeRun } from "../agent/resume.ts";
import { checkoutDir, isValidRepoSlug, repoDir, userHomeDir } from "../fs/layout.ts";
import { RpcError } from "../rpc.ts";
import type { Runner } from "../runner.ts";
import { exportWorkspace, importWorkspace } from "../workspace/transfer.ts";

/**
 * Moving a live run between machines (DM34, W46; `protocol/run-move.ts`): `run.checkpoint` and `run.pack` on the
 * machine the run was on, `run.unpack` and `run.restore` on the one it goes to. All of it runs in the workspace's box
 * (which sees the whole home), held for the length of the call so it is not stopped halfway.
 */
export function registerRunMoveHandlers(this: Runner): void {
	const r = this.registry;
	const box = async (workspaceId: string) => {
		const account = this.account(workspaceId);
		const spec = await this.boxes.ensure(this.boxes.spec(account, null));
		return { account, spec, release: this.boxes.hold(spec.id, { kind: "export", workspaceId, container: null }) };
	};
	const sessionDir = (home: string, chatId: string) => join(home, userHomeDir(home), ".yard", "agent-sessions", chatId);
	const checkContainer = (container: string | undefined, repos: string[]) => {
		if (container !== undefined && !isValidContainerSlug(container)) throw new RpcError("invalid_container", "invalid container");
		if (repos.some((repo) => !isValidRepoSlug(repo))) throw new RpcError("invalid_repo", "invalid repo");
		if (repos.length && container === undefined) throw new RpcError("invalid_container", "checkouts need their project");
	};

	r.method("run.checkpoint", async (p) => {
		checkContainer(p.container, p.repos);
		const { account, spec, release } = await box(p.workspaceId);
		try {
			const checkouts = p.container === undefined ? [] : p.repos.map((repo) => ({ repo, dir: checkoutDir(account, p.container!, repo) }));
			return await checkpointRun(this.driver, spec, account.home, { moveId: p.moveId, ref: p.ref, checkouts, sessionDir: sessionDir(account.home, p.chatId) });
		} catch (err) {
			throw new RpcError("checkpoint_failed", err instanceof Error ? err.message : String(err));
		} finally {
			release();
		}
	});

	r.method("run.restore", async (p) => {
		checkContainer(p.container, p.checkouts.map((c) => c.repo));
		const { account, spec, release } = await box(p.workspaceId);
		try {
			const checkouts = p.container === undefined ? [] : p.checkouts.map((c) => ({ ...c, dir: checkoutDir(account, p.container!, c.repo), primary: repoDir(account, mainWorktreeSlug(c.repo)) }));
			return await resumeRun(this.driver, spec, account.home, { moveId: p.moveId, ref: p.ref, checkouts, sessionDir: sessionDir(account.home, p.chatId) });
		} catch (err) {
			throw new RpcError("resume_failed", err instanceof Error ? err.message : String(err));
		} finally {
			release();
		}
	});

	r.method("run.discard", async (p) => {
		const { account, spec, release } = await box(p.workspaceId);
		try {
			await discardMove(this.driver, spec, account.home, p.moveId);
			return { ok: true as const };
		} finally {
			release();
		}
	});

	r.stream("run.pack", async (p, stream) => {
		const { account, spec, release } = await box(p.workspaceId);
		stream.onEnd(release);
		exportWorkspace(this.driver, spec, account.home, stream, release, packArgs(this.driver, spec, account.home, p.moveId));
	});
	r.stream("run.unpack", async (p, stream) => {
		const { account, spec, release } = await box(p.workspaceId);
		stream.onEnd(release);
		importWorkspace(this.driver, spec, account.home, stream, release, unpackArgs(this.driver, spec, account.home, p.moveId));
	});
}
