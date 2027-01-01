import { SCREENSHOTS_DIR } from "@yard/shared";
import { existsSync } from "node:fs";
import { posix } from "node:path";
import { runInBox } from "../box/driver.ts";
import { listBoxPorts } from "../box/port-proxy.ts";
import { orgRoot } from "../config.ts";
import { applyPlan, attachRepos, closeContainer, containerStatus, copyBlocks, createContainer, dropWorktrees, removeContainer, removeStrayWorktree, renameWorktreeBranch, reopenContainer, restoreWorktrees, scanWorktrees, syncAttachments } from "../container/lifecycle.ts";
import { assertChildOfRoot, assertUnderRoot } from "../fs/jail.ts";
import { safeWrite } from "../fs/safe.ts";
import { ensureDir } from "../fs/ops.ts";
import { hostingDir } from "../hosting/migrate.ts";
import { storeSource } from "../hosting/preflight.ts";
import { modsHttp } from "../mods-http.ts";
import { modsOauth } from "../mods-oauth.ts";
import { modsScript } from "../mods-script.ts";
import { checkInsightDisplay, queryInsight, runMonitor } from "../monitors.ts";
import { fetchPreview } from "../preview.ts";
import { listTree, unpackArtifacts } from "../remote/run.ts";
import { RpcError } from "../rpc.ts";
import type { Runner } from "../runner.ts";
import { dirnameRel } from "./file-handlers.ts";

