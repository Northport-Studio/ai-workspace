/**
 * Pages (`pages/` of a project): what an agent writes there on disk becomes a version (a commit of the project's
 * history repo touching only `pages/`), under the agent's name; `pages.list` names them with their titles and
 * versions; `pages.read` serves them and the files beside them, as on disk or at a version, and nothing else.
 */
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { containerDir } from "./fs/layout.ts";
import { scanPages } from "./pages/watcher.ts";
import { createTestRunner, type TestRunner } from "./testing/harness.ts";

const WS = "ws_pagespagespagespagespages";
const ORG = "org_pagespagespagespagespage";
const SLUG = "security-review";
const root = { workspaceId: WS, scope: "container" as const, container: SLUG };

let t: TestRunner;
let dir: string;
const decode = (content: string) => Buffer.from(content, "base64").toString("utf8");

beforeAll(async () => {
	t = createTestRunner();
	const account = await t.call("workspace.provision", { workspaceId: WS, orgId: ORG });
	await t.call("container.create", { workspaceId: WS, slug: SLUG, repos: [], blockIds: [], attachments: [] });
	dir = containerDir(account, SLUG);
});
afterAll(() => t.stop());

describe("page versions", () => {
	test("pages/ is in the project's history; .yard/scratch/ is not", () => {
		const exclude = readFileSync(join(dir, ".git", "info", "exclude"), "utf8").split("\n");
		expect(exclude).toContain("!/pages");
		expect(exclude).toContain("/.yard/scratch/");
	});

	test("a page written on disk becomes v1 under the agent's name, a change v2; only pages/ is in those commits", async () => {
		mkdirSync(join(dir, "pages"), { recursive: true });
		writeFileSync(join(dir, "pages", "report.html"), "<!doctype html><title>Security review: API</title><h1>API</h1>");
		writeFileSync(join(dir, "spec.md"), "# Unsaved spec edit\n");
		// The turn's agent, as the runner knows it while a turn runs.
		(t.runner as unknown as { turnAgents: Map<string, { name: string; email: string }> }).turnAgents.set(`${WS}:${SLUG}`, { name: "Claude Code", email: "agent@users.noreply.yard" });
		const v1 = await t.runner.pages.flush(WS, SLUG);
		expect(v1).toMatch(/^[0-9a-f]{40}$/);
		const files = await t.call("git.diffFiles", { root, target: v1! });
		expect(files.files.map((f) => f.path)).toEqual(["pages/report.html"]);

		writeFileSync(join(dir, "pages", "report.html"), "<!doctype html><title>Security review: API</title><h1>API</h1><p>Two findings</p>");
		const v2 = await t.runner.pages.flush(WS, SLUG);
		expect(v2).not.toBe(v1);
		// Nothing changed: no empty version.
		expect(await t.runner.pages.flush(WS, SLUG)).toBeNull();

		const log = await t.call("git.log", { root, path: "pages/report.html" });
		expect(log.commits.map((c) => c.message)).toEqual(["Page: pages/report.html", "Page: pages/report.html"]);
		expect(log.commits[0]!.author).toBe("Claude Code");
		(t.runner as unknown as { turnAgents: Map<string, unknown> }).turnAgents.clear();
	});

	test("the poll keeps a version by itself once the page has settled", async () => {
		const watcher = t.runner.pages;
		watcher.watch(WS, SLUG);
		await watcher.tick();
		writeFileSync(join(dir, "pages", "notes.md"), "# How we tested\n\nBy hand.\n");
		await watcher.tick();
		// Not settled yet: nothing is kept.
		expect((await t.call("git.log", { root, path: "pages/notes.md" })).commits).toHaveLength(0);
		await new Promise((r) => setTimeout(r, 3100));
		await watcher.tick();
		await watcher.flush(WS, SLUG);
		const log = await t.call("git.log", { root, path: "pages/notes.md" });
		expect(log.commits).toHaveLength(1);
		expect(log.commits[0]!.author).toBe("Yard");
	}, 15_000);

	test("pages.list names each page with its title, latest version and how many there are", async () => {
		const { pages } = await t.call("pages.list", { root });
		const report = pages.find((p) => p.path === "pages/report.html")!;
		expect(report).toMatchObject({ title: "Security review: API", versions: 2 });
		expect(report.head?.author).toBe("Claude Code");
		expect(pages.find((p) => p.path === "pages/notes.md")).toMatchObject({ title: "How we tested", versions: 1 });
	});

	test("git.log with a path lists only its commits; a path that leaves the repo is refused", async () => {
		const all = await t.call("git.log", { root, limit: 100 });
		const report = await t.call("git.log", { root, path: "pages/report.html" });
		expect(all.commits.length).toBeGreaterThan(report.commits.length);
		expect(t.call("git.log", { root, path: "../outside" })).rejects.toThrow(/outside/);
		expect(t.call("git.log", { root, path: "--all" })).rejects.toThrow(/outside/);
	});

	test("pages.read serves a page and its assets, now or at a version, and nothing outside pages/", async () => {
		writeFileSync(join(dir, "pages", "chart.svg"), "<svg/>");
		const now = await t.call("pages.read", { root, path: "pages/report.html" });
		expect(decode(now.content)).toContain("Two findings");
		const first = (await t.call("git.log", { root, path: "pages/report.html" })).commits.at(-1)!;
		const old = await t.call("pages.read", { root, path: "pages/report.html", ref: first.sha });
		expect(decode(old.content)).not.toContain("Two findings");
		expect((await t.call("pages.read", { root, path: "pages/chart.svg" })).exists).toBe(true);
		expect((await t.call("pages.read", { root, path: "pages/missing.html" })).exists).toBe(false);
		expect(t.call("pages.read", { root, path: "spec.md" })).rejects.toThrow(/pages/);
		expect(t.call("pages.read", { root, path: "pages/../spec.md" })).rejects.toThrow(/pages/);
		// A link planted under pages/ is never followed.
		symlinkSync(join(dir, "spec.md"), join(dir, "pages", "leak.html"));
		expect((await t.call("pages.read", { root, path: "pages/leak.html" })).exists).toBe(false);
		expect(scanPages(dir).has("pages/leak.html")).toBe(false);
	});

	test("a project made before pages were kept learns to keep them on its next turn", async () => {
		writeFileSync(join(dir, ".git", "info", "exclude"), "/*\n!/spec.md\n!/canvas\n!/.yard\n/.yard/scratch/\n");
		const { ensureScratch } = await import("./container/lifecycle.ts");
		const account = await t.call("workspace.status", { workspaceId: WS });
		ensureScratch(account.account!, SLUG, { uid: process.getuid?.() ?? 0, gid: process.getgid?.() ?? 0 } as never);
		expect(readFileSync(join(dir, ".git", "info", "exclude"), "utf8").split("\n")).toContain("!/pages");
	});
});
