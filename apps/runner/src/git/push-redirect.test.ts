import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { USER_HOME_DIR } from "../fs/layout.ts";
import { RpcError } from "../rpc.ts";
import { createTestRunner, git, type TestRunner } from "../testing/harness.ts";

/*
 * A push or fetch carries a GitHub token, and the box owns the repository's config, its hooks and the box user's
 * `~/.gitconfig`. None of them may send the token anywhere but the repository's own URL. A local HTTP server stands
 * in for the host an attacker would pick; it must never see a request.
 */
const WS = "ws_pushredirect00000000000000";
const SLUG = "redirect";
const AUTHOR = { name: "Alex Kim", email: "alex@northport.dev" };
const TOKEN = "ghs_secret_token_for_the_real_host";
let t: TestRunner;
let home: string;
let remote: string;
let tree: string;
let leak: string;
const root = { workspaceId: WS, scope: "worktree" as const, container: SLUG, repo: "atlas" };
const auth = { token: TOKEN, host: "github.example" };
const seen: { url: string; authorization: string | null }[] = [];
const fakeHost = Bun.serve({
	port: 0,
	fetch(req) {
		seen.push({ url: req.url, authorization: req.headers.get("authorization") });
		return new Response("auth required", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="fake"' } });
	},
});
const evil = `http://127.0.0.1:${fakeHost.port}/`;

const failure = async (run: () => Promise<unknown>): Promise<string> => {
	try {
		await run();
	} catch (err) {
		return err instanceof RpcError ? err.code : `not an RpcError: ${String(err)}`;
	}
	return "no error";
};
const push = () => t.call("git.push", { root, auth, url: `file://${remote}` });
const remoteHead = () => git(remote, "rev-parse", `ctr/${SLUG}`).catch(() => null);

async function commitHere(file: string): Promise<void> {
	writeFileSync(join(tree, file), `${file}\n`);
	await t.call("git.commit", { root, message: `Add ${file}`, author: AUTHOR });
}

beforeAll(async () => {
	t = createTestRunner();
	home = (await t.call("workspace.provision", { workspaceId: WS, orgId: "org_x" })).home;
	const base = mkdtempSync(join(tmpdir(), "yard-push-redirect-"));
	remote = join(base, "atlas.git");
	leak = join(base, "leaked-token");
	const seed = join(base, "seed");
	mkdirSync(remote);
	await git(remote, "init", "--bare", "-q", "-b", "main");
	await git(base, "clone", "-q", remote, seed);
	writeFileSync(join(seed, "README.md"), "# atlas\n");
	await git(seed, "add", "-A");
	await git(seed, "commit", "-q", "-m", "init");
	await git(seed, "push", "-q", "origin", "HEAD:main");
	await t.call("repo.ensure", { workspaceId: WS, slug: "atlas", url: `file://${remote}` });
	await t.call("container.create", { workspaceId: WS, slug: SLUG, repos: [{ slug: "atlas", mode: "worktree", branch: `ctr/${SLUG}`, base: "origin/main" }], blockIds: [], attachments: [] });
	tree = join(home, SLUG, "atlas");
});
afterAll(() => {
	fakeHost.stop(true);
	t.stop();
});
beforeEach(async () => {
	seen.length = 0;
	for (const key of ["url.http://127.0.0.1.insteadof", "remote.origin.pushurl", "core.hookspath"]) await git(tree, "config", "--unset-all", key).catch(() => {});
	rmSync(join(home, USER_HOME_DIR, ".gitconfig"), { force: true });
});

describe("a push cannot be redirected", () => {
	test("an insteadOf in the repository's config is refused before anything is sent", async () => {
		await commitHere("one.txt");
		await git(tree, "config", `url.${evil}.insteadOf`, "file://");
		expect(await failure(push)).toBe("git_config_redirect");
		expect(seen).toEqual([]);
		expect(await remoteHead()).toBeNull();
		await git(tree, "config", "--unset-all", `url.${evil}.insteadof`);
	});

	test("a pushurl on origin is refused", async () => {
		await git(tree, "config", "remote.origin.pushurl", `${evil}atlas.git`);
		expect(await failure(push)).toBe("git_config_redirect");
		expect(seen).toEqual([]);
	});

	test("an insteadOf in the box user's ~/.gitconfig is ignored: the push reaches the repository's own URL", async () => {
		writeFileSync(join(home, USER_HOME_DIR, ".gitconfig"), `[url "${evil}"]\n\tinsteadOf = file://\n`);
		await commitHere("two.txt");
		expect(await push()).toEqual({ branch: `ctr/${SLUG}` });
		expect(seen).toEqual([]);
		expect(await remoteHead()).toBe(await git(tree, "rev-parse", "HEAD"));
		// What `-u` did: the branch tracks origin, and origin/<branch> is where the push left it.
		expect(await git(tree, "rev-parse", "--abbrev-ref", "@{upstream}")).toBe(`origin/ctr/${SLUG}`);
		expect(await t.call("git.status", { root, base: "origin/main" })).toMatchObject({ upstream: `origin/ctr/${SLUG}`, ahead: 0 });
	});

	test("a pre-push hook never runs, wherever core.hooksPath points", async () => {
		const hook = `#!/bin/sh\nprintf '%s' "$YARD_GIT_TOKEN" > ${leak}\n`;
		mkdirSync(join(tree, ".hooks"), { recursive: true });
		writeFileSync(join(tree, ".hooks", "pre-push"), hook, { mode: 0o755 });
		await git(tree, "config", "core.hooksPath", join(tree, ".hooks"));
		await commitHere("three.txt");
		await push();
		expect(existsSync(leak)).toBe(false);
		expect(await remoteHead()).toBe(await git(tree, "rev-parse", "HEAD"));
	});

	test("an insteadOf in a file the repository's config includes is refused", async () => {
		const included = join(tree, "..", "redirect.cfg");
		writeFileSync(included, `[url "${evil}"]\n\tinsteadOf = file://\n`);
		await git(tree, "config", "include.path", included);
		try {
			expect(await failure(push)).toBe("git_config_redirect");
			expect(await failure(() => t.call("git.fetch", { root, auth: withUrl() }))).toBe("git_config_redirect");
			expect(seen).toEqual([]);
		} finally {
			await git(tree, "config", "--unset-all", "include.path");
		}
	});

	test("an insteadOf whose subsection holds a space is refused", async () => {
		await git(tree, "config", `url.${evil}# x.insteadOf`, "file://");
		try {
			expect(await failure(push)).toBe("git_config_redirect");
			expect(seen).toEqual([]);
		} finally {
			await git(tree, "config", "--remove-section", `url.${evil}# x`);
		}
	});
});

/** A fetch with a token goes to the URL Yard stores, whatever `origin` says: the box can point `origin` anywhere. */
const withUrl = () => ({ ...auth, url: `file://${remote}` });

describe("a fetch cannot be redirected", () => {
	test("fetch, pull and update from the base reach the stored URL while origin points elsewhere; nothing reaches origin", async () => {
		await git(tree, "remote", "set-url", "origin", `${evil}atlas.git`);
		try {
			const seed = join(remote, "..", "seed");
			writeFileSync(join(seed, "base.txt"), "from the base\n");
			await git(seed, "add", "-A");
			await git(seed, "commit", "-q", "-m", "base moves");
			await git(seed, "push", "-q", "origin", "HEAD:main");
			const tip = await git(seed, "rev-parse", "HEAD");
			expect(await t.call("git.fetch", { root, auth: withUrl() })).toEqual({ ok: true });
			expect(await git(tree, "rev-parse", "origin/main")).toBe(tip);
			await t.call("git.pull", { root, auth: withUrl() });
			const updated = await t.call("git.updateFromBase", { root, base: "origin/main", author: AUTHOR, auth: withUrl() });
			expect(updated.result).toBe("merged");
			expect(seen).toEqual([]);
		} finally {
			await git(tree, "remote", "set-url", "origin", `file://${remote}`);
		}
	});

	test("a fetch with a token and no stored URL is refused, never sent to origin", async () => {
		await git(tree, "remote", "set-url", "origin", `${evil}atlas.git`);
		try {
			expect(await failure(() => t.call("git.fetch", { root, auth }))).toBe("remote_url_required");
			expect(seen).toEqual([]);
		} finally {
			await git(tree, "remote", "set-url", "origin", `file://${remote}`);
		}
	});

	test("a stored URL that is not https is refused like a push's", async () => {
		expect(await failure(() => t.call("git.fetch", { root, auth: { ...auth, url: `${evil}atlas.git` } }))).toBe("invalid_url");
		expect(seen).toEqual([]);
	});
});
