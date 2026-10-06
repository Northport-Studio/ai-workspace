import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page, Request } from "@playwright/test";
import { addBlock, docIds, noteFragmentName } from "../packages/shared/src/canvas/index.ts";
import { applyMarkdownToFragment } from "../packages/shared/src/doc/index.ts";
import { type E2E, startE2E, until } from "./harness.ts";
import { CANVAS_READY, journey } from "./helpers.ts";

/**
 * A private workspace in the browser (private content mode, docs/security.md → Private mode): its org's runner has
 * `RUNNER_PRIVATE=1` and its own address, and the page reads and writes content only there, over the direct
 * session. The file explorer and editor, a diff, the history, a conflict, a canvas picture and the terminal all work,
 * and the browser never asks the API for a file. When the runner's address stops answering, the page says so and
 * does not fall back to the API.
 */
let e2e: E2E;
let page: Page;
let wsUrl: string;
let wsId: string;
let noteId: string;
let imageId: string;
let conflictId: string;
let runner: { stop(): Promise<void>; direct: { port: number; stop(force?: boolean): unknown } | null; registry: { dispatch(name: string, params: unknown, origin?: string): Promise<unknown> }; docs: { open(ref: { workspaceId: string; container: string | null }): Promise<{ doc: Parameters<typeof addBlock>[0] }> }; privateChats: { store: { stash(ws: string, input: { chatId: string | null; userId: string; text: string }): string } }; accounts: { lookup(ws: string): { home: string } | undefined } };
/** Every request the browser made, by URL. */
const requests: string[] = [];

const T = { timeout: 15_000 };
/** Pictures of the journey, for a person to look at (not tracked). */
const shots = join(import.meta.dir, "..", "test-results", "private");
const shot = (name: string) => page.screenshot({ path: join(shots, `${name}.png`) });
const pages = () => [page];
const plain = (text: string) => text.replace(/ /g, " ");
const editorText = () => page.evaluate(() => [...document.querySelectorAll(".monaco-editor .view-line")].map((l) => l.textContent ?? "").join("\n")).then(plain);
const terminalText = () => page.locator("[data-terminal='workspace'] .xterm-rows").innerText().catch(() => "");
/**
 * What would carry content through the API: its file routes, the git routes that answer diffs and commit messages, a
 * conflict's versions, a picture or attachment, and the terminal relay. Status, changed paths and counts, and lists
 * of conflicts are metadata (docs/security.md → Private mode), and may still come from the API.
 */
const RELAY = /\/v1\/workspaces\/[^/]+\/(fs\/|file(\?|$)|git\/(commits|diff|commit)(\?|$)|conflicts\/cfl_)|\/ws\/terminal/;
const relayed = () => requests.filter((url) => RELAY.test(url));
const dispatch = (name: string, params: unknown) => runner.registry.dispatch(name, params, "direct");
const hop = async (url: string) => (await fetch(url, { redirect: "manual" })).headers.get("location")!;

/** A small PNG of one colour. */
function solidPng(r: number, g: number, b: number, width = 48, height = 32): Buffer {
	const { deflateSync } = require("node:zlib") as typeof import("node:zlib");
	const crcTable = Array.from({ length: 256 }, (_, n) => {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		return c >>> 0;
	});
	const crc = (buf: Buffer) => {
		let c = 0xffffffff;
		for (const byte of buf) c = crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8);
		return (c ^ 0xffffffff) >>> 0;
	};
	const chunk = (type: string, data: Buffer) => {
		const len = Buffer.alloc(4);
		len.writeUInt32BE(data.length);
		const body = Buffer.concat([Buffer.from(type), data]);
		const sum = Buffer.alloc(4);
		sum.writeUInt32BE(crc(body));
		return Buffer.concat([len, body, sum]);
	};
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header.set([8, 2, 0, 0, 0], 8);
	const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: width }, () => [r, g, b]).flat())]);
	const raw = Buffer.concat(Array.from({ length: height }, () => row));
	return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