/** Projects (containers), and what runs in a box for one: monitors, mods, actions, insights, previews, screenshots. */
export function registerContainerHandlers(this: Runner): void {
	const r = this.registry;
	r.method("container.remoteArtifacts", async (p) => {
		const { account, root } = this.located({ workspaceId: p.workspaceId, scope: "container", container: p.slug });
		const written: string[] = [];
		const result = await unpackArtifacts(p, (rel, data) => {
			ensureDir(root, dirnameRel(root, assertChildOfRoot(root, rel)), this.owner(account));
			written.push(safeWrite(root, rel, data));
		});
		for (const path of written) this.accounts.chownTree(path, account);
		this.changed(account, { workspaceId: p.workspaceId, scope: "container", container: p.slug }, [`.yard/remote/${p.runId}`, ...result.screenshots]);
		return result;
	});

	r.method("container.create", async (p) => {
		const account = this.account(p.workspaceId);
		await this.findTools();
		const created = await createContainer(this.containerDeps(), account, { ...p, repos: p.repos.map((repo) => ({ ...repo, auth: this.gitAuth(repo.auth) })) });
		this.sync.schedule(account);
		return { path: created.path, ...(created.warnings.length ? { warnings: created.warnings.map((w) => ({ repo: w.repo, text: w.text.slice(0, 600) })) } : {}) };
	});
	r.method("link.preview", async (p) => {
		const account = this.account(p.workspaceId);
		return fetchPreview(this.driver, await this.boxes.ensure(this.boxes.spec(account, null)), p.url);
	});
	r.method("monitor.run", async (p) => {
		const account = this.account(p.workspaceId);
		// Sealed secrets are opened here, in this process, just before the run that needs them (decision 22).
		const env = { ...p.env, ...(await this.vault.openAll(p.sealedEnv)) };
		const spec = await this.boxes.ensure(this.boxes.spec(account, null));
		return runMonitor(this.driver, spec, { ...p, env, sealedEnv: undefined }, (step) => this.api.emit("monitor.step", { workspaceId: p.workspaceId, runId: p.runId, step }));
	});
	// A mod's http step: secrets opened here just before the call, hosts checked on every hop (plan 04).
	r.method("mods.http", async (p) => {
		this.account(p.workspaceId);
		return modsHttp({ open: (sealed, aad) => this.vault.open(sealed, aad) }, p);
	});
	// A mod's script step, in a sandboxed job of the workspace's box; and its OAuth tokens, sealed here (plan 16).
	r.method("mods.script", async (p) => {
		const account = this.account(p.workspaceId);
		return modsScript({ open: (sealed, aad) => this.vault.open(sealed, aad), driver: this.driver, box: () => this.boxes.ensure(this.boxes.spec(account, null)) }, p);
	});
	r.method("mods.oauth", async (p) => {
		this.account(p.workspaceId);
		return modsOauth({ open: (sealed, aad) => this.vault.open(sealed, aad) }, p);
	});
	r.method("actions.git", (p) => this.actions.git(p));
	r.method("actions.prepare", (p) => this.actions.prepare(p));
	r.method("actions.step", (p) => this.actions.step(p));
	r.method("actions.outputs", (p) => this.actions.outputs(p));
	r.method("actions.cancel", async (p) => this.actions.cancel(p));
	r.method("actions.sweep", (p) => this.actions.sweep(p));
	r.method("actions.tool", (p) => this.actions.installTool(p));
	r.method("actions.folders", (p) => this.actions.folderSizes(p));
	r.method("insight.query", async (p) => {
		const account = this.account(p.workspaceId);
		const url = p.sealedUrl ? await this.vault.open(p.sealedUrl.sealed, p.sealedUrl.aad) : p.url;
		if (!url) throw new RpcError("invalid_params", "insight.query needs a connection URL");
		if (p.sealedUrl && p.display) checkInsightDisplay(url, p.display);
		return queryInsight(this.driver, await this.boxes.ensure(this.boxes.spec(account, null)), { ...p, url });
	});
	r.method("container.close", async (p) => {
		await closeContainer(this.containerDeps(), this.account(p.workspaceId), p);
		return { ok: true as const };
	});
	r.method("container.reopen", async (p) => {
		await reopenContainer(this.containerDeps(), this.account(p.workspaceId), p);
		return { ok: true as const };
	});
	r.method("container.dropWorktrees", async (p) => {
		await dropWorktrees(this.containerDeps(), this.account(p.workspaceId), p);
		return { ok: true as const };
	});
	r.method("container.restoreWorktrees", async (p) => {
		await restoreWorktrees(this.containerDeps(), this.account(p.workspaceId), p);
		return { ok: true as const };
	});
	r.method("container.attachRepos", async (p) => ({ repos: await attachRepos(this.containerDeps(), this.account(p.workspaceId), p) }));
	r.method("container.remove", async (p) => {
		const account = this.account(p.workspaceId);
		await this.sync.sync(account).catch(() => {});
		await this.stopTurns(p.workspaceId, p.slug);
		await removeContainer(this.containerDeps(), account, p);
		return { ok: true as const };
	});
	r.method("container.applyPlan", async (p) => {
		const account = this.account(p.workspaceId);
		const result = await applyPlan(this.containerDeps(), account, p.slug, p.plan);
		this.sync.schedule(account);
		return result;
	});
	r.method("container.copyBlocks", async (p) => {
		const result = await copyBlocks(this.containerDeps(), this.account(p.workspaceId), p.slug, p.direction, p.blockIds, p.actor, p.sheet ?? null);
		return { copied: result.copied, merged: result.merged, conflicts: result.conflicts };
	});
	r.method("container.status", (p) => containerStatus(this.containerDeps(), this.account(p.workspaceId), p.slug, p.repos));
	r.method("container.sourceArchive", async (p) => {
		// No project: an app of the workspace itself runs from the workspace's own copy of the repository, as it is on its base branch.
		const { root, spec } = await this.rooted(p.slug === null ? { workspaceId: p.workspaceId, scope: "repo", repo: p.repo } : { workspaceId: p.workspaceId, scope: "worktree", container: p.slug, repo: p.repo });
		// No URL: the app runs on this runner, so the archive goes straight into hosting's own directory, with no bucket.
		const url = p.url === null ? null : new URL(p.url);
		if (url && url.protocol !== "https:" && url.protocol !== "http:") throw new RpcError("invalid_url", "invalid url");
		// The worktree's state as a tree, without touching its index: a copy of the index takes every file git does
		// not ignore, changed or new, and `write-tree` names the result. The same files give the same sha.
		// An environment on a branch: that branch's tree as it was last fetched; the working copy is not looked at.
		const branchTree = p.branch !== undefined && p.slug === null ? await this.branchTree(spec, root, p.branch) : null;
		const indexPath = branchTree ? null : (await this.git.run(spec, root, ["rev-parse", "--path-format=absolute", "--git-path", "index"])).stdout.trim();
		const scratch = indexPath ? `${indexPath}.yard-archive-${process.pid}-${Date.now()}` : null;
		try {
			let sha = branchTree ?? "";
			if (scratch) {
				await this.git.exec(spec, root, ["cp", indexPath!, scratch]);
				const env = { GIT_INDEX_FILE: scratch };
				await this.git.run(spec, root, ["add", "-A"], { env, timeoutMs: 5 * 60_000 });
				sha = (await this.git.run(spec, root, ["write-tree"], { env })).stdout.trim();
			}
			if (!/^[0-9a-f]{40,64}$/.test(sha)) throw new RpcError("git_failed", "git write-tree gave no tree");
			// A remote run's permission prompt shows what is sent: the count and size of every file, and the first ones.
			const listing = p.list ? listTree((await this.git.run(spec, root, ["ls-tree", "-r", "-l", "-z", "--full-tree", sha], { timeoutMs: 60_000 })).stdout, p.list) : null;
			const handle = this.git.stream(spec, root, ["archive", "--format=tar.gz", sha]);
			const chunks: Uint8Array[] = [];
			let size = 0;
			for await (const chunk of handle.stdout) {
				size += chunk.byteLength;
				if (size > p.maxBytes) {
					handle.kill();
					throw new RpcError("too_large", `The source is larger than ${Math.round(p.maxBytes / 1048576)} MB.`);
				}
				chunks.push(chunk);
			}
			const err = await new Response(handle.stderr).text();
			if ((await handle.exited) !== 0) throw new RpcError("git_failed", `git archive failed: ${err.trim().slice(0, 300)}`);
			if (!url) {
				storeSource(hostingDir(this.config.secondary ? orgRoot(this.config) : this.config.dataDir), sha, Buffer.concat(chunks));
				return { sha, size, ...listing };
			}
			const res = await fetch(url, { method: "PUT", body: Buffer.concat(chunks), headers: { "content-type": "application/gzip" } });
			if (!res.ok) throw new RpcError("upload_failed", `upload failed with ${res.status}`);
			return { sha, size, ...listing };
		} finally {
			if (scratch) await this.git.exec(spec, root, ["rm", "-f", scratch]).catch(() => {});
		}
	});
	r.method("container.syncAttachments", async (p) => syncAttachments(this.containerDeps(), this.account(p.workspaceId), p));
	r.method("container.pathsExist", async (p) => {
		if (p.branch !== undefined && p.slug === null) {
			// An environment on a branch: looked up in that branch's tree, every path missing when the branch is.
			const { root, spec } = await this.rooted({ workspaceId: p.workspaceId, scope: "repo", repo: p.repo });
			const tree = await this.branchTree(spec, root, p.branch).catch(() => null);
			if (!tree) return { missing: p.paths };
			const missing: string[] = [];
			for (const path of p.paths) {
				const clean = path.replace(/^\.\/+/, "").replace(/\/+$/, "");
				if (clean === "" || clean === ".") continue;
				if (clean.split("/").includes("..") || clean.startsWith("/") || clean.startsWith("-")) {
					missing.push(path);
					continue;
				}
				const found = await this.git.run(spec, root, ["cat-file", "-e", `${tree}:${clean}`], { allowFail: true });
				if (found.code !== 0) missing.push(path);
			}
			return { missing };
		}
		const { root } = this.located(p.slug === null ? { workspaceId: p.workspaceId, scope: "repo", repo: p.repo } : { workspaceId: p.workspaceId, scope: "worktree", container: p.slug, repo: p.repo });
		const missing = p.paths.filter((path) => {
			try {
				return !existsSync(assertUnderRoot(root, path));
			} catch {
				return true;
			}
		});
		return { missing };
	});
	r.method("container.worktrees", async (p) => ({ worktrees: await scanWorktrees(this.containerDeps(), this.account(p.workspaceId), p.slug) }));
	r.method("container.renameBranch", (p) => renameWorktreeBranch(this.containerDeps(), this.account(p.workspaceId), p));
	r.method("container.removeWorktree", (p) => removeStrayWorktree(this.containerDeps(), this.account(p.workspaceId), p));

	// Private previews (docs/previews.md): never start a box for them; a stopped box has nothing listening.
	r.method("preview.ports", async (p) => {
		const spec = this.boxes.spec(this.account(p.workspaceId), p.container ?? null);
		if (!(await this.driver.running(spec.id))) return { running: false, ports: [] };
		try {
			return { running: true, ports: await listBoxPorts(this.driver, spec) };
		} catch (err) {
			throw new RpcError("ports_failed", `The box's ports could not be read: ${err instanceof Error ? err.message : String(err)}`.slice(0, 300));
		}
	});

	r.method("screen.capture", async (p) => {
		const { account, root } = this.located({ workspaceId: p.workspaceId, scope: p.container ? "container" : "workspace", container: p.container });
		if (p.mode === "url" && !/^https?:\/\//i.test(p.url ?? "")) throw new RpcError("invalid_url", "A screenshot needs an http(s) URL.");
		const spec = await this.boxes.ensure(this.boxes.spec(account, p.container ?? null));
		// A project's pictures are its own (its page shows them); the workspace's go to Uploads, onto the canvas.
		const dir = p.container ? SCREENSHOTS_DIR : "uploads";
		ensureDir(root, dir, this.owner(account));
		const path = `${dir}/screenshot-${new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "").replace("T", "-")}.png`;
		const argv = ["bun", posix.join(this.driver.toolsDir, "yard-shot.ts"), p.mode, ...(p.mode === "url" ? [p.url!, "--viewport", `${p.width}x${p.height}`, ...(p.fullPage ? ["--full-page"] : [])] : []), "-o", posix.join(root, path)];
		const release = this.boxes.hold(spec.id, { kind: "screenshot", workspaceId: p.workspaceId, container: p.container ?? null });
		try {
			const res = await runInBox(this.driver, spec, argv, { cwd: root, timeoutMs: 90_000 });
			const line = res.stdout.trim().split("\n").at(-1) ?? "";
			let report: { ok?: boolean; error?: string; width?: number; height?: number; warnings?: string[] } = {};
			try {
				report = JSON.parse(line);
			} catch {
				// Not JSON: the tool itself failed to run; stderr says why.
			}
			if (!report.ok) throw new RpcError("capture_failed", report.error ?? (res.stderr.trim().split("\n").at(-1) || "The screenshot could not be taken.").slice(0, 300));
			this.api.emit("fs.changed", { workspaceId: account.workspaceId, container: p.container ?? null, paths: [path] });
			return { path, width: report.width ?? 0, height: report.height ?? 0, warnings: report.warnings ?? [] };
		} finally {
			release();
		}
	});

	// W13: a video, written where pictures go (the path is the runner's own; the box only writes the file there).
	r.method("screen.record", async (p) => {
		const { account, root } = this.located({ workspaceId: p.workspaceId, scope: p.container ? "container" : "workspace", container: p.container });
		if (p.mode === "url" && !/^https?:\/\//i.test(p.url ?? "")) throw new RpcError("invalid_url", "A recording needs an http(s) URL.");
		const spec = await this.boxes.ensure(this.boxes.spec(account, p.container ?? null));
		const dir = p.container ? SCREENSHOTS_DIR : "uploads";
		ensureDir(root, dir, this.owner(account));
		const path = `${dir}/recording-${new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "").replace("T", "-")}.webm`;
		const argv = ["bun", posix.join(this.driver.toolsDir, "yard-shot.ts"), p.mode, ...(p.mode === "url" ? [p.url!, "--viewport", `${p.width}x${p.height}`] : []), "--record", String(p.seconds), "-o", posix.join(root, path)];
		const release = this.boxes.hold(spec.id, { kind: "screenshot", workspaceId: p.workspaceId, container: p.container ?? null });
		try {
			const res = await runInBox(this.driver, spec, argv, { cwd: root, timeoutMs: 90_000 + p.seconds * 1000 });
			const line = res.stdout.trim().split("\n").at(-1) ?? "";
			let report: { ok?: boolean; error?: string; width?: number; height?: number; warnings?: string[] } = {};
			try {
				report = JSON.parse(line);
			} catch {
				// Not JSON: the tool itself failed to run; stderr says why.
			}
			if (!report.ok) throw new RpcError("record_failed", report.error ?? (res.stderr.trim().split("\n").at(-1) || "The recording could not be made.").slice(0, 300));
			this.api.emit("fs.changed", { workspaceId: account.workspaceId, container: p.container ?? null, paths: [path] });
			return { path, width: report.width ?? 0, height: report.height ?? 0, seconds: p.seconds, warnings: report.warnings ?? [] };
		} finally {
			release();
		}
	});

	r.stream("preview.open", async (p, stream) => {
		const spec = this.boxes.spec(this.account(p.workspaceId), p.container ?? null);
		if (!(await this.driver.running(spec.id))) {
			stream.write({ type: "response", stream: 1, status: 502, headers: [["content-type", "text/plain; charset=utf-8"], ["x-yard-preview", "stopped"]] });
			stream.write({ type: "data", stream: 1, data: Buffer.from("This project's box is not running, so nothing listens in it.").toString("base64") });
			stream.write({ type: "end", stream: 1 });
			return stream.end();
		}
		// A preview in use keeps its box from the idle sweeper, as a terminal does.
		const release = this.boxes.hold(spec.id);
		stream.onEnd(release);
		this.ports.serve(spec, p.port, {
			...stream,
			end: (code, error) => {
				release();
				stream.end(code, error);
			},
		});
	});
}
