import { accessSync, constants, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import type { BoxSpec } from "../box/driver.ts";
import { ProcessDriver } from "../box/process.ts";
import { checkoutDir } from "../fs/layout.ts";
import { DIRECT_MARK, GitOps } from "./ops.ts";
import { Git } from "./run.ts";

/*
 * Direct mode (`checkout_mode = direct`): a project works in the repository's own checkout in `repos/<repo>`, with no
 * worktree. While it holds the clone, a fetch never moves the checkout; letting go locks the clone again.
 */
const run = async (cwd: string, ...args: string[]) => {
	const proc = Bun.spawn(["git", "-c", "user.name=T", "-c", "user.email=t@x", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
	const out = await new Response(proc.stdout).text();
	if ((await proc.exited) !== 0) throw new Error(`git ${args.join(" ")}: ${await new Response(proc.stderr).text()}`);
	return out.trim();
};

const writable = (path: string) => {
	try {
		accessSync(path, constants.W_OK);
		return true;
	} catch {
		return false;
	}
};

async function setup() {
	const base = mkdtempSync(join(tmpdir(), "yard-direct-"));
	const home = join(base, "ws");
	const origin = join(base, "origin.git");
	const seed = join(base, "seed");
	mkdirSync(seed, { recursive: true });
	await run(seed, "init", "-q", "-b", "main");
	writeFileSync(join(seed, "a.txt"), "a\n");
	await run(seed, "add", "-A");
	await run(seed, "commit", "-q", "-m", "first");
	await run(base, "clone", "-q", "--bare", seed, origin);
	const spec: BoxSpec = { id: "ws-direct", kind: "workspace", workspaceId: "ws_direct", container: null, user: "u", group: "g", uid: 0, gid: 0, home, workdir: home, runDir: join(base, "run"), gpu: false, env: {}, limits: {} };
	const ops = new GitOps(new Git(new ProcessDriver(true)));
	const primary = join(home, "repos", "atlas");
	await ops.ensurePrimary(spec, primary, origin, { branch: "main" });
	return { base, home, origin, seed, primary, spec, ops };
}

describe("a direct checkout", () => {
	test("is held for one project, unlocked, and a fetch keeps its work", async () => {
		const { primary, spec, ops, origin, seed } = await setup();
		// Reference clones are locked for reading (not on Windows, nor for root, who writes anyway).
		if (process.platform !== "win32" && process.getuid?.() !== 0) expect(writable(join(primary, "a.txt"))).toBe(false);

		await ops.holdPrimary(spec, primary, "export-queue", "main");
		expect(ops.directHolder(primary)).toBe("export-queue");
		expect(writable(join(primary, "a.txt"))).toBe(true);
		writeFileSync(join(primary, "a.txt"), "changed by the agent\n");
		await run(primary, "commit", "-q", "-am", "agent work");
		writeFileSync(join(primary, "wip.txt"), "uncommitted\n");

		// The remote moves on; a fetch while the clone is held must not reset the checkout.
		writeFileSync(join(seed, "b.txt"), "b\n");
		await run(seed, "add", "-A");
		await run(seed, "commit", "-q", "-m", "second");
		await run(seed, "push", "-q", origin, "main");
		await ops.ensurePrimary(spec, primary, origin, { branch: "main" });

		expect(await run(primary, "log", "-1", "--format=%s")).toBe("agent work");
		expect(existsSync(join(primary, "wip.txt"))).toBe(true);
		expect(await run(primary, "rev-parse", "origin/main")).toBe(await run(seed, "rev-parse", "HEAD"));
	});

	test("refuses a second project and a branch change while held", async () => {
		const { primary, spec, ops } = await setup();
		await ops.holdPrimary(spec, primary, "export-queue", "main");
		await ops.holdPrimary(spec, primary, "export-queue", "main");
		expect(ops.holdPrimary(spec, primary, "other", "main")).rejects.toThrow(/export-queue/);
		expect(ops.checkoutPrimary(spec, primary, "main", {})).rejects.toThrow(/export-queue/);
	});

	test("on a new branch makes ctr/<slug> in the same checkout", async () => {
		const { primary, spec, ops } = await setup();
		await ops.holdPrimary(spec, primary, "export-queue", "ctr/export-queue");
		expect(await run(primary, "rev-parse", "--abbrev-ref", "HEAD")).toBe("ctr/export-queue");
	});

	test("is let go and locked again when the project closes; only its holder can let go", async () => {
		const { primary, spec, ops } = await setup();
		await ops.holdPrimary(spec, primary, "export-queue", "main");
		await ops.releasePrimary(spec, primary, "other");
		expect(ops.directHolder(primary)).toBe("export-queue");
		await ops.releasePrimary(spec, primary, "export-queue");
		expect(ops.directHolder(primary)).toBeNull();
		expect(existsSync(join(primary, ".git", DIRECT_MARK))).toBe(false);
		if (process.platform !== "win32" && process.getuid?.() !== 0) expect(writable(join(primary, "a.txt"))).toBe(false);
	});

	test("the project's path for the repository reaches the clone through its link", async () => {
		const { home } = await setup();
		const { symlinkSync } = await import("node:fs");
		mkdirSync(join(home, "export-queue"));
		symlinkSync("../repos/atlas", join(home, "export-queue", "atlas"));
		expect(checkoutDir({ home }, "export-queue", "atlas")).toBe(join(home, "repos", "atlas"));
		expect(checkoutDir({ home }, "other", "atlas")).toBe(join(home, "other", "atlas"));
	});
});