beforeAll(async () => {
	e2e = await startE2E();
	const gh = e2e.stack.github;
	// Vault: an org of Alex's whose content stays on its own runner.
	const vault = await e2e.api<{ id: string; slug: string }>("alex", "/v1/orgs", { json: { name: "Vault" } });
	await gh.addRepo("vault/atlas", { private: false, files: { "README.md": "# atlas\n\nThe Vault app.\n" } });
	gh.addInstallation(77, "vault");
	gh.nextInstallationId = 77;
	gh.actingAs("alexkim");
	const install = await e2e.api<{ url: string }>("alex", `/v1/orgs/${vault.id}/github/install-url`, { json: {} });
	await hop(await hop(install.url));

	const created = await e2e.api<{ runner: { id: string }; token: string }>("alex", `/v1/orgs/${vault.id}/runners`, { json: { name: "vault-01" } });
	const runnerSrc = join(import.meta.dir, "..", "apps", "runner", "src");
	const { Runner } = await import(join(runnerSrc, "runner.ts"));
	const { loadConfig } = await import(join(runnerSrc, "config.ts"));
	const dataDir = realpathSync(mkdtempSync(join(tmpdir(), "yard-private-")));
	runner = new Runner(
		loadConfig({ RUNNER_DATA_DIR: dataDir, RUNNER_DRIVER: "process", RUNNER_UNSAFE_NO_ISOLATION: "1", RUNNER_POSIX_MODE: "off", RUNNER_BOX_IDLE_MINUTES: "0", RUNNER_ENABLE_FAKE_AGENT: "1", RUNNER_LOAD_GATE: "0", RUNNER_PRIVATE: "1", RUNNER_DIRECT_LISTEN: "127.0.0.1:0" }),
		{ docTimings: { materializeMs: 100 } },
	);
	await (runner as unknown as { connect(url: string, token: string): { waitUntilConnected(ms: number): Promise<void> } }).connect(e2e.apiUrl, created.token).waitUntilConnected(10_000);
	await e2e.api("alex", `/v1/orgs/${vault.id}/runners/${created.runner.id}/direct`, { method: "PUT", json: { url: `http://127.0.0.1:${runner.direct!.port}` } });
	await e2e.api("alex", `/v1/orgs/${vault.id}/private`, { method: "PUT", json: { enabled: true } });
	const ws = await e2e.api<{ id: string; slug: string }>("alex", `/v1/orgs/${vault.id}/workspaces`, { json: { name: "Vault", runnerId: created.runner.id } });
	wsId = ws.id;
	wsUrl = `${e2e.baseUrl}/${vault.slug}/w/${ws.slug}`;
	await until("the workspace", () => e2e.api<{ status: string }>("alex", `/v1/workspaces/${wsId}`), (w) => w.status === "ready", 15_000);

	// What is in it, put there on the runner: a file, a picture on the canvas, a note, and a repository with a project.
	const root = { workspaceId: wsId, scope: "workspace" };
	await dispatch("fs.write", { root, path: "notes/plan.md", content: "# Plan\n\nPRIVATE-PLAN-LINE\n" });
	await dispatch("fs.write", { root, path: "uploads/pic.png", content: solidPng(40, 160, 90).toString("base64"), encoding: "base64" });
	const { doc } = await runner.docs.open({ workspaceId: wsId, container: null });
	imageId = addBlock(doc, { type: "image", x: 40, y: 60, title: "pic.png", file: "uploads/pic.png", by: "Alex" }, "api").id;
	noteId = addBlock(doc, { type: "note", x: 400, y: 60, title: "Dates", by: "Alex" }, "api").id;
	applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(noteId)), "# Dates\n\nLaunch: May\n", "api");
	await dispatch("history.save", { workspaceId: wsId, container: null, message: "Plan and dates", author: { name: "Alex Kim", email: "alex@northport.dev" } });

	const atlas = await e2e.api<{ id: string }>("alex", `/v1/orgs/${vault.id}/repos`, { json: { fullName: "vault/atlas" } });
	await e2e.api("alex", `/v1/workspaces/${wsId}/repos`, { json: { repoId: atlas.id } });
	await until("the clone", () => e2e.api<{ repos: { status: string }[] }>("alex", `/v1/workspaces/${wsId}/repos`), (r) => r.repos[0]?.status === "ready", 20_000);
	const ref = runner.privateChats.store.stash(wsId, { chatId: null, userId: "usr_alex", text: "Bulk select" });
	const project = await e2e.api<{ id: string; slug: string }>("alex", `/v1/workspaces/${wsId}/containers`, { json: { instructionsRef: ref, title: "Bulk select", flow: "spec", repos: [{ repoId: atlas.id, mode: "worktree" }] } });
	const tree = { workspaceId: wsId, scope: "worktree", container: project.slug, repo: "atlas" };
	await until("the worktree", () => dispatch("git.status", { root: tree }).then(() => true, () => false), (ok) => ok, 30_000);
	await dispatch("fs.write", { root: tree, path: "README.md", content: "# atlas\n\nThe Vault app.\n\nPRIVATE-DIFF-LINE\n" });

	// A note two people saved from the same text: a conflict.
	await until("the note's file", () => dispatch("fs.read", { root, path: `canvas/${noteId}.md` }).then(() => true, () => false), (ok) => ok, 10_000);
	const base = "# Dates\n\nLaunch: May\n";
	await dispatch("fs.write", { root, path: `canvas/${noteId}.md`, content: "# Dates\n\nLaunch: June\n", base });
	const second = (await dispatch("fs.write", { root, path: `canvas/${noteId}.md`, content: "# Dates\n\nLaunch: PRIVATE-CONFLICT-LINE\n", base, actor: { kind: "person", name: "Hannah Lee" } })) as { conflicts?: { id: string }[] };
	conflictId = second.conflicts![0]!.id;

	page = await (await e2e.context("alex")).newPage();
	page.on("request", (r: Request) => void requests.push(r.url()));
}, 180_000);
afterAll(async () => {
	await runner?.stop();
	await e2e?.stop();
});

