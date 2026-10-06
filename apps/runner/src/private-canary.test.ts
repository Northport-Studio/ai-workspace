/**
 * The canary (private content mode, docs/security.md → Private mode): a unique string in every kind of content a
 * private workspace has, and in its secrets, then the flows that would carry them: a chat turn with a tool, a comment,
 * a conflict, a screenshot, an upload, a terminal and a pull request. Afterwards no table of the API's database, and
 * no line the API logged, holds any of them. The pull request's description is the one thing that passes through the
 * API (once, in memory, on its way to GitHub): it must not be stored or logged either.
 */
import { generateKeyPairSync } from "node:crypto";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addBlock, docIds, noteFragmentName, SPEC_FRAGMENT } from "@yard/shared/canvas";
import type { AgentAccount, Chat, Container } from "@yard/shared/contract";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import { startFakeGithub, type FakeGithub } from "@yard/shared/testing";
import { bootPrivateOrg, liveDoc, openSession, type PrivateOrg, type SessionClient, sessionTicket, storedAnywhere } from "./testing/private.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

const apiSrc = join(import.meta.dir, "..", "..", "api", "src");
const { githubInstallation, notification } = (await import(join(apiSrc, "db", "schema", "index.ts"))) as typeof import("../../api/src/db/schema/index.ts");

const tag = Math.random().toString(36).slice(2, 8);
const CANARY = {
	file: `CANARY-FILE-${tag}`,
	note: `CANARY-NOTE-${tag}`,
	spec: `CANARY-SPEC-${tag}`,
	chat: `CANARY-CHAT-${tag}`,
	tool: `CANARY-TOOL-${tag}`,
	comment: `CANARY-COMMENT-${tag}`,
	quote: `CANARY-QUOTE-${tag}`,
	terminal: `CANARY-TERMINAL-${tag}`,
	upload: `CANARY-UPLOAD-${tag}`,
	conflict: `CANARY-CONFLICT-${tag}`,
	screenshot: `CANARY-SCREEN-${tag}`,
	commit: `CANARY-COMMIT-${tag}`,
	agentKey: `sk-canary-key-${tag}-0123456789`,
	githubToken: `ghu_canary-gh-${tag}`,
};
const ALL = Object.values(CANARY);

let gh: FakeGithub;
let stack: TestStack;
let alex: Person;
let vault: PrivateOrg;
let session: SessionClient;
let project: Container;
/** What the API (not the runner, which shares this process here) wrote to the console. */
const apiLog: string[] = [];
const RUNNER_LINE = /^\{"t":"[^"]+","level":/;

const chatOf = (id: string) => alex.json<Chat>(`/v1/chats/${id}`);
const hop = async (url: string) => (await fetch(url, { redirect: "manual" })).headers.get("location")!;
async function say(chatId: string, text: string): Promise<void> {
	const { ref } = await session.call<{ ref: string }>("chat.stash", { workspaceId: vault.wsId, chatId, text });
	expect((await alex.request(`/v1/chats/${chatId}/messages`, { json: { ref, provider: "fake" } })).status).toBe(200);
}
async function settled(chatId: string, agents: number): Promise<Chat> {
	await until(async () => {
		const c = await chatOf(chatId);
		return c.status !== "running" && c.queue.length === 0 && !c.live && c.messages.filter((m) => m.role === "agent").length >= agents;
	}, 30_000, "the turn to end");
	return chatOf(chatId);
}