describe("a private workspace in the browser", () => {
	test(
		"canvas pictures, the explorer and editor, a diff, the history, a conflict and the terminal work over the direct session; the API is never asked for content",
		journey("private-content", pages, async () => {
			await page.goto(wsUrl, { waitUntil: "domcontentloaded" });
			await page.waitForSelector(CANVAS_READY, { timeout: 30_000 });
			// The picture's bytes came from the runner.
			await page.locator(`[data-bid="${imageId}"] img[src^="blob:"]`).waitFor(T);

			// History: the commit and what it changed.
			await page.locator("[data-footer-history] button").click();
			const commit = page.locator("[data-history-open]").first();
			await commit.waitFor(T);
			await commit.click();
			await until("the commit's changes", () => page.locator("body").innerText(), (t) => t.includes("uploads/pic.png") && t.includes("Launch: May"), 15_000);
			await page.keyboard.press("Escape");

			// The explorer and the editor: read a file, change it, save it on the runner.
			await page.goto(`${wsUrl}/files`, { waitUntil: "domcontentloaded" });
			await page.waitForSelector("[data-file-workbench='workspace'] [data-code-editor][data-ready='true'] .view-line", T);
			await page.click("[role=treeitem]:has-text('notes')");
			await page.click("[role=treeitem]:has-text('plan.md')");
			await until("the file in the editor", editorText, (t) => t.includes("PRIVATE-PLAN-LINE"));
			await page.click(".monaco-editor .view-lines");
			await page.keyboard.press("Control+End");
			await page.keyboard.type("\nSaved from the browser\n");
			await page.keyboard.press("Control+s");
			await page.waitForSelector("[data-file-workbench][data-dirty='false']", T);
			await shot("editor");
			const saved = (await dispatch("fs.read", { root: { workspaceId: wsId, scope: "workspace" }, path: "notes/plan.md" })) as { content: string };
			expect(saved.content).toContain("Saved from the browser");

			// A worktree's uncommitted change and its diff.
			await page.goto(`${wsUrl}/git`, { waitUntil: "domcontentloaded" });
			await page.waitForSelector("[data-worktree='atlas'] [role='option']:has-text('Uncommitted changes')", T);
			await until("the diff", async () => plain(await page.locator("[data-git-diff]").innerText().catch(() => "")), (t) => t.includes("PRIVATE-DIFF-LINE"), 15_000);

			// The conflict, both sides.
			await page.goto(`${wsUrl}/conflicts?id=${conflictId}`, { waitUntil: "domcontentloaded" });
			const view = page.locator(`[data-conflict="${conflictId}"]`);
			await view.locator("[data-conflict-hunk]").first().waitFor(T);
			await until("both versions", () => view.innerText(), (t) => t.includes("PRIVATE-CONFLICT-LINE") && t.includes("June"));
			await shot("conflict");

			// The terminal.
			await page.goto(wsUrl, { waitUntil: "domcontentloaded" });
			await page.waitForSelector(CANVAS_READY, { timeout: 30_000 });
			await page.locator("footer").getByRole("button", { name: "Terminal" }).click();
			await until("a prompt", terminalText, (t) => /[$#]\s*$/.test(t.trim()), 30_000);
			await page.locator("[data-terminal='workspace']").click();
			await page.keyboard.type("echo private-$((40+2))-shell");
			await page.keyboard.press("Enter");
			await until("the output", terminalText, (t) => t.includes("private-42-shell"), 15_000);
			await shot("terminal");

			expect(relayed()).toEqual([]);
		}),
		180_000,
	);

	test(
		"when the runner's address does not answer, the page says it can't be reached and asks the API for nothing instead",
		journey("private-unreachable", pages, async () => {
			runner.direct!.stop(true);
			requests.length = 0;
			await page.goto(`${wsUrl}/files`, { waitUntil: "domcontentloaded" });
			await page.locator("[data-direct-unreachable]").waitFor({ timeout: 30_000 });
			expect(await page.locator("[data-direct-unreachable]").innerText()).toContain("can't be reached");
			await shot("unreachable");
			// Long enough for anything that would fall back to have tried.
			await page.waitForTimeout(3_000);
			expect(relayed()).toEqual([]);
		}),
		90_000,
	);
});