beforeAll(async () => {
	gh = startFakeGithub();
	const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
	stack = await bootStack({
		YARD_ENABLE_FAKE_AGENT: "1",
		GITHUB_API_URL: gh.url,
		GITHUB_WEB_URL: gh.url,
		GITHUB_APP_ID: "12345",
		GITHUB_APP_SLUG: "yard-dev",
		GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }).toString().replace(/\n/g, "\\n"),
		GITHUB_APP_CLIENT_ID: "Iv1.test",
		GITHUB_APP_CLIENT_SECRET: "secret",
		GITHUB_APP_WEBHOOK_SECRET: "whsec_test",
	});
	// The stand-in GitHub names a person's OAuth token after them: this one's token is the canary.
	gh.addUser(`canary-gh-${tag}`, { name: "Alex Kim", email: "alex@users.example", repos: ["vault/atlas"] });
	await gh.addRepo("vault/atlas", { files: { "README.md": "# atlas\n" } });
	for (const level of ["log", "info", "warn", "error"] as const) {
		const original = console[level].bind(console);
		console[level] = (...args: unknown[]) => {
			const line = args.map(String).join(" ");
			if (!RUNNER_LINE.test(line)) apiLog.push(line);
			original(...args);
		};
	}

	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	vault = await bootPrivateOrg(stack, alex);
	const [installation] = await stack.api.deps.db.select().from(githubInstallation);
	gh.addInstallation(installation!.installationId, "vault");
	session = await openSession(vault.base, (await sessionTicket(alex, vault.wsId)).ticket);
});
afterAll(async () => {
	session?.close();
	gh.stop();
	await stack.stop();
});

describe("canary", () => {
	test("secrets: a GitHub connection and an agent key", async () => {
		const { url } = await alex.json<{ url: string }>("/v1/github/connect-url", { json: { next: "/account" } });
		await hop(await hop(url));
		expect(vault.runner.runner.secrets.githubTokens(alex.id)?.accessToken).toBe(CANARY.githubToken);

		const account = await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake", onRunner: true } });
		await session.call("agent.storeKey", { workspaceId: vault.wsId, accountId: account.id, apiKey: CANARY.agentKey });
		await until(async () => (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts[0]?.status === "active", 5_000, "the key");
	});

	test("content: a file, an upload, a note and a chat turn whose tool prints a canary", async () => {
		const root = { workspaceId: vault.wsId, scope: "workspace" };
		await session.call("fs.write", { root, path: "notes/plan.md", content: `# Plan\n\n${CANARY.file}\n` });

		const ticket = await alex.json<{ mode: string; path: string }>(`/v1/workspaces/${vault.wsId}/uploads`, { json: { name: "brief.txt", size: 40, contentType: "text/plain", purpose: "uploads" } });
		expect(ticket.mode).toBe("relay");
		await session.call("fs.write", { root, path: ticket.path, content: Buffer.from(`${CANARY.upload}\n`).toString("base64"), encoding: "base64" });

		const { doc } = await liveDoc(session, vault.wsId, docIds.workspace(vault.wsId));
		const note = addBlock(doc, { type: "note", x: 40, y: 60, title: "Launch plan", by: "Alex" }, "test");
		applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(note.id)), `# Launch plan\n\n${CANARY.note}\n`, "test");

		const chat = await alex.json<Chat>(`/v1/workspaces/${vault.wsId}/chat`);
		await say(chat.id, `${CANARY.chat}\n@@run echo ${CANARY.tool}\n@@say done`);
		const after = await settled(chat.id, 1);
		expect(after.messages.at(-1)).toMatchObject({ role: "agent", error: null });
		const read = await session.call<{ messages: { role: string; activity?: unknown }[] }>("chat.read", { workspaceId: vault.wsId, chatId: chat.id });
		expect(JSON.stringify(read)).toContain(CANARY.tool);
	}, 90_000);

	test("a comment that mentions someone, on a quoted passage", async () => {
		const hannah = await stack.signUp("hannah@northport.dev", "Hannah Lee");
		const invite = await alex.json<{ url: string }>(`/v1/orgs/${vault.orgId}/invites`, { json: { role: "member" } });
		await hannah.json(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
		const { ref } = await session.call<{ ref: string }>("comment.stash", { workspaceId: vault.wsId, body: `@hannah ${CANARY.comment}`, quote: CANARY.quote });
		const thread = await alex.json<{ id: string; anchor: { quote?: string }; comments: { body: string; onRunner?: boolean; id: string }[] }>(`/v1/workspaces/${vault.wsId}/comments`, {
			json: { anchor: { kind: "text", doc: "note", quote: "" }, ref },
		});
		expect(thread.comments[0]).toMatchObject({ body: "", onRunner: true });
		// Sending the text itself is refused.
		expect((await alex.request(`/v1/workspaces/${vault.wsId}/comments`, { json: { anchor: { kind: "block", blockId: "blk_x" }, body: "plain" } })).status).toBe(409);
		const back = await session.call<{ comments: { body: string; quote: string | null }[] }>("comment.read", { workspaceId: vault.wsId, ids: [thread.comments[0]!.id] });
		expect(back.comments[0]).toEqual({ id: thread.comments[0]!.id, body: `@hannah ${CANARY.comment}`, quote: CANARY.quote } as never);
		// Hannah is told who commented where, without what was said.
		const told = (await stack.api.deps.db.select().from(notification)).filter((n) => n.userId === hannah.id);
		expect(told).toHaveLength(1);
		expect(told[0]).toMatchObject({ title: "Alex Kim mentioned you in Vault", body: "" });
	});

	test("a terminal", async () => {
		const pty = await session.stream("pty.open", { workspaceId: vault.wsId, terminalId: `term_${tag}`, cols: 80, rows: 24 });
		pty.send({ type: "input", data: `echo ${CANARY.terminal}\n` });
		const output = () => pty.chunks.map((c) => ((c as { type: string; data?: string }).type === "output" ? Buffer.from((c as { data: string }).data, "base64").toString() : "")).join("");
		await until(() => output().split(CANARY.terminal).length > 2, 10_000, "the command and its output");
	});

	test("a project with a spec, a conflict on a note, a screenshot, a commit and its pull request", async () => {
		const atlas = await alex.json<{ id: string }>(`/v1/orgs/${vault.orgId}/repos`, { json: { fullName: "vault/atlas" } });
		await alex.json(`/v1/workspaces/${vault.wsId}/repos`, { json: { repoId: atlas.id } });
		await until(async () => (await alex.json<{ repos: { status: string }[] }>(`/v1/workspaces/${vault.wsId}/repos`)).repos[0]?.status === "ready", 15_000, "clone");
		const { ref } = await session.call<{ ref: string }>("chat.stash", { workspaceId: vault.wsId, chatId: null, text: `Bulk select\n${CANARY.chat}` });
		project = await alex.json<Container>(`/v1/workspaces/${vault.wsId}/containers`, { json: { instructionsRef: ref, title: "Bulk select", repos: [{ repoId: atlas.id, mode: "worktree" }] } });
		const root = { workspaceId: vault.wsId, scope: "worktree", container: project.slug, repo: "atlas" };
		await until(() => session.call("git.status", { root }).then(() => true, () => false), 30_000, "the worktree");
		await until(async () => (await alex.json<Container>(`/v1/containers/${project.id}`)).agentState !== "running", 30_000, "the spec turn");

		// The spec, written live.
		const spec = await liveDoc(session, vault.wsId, docIds.container(vault.wsId, project.slug));
		applyMarkdownToFragment(spec.doc.getXmlFragment(SPEC_FRAGMENT), `# Bulk select\n\n${CANARY.spec}\n\n## Acceptance criteria\n\n- [ ] Select many\n`, "test");

		// A note the workspace and the project both changed on the same line: a conflict, settled from the browser.
		const runner = vault.runner.runner;
		const ws = await runner.docs.open({ workspaceId: vault.wsId, container: null });
		const noteId = addBlock(ws.doc, { type: "note", x: 400, y: 60, title: "Dates", by: "Alex" }, "api").id;
		applyMarkdownToFragment(ws.doc.getXmlFragment(noteFragmentName(noteId)), "# Dates\n\nLaunch: May\n", "api");
		await runner.registry.dispatch("container.copyBlocks", { workspaceId: vault.wsId, slug: project.slug, direction: "link", blockIds: [noteId] });
		const inProject = await runner.docs.open({ workspaceId: vault.wsId, container: project.slug });
		await until(() => inProject.doc.getXmlFragment(noteFragmentName(noteId)).length > 0, 5_000, "the note in the project");
		applyMarkdownToFragment(inProject.doc.getXmlFragment(noteFragmentName(noteId)), `# Dates\n\nLaunch: ${CANARY.conflict}\n`, "api");
		applyMarkdownToFragment(ws.doc.getXmlFragment(noteFragmentName(noteId)), "# Dates\n\nLaunch: June\n", "api");
		const taken = (await runner.registry.dispatch("container.copyBlocks", { workspaceId: vault.wsId, slug: project.slug, direction: "syncBack", blockIds: [noteId], actor: { kind: "project", name: "Bulk select", container: project.slug } })) as { conflicts?: { id: string }[] };
		const conflictId = taken.conflicts?.[0]?.id;
		expect(conflictId).toBeTruthy();
		await until(async () => (await alex.json<{ conflicts: { id: string }[] }>(`/v1/workspaces/${vault.wsId}/conflicts`)).conflicts.some((c) => c.id === conflictId), 5_000, "the API to list the conflict");
		const sides = await session.call<{ theirs: string }>("conflict.read", { workspaceId: vault.wsId, id: conflictId });
		expect(sides.theirs).toContain(CANARY.conflict);
		await session.call("conflict.resolve", { workspaceId: vault.wsId, id: conflictId, resolution: { content: `# Dates\n\nLaunch: ${CANARY.conflict} or June\n` } });

		// A screenshot of a page that shows a canary: the API gets the path of the picture, not the picture.
		const browser = await chromiumPath();
		if (browser) {
			const site = Bun.serve({ port: 0, fetch: () => new Response(`<!doctype html><h1>${CANARY.screenshot}</h1>`, { headers: { "content-type": "text/html" } }) });
			process.env.CHROMIUM_PATH ??= browser;
			// The box's screenshot script loads Playwright from here (as `screen.test.ts` does).
			const modules = join(import.meta.dir, "..", "..", "..", "node_modules", ".bun");
			const playwright = (await Array.fromAsync(new Bun.Glob("playwright-core@*").scan({ cwd: modules, onlyFiles: false })))[0];
			if (playwright) process.env.NODE_PATH = join(modules, playwright, "node_modules");
			try {
				const shot = await alex.request(`/v1/workspaces/${vault.wsId}/screenshots`, { json: { mode: "url", url: `http://localhost:${site.port}/`, width: 800, height: 600 } });
				expect(shot.status).toBe(200);
				expect(((await shot.json()) as { path: string }).path).toMatch(/\.png$/);
			} finally {
				await site.stop(true);
			}
		}

		// A commit, pushed, and its pull request described by the runner.
		await session.call("fs.write", { root, path: "select.ts", content: "export const select = 1;\n" });
		await session.call("git.commit", { root, message: `Selection ${CANARY.commit}` });
		await alex.json(`/v1/containers/${project.id}/push`, { json: {} });
		await until(async () => (await alex.json<Container>(`/v1/containers/${project.id}`)).repos[0]?.pushed === true, 15_000, "pushed");
		const current = await alex.json<Container>(`/v1/containers/${project.id}`);
		const repos = current.repos.map((r) => ({ slug: r.slug, branch: r.branch, base: r.base, stats: { commits: r.commits, additions: r.additions, deletions: r.deletions } }));
		const { bodies } = await session.call<{ bodies: Record<string, string> }>("git.prBody", { workspaceId: vault.wsId, container: project.slug, repos });
		await alex.json(`/v1/containers/${project.id}/prs`, { json: { bodies } });
		expect(gh.pulls.at(-1)!.body).toContain(CANARY.commit);
		expect(gh.pulls.at(-1)!.body).toContain(CANARY.spec);
	}, 180_000);

	test("none of it is in any table of the API's database, or in anything the API logged", async () => {
		// Let what the runner reports in the background (sync, canvas changes, git status) arrive first.
		await Bun.sleep(1_500);
		// The search does find what the API is meant to keep: the project's title is metadata.
		expect((await storedAnywhere(stack, ["Bulk select"])).length).toBeGreaterThan(0);
		expect(await storedAnywhere(stack, ALL)).toEqual([]);
		const logged = apiLog.join("\n");
		expect(ALL.filter((c) => logged.includes(c))).toEqual([]);
	});
});

/** Playwright's Chromium, when it is installed here (the screenshot flow needs a browser). */
async function chromiumPath(): Promise<string | null> {
	if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
	try {
		const { chromium } = await import("@playwright/test");
		const path = chromium.executablePath();
		return path && (await Bun.file(path).exists()) ? path : null;
	} catch {
		return null;
	}
}
