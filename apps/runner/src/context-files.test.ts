/**
 * Context is files, end to end: a project made from a doc and a project that gets the same doc linked later hold
 * the same files (the docs, the prototype the doc places with its round, the upload and the doc its comment
 * attaches, the prototype's block on the project's canvas), a checkout of the repository the doc names, and the same
 * entries in `.yard/context.json`. In a project's box, `yard context add` links more the same way and `yard context
 * show` prints what the project has.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addBlock, addDoc, docFilePrefix, docIds, noteFragmentName, pageFragment } from "@yard/shared/canvas";
import type { Container } from "@yard/shared/contract";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import { type FakeGithub, startFakeGithub } from "@yard/shared/testing";
import type { BoxSpec } from "./box/driver.ts";
import type { TestRunner } from "./testing/harness.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

const ROOT = join(import.meta.dir, "..", "..", "..");
const YARD = join(ROOT, "docker", "box", "yard.ts");
const BUN = process.execPath;
const DIR = "prototypes/login";

let gh: FakeGithub;
let stack: TestStack;
let alex: Person;
let wsId: string;
let atlasId: string;
let runner: { runnerId: string; test: TestRunner };
const ids = { plan: "", brand: "", extra: "", proto: "", repo: "", note: "" };
const releases: (() => void)[] = [];

const home = () => runner.test.runner.account(wsId).home;
const container = (id: string) => alex.json<Container>(`/v1/containers/${id}`);
const docFile = (id: string, slug: string) => `docs/${docFilePrefix(id)}-${slug}.md`;
const manifest = (slug: string) => JSON.parse(readFileSync(join(home(), slug, ".yard/context.json"), "utf8")) as { key: string; via?: string; files: string[] }[];

/** `yard …` in a project's box, as its agent runs it. */
async function yardIn(box: BoxSpec, session: string, ...args: string[]): Promise<{ code: number; out: string; err: string }> {
	const proc = Bun.spawn([BUN, YARD, ...args], { env: { ...process.env, YARD_BOX_SESSION: session, YARD_RUN_DIR: box.runDir }, stdout: "pipe", stderr: "pipe" });
	const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	return { code, out, err };
}

beforeAll(async () => {
	gh = startFakeGithub();
	stack = await bootStack({ GITHUB_API_URL: gh.url, GITHUB_WEB_URL: gh.url, YARD_ENABLE_FAKE_AGENT: "1" });
	gh.addUser("alexkim-personal-token", { name: "Alex Kim", email: "alex@users.example", repos: ["northport/atlas"] });
	await gh.addRepo("northport/atlas", { files: { "README.md": "# Atlas\n", "src/login.ts": "export const login = 1;\n" } });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	runner = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
	await alex.json("/v1/github/pat", { method: "PUT", json: { token: "ghp_alexkim-personal-token" } });
	atlasId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/repos`, { json: { fullName: "northport/atlas" } })).id;
	await alex.json(`/v1/workspaces/${wsId}/repos`, { json: { repoId: atlasId } });
	await until(async () => (await alex.json<{ repos: { status: string }[] }>(`/v1/workspaces/${wsId}/repos`)).repos[0]?.status === "ready", 15_000, "clone");

	// The prototype's round and the upload a comment attaches, as files of the home.
	for (const [path, text] of Object.entries({ [`${DIR}/prototype.json`]: "{}", [`${DIR}/round-1/form.html`]: "<p>form</p>", [`${DIR}/round-1/shots/form.png`]: "png", [`${DIR}/round-1/assets/app.css`]: "p{}", "uploads/ref.png": "ref" })) {
		mkdirSync(join(home(), path, ".."), { recursive: true });
		writeFileSync(join(home(), path), text);
	}
	// The workspace's document: "Plan" places the prototype and names the repository; the comment attaches "Brand".
	Object.assign(
		ids,
		await stack.api.deps.rooms.edit(docIds.workspace(wsId), runner.runnerId, (doc) => {
			const brand = addDoc(doc, { title: "Brand" });
			applyMarkdownToFragment(pageFragment(doc, brand.id), "Colours and type.\n", "test");
			const repo = addBlock(doc, { type: "repo", x: 0, y: 0, title: "northport/atlas", repoId: atlasId, slug: "atlas", filed: true });
			const proto = addBlock(doc, {
				type: "prototype",
				x: 0,
				y: 0,
				title: "Login",
				dir: DIR,
				round: 1,
				filed: true,
				screens: [{ id: "form", name: "Form", page: `${DIR}/round-1/form.html`, image: `${DIR}/round-1/shots/form.png` }],
				comments: [{ id: "cmt_1", screen: "form", text: "Bigger button", author: "Alex K", at: "2026-10-01T10:00:00.000Z", x: 0.4, y: 0.7, attachments: [{ kind: "file", path: "uploads/ref.png", name: "ref.png" }, { kind: "doc", id: brand.id, name: "Brand" }] }],
			});
			const plan = addDoc(doc, { title: "Plan" });
			applyMarkdownToFragment(pageFragment(doc, plan.id), `What we build.\n\n[[block:${proto.id}]](Login)\n\n[[block:${repo.id}]](northport/atlas)\n`, "test");
			const note = addBlock(doc, { type: "note", x: 0, y: 0, title: "Copy", filed: true });
			applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(note.id)), "# Copy\n\nShort words.\n", "test");
			const extra = addDoc(doc, { title: "Extra" });
			applyMarkdownToFragment(pageFragment(doc, extra.id), `See [[block:${note.id}]](Copy).\n`, "test");
			return { plan: plan.id, brand: brand.id, extra: extra.id, proto: proto.id, repo: repo.id, note: note.id };
		}),
	);
	// The docs' files are written by the runner from the document.
	await until(() => existsSync(join(home(), docFile(ids.plan, "plan"))) && existsSync(join(home(), docFile(ids.extra, "extra"))), 20_000, "the docs' files");
}, 120_000);

afterAll(async () => {
	for (const release of releases) release();
	await stack?.stop();
	gh?.stop();
});

/** What a project has of the plan, from its directory. */
const files = (slug: string) =>
	[docFile(ids.plan, "plan"), docFile(ids.brand, "brand"), `${DIR}/prototype.json`, `${DIR}/round-1/form.html`, `${DIR}/round-1/shots/form.png`, `${DIR}/round-1/assets/app.css`, "uploads/ref.png", `.yard/canvas/${ids.proto}.json`, "atlas/src/login.ts"].map((path) => [path, existsSync(join(home(), slug, path))]);

describe("context is files, in a project", () => {
	let made: Container;
	let linked: Container;

	test("a project made from a doc holds the doc's file and the files of everything it depends on", async () => {
		made = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Build the login", context: [{ kind: "doc", id: ids.plan }], start: false } });
		await until(async () => (await container(made.id)).status === "draft", 60_000, "the project");
		await until(() => files(made.slug).every(([, there]) => there), 20_000, "its files");
		expect(files(made.slug).filter(([, there]) => !there)).toEqual([]);
		// The prototype is on its canvas, and its manifest says what pulled each thing in.
		const entries = manifest(made.slug);
		const by = (prefix: string) => entries.find((entry) => entry.key.startsWith(prefix));
		expect(by(`doc:${ids.plan}`)?.via).toBeUndefined();
		expect(by(`block:${ids.proto}`)?.via).toBe(`doc:${ids.plan}`);
		expect(by("file:uploads/ref.png")?.via).toStartWith(`block:${ids.proto}`);
		expect(by(`doc:${ids.brand}`)?.via).toStartWith(`block:${ids.proto}`);
		expect((await container(made.id)).repos.map((r) => r.slug)).toContain("atlas");
	}, 120_000);

	test("a project that gets the same doc linked later holds the same files, a read-only checkout and the same manifest", async () => {
		linked = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Something else", start: false } });
		await until(async () => (await container(linked.id)).status === "draft", 60_000, "the second project");
		const res = await alex.json<{ copied: number }>(`/v1/containers/${linked.id}/links`, { json: { context: [{ kind: "doc", id: ids.plan }] } });
		expect(res.copied).toBeGreaterThan(0);
		await until(() => files(linked.slug).every(([, there]) => there), 30_000, "its files");
		expect(files(linked.slug)).toEqual(files(made.slug));
		expect((await container(linked.id)).repos.find((r) => r.slug === "atlas")?.mode).toBe("readonly");
		const keys = (slug: string) => manifest(slug).map((entry) => `${entry.key} ← ${entry.via ?? "given"}`).sort();
		expect(keys(linked.slug)).toEqual(keys(made.slug));
		// The project's row keeps the same, for its page.
		expect((await container(linked.id)).context?.map((entry) => entry.key).sort()).toEqual(manifest(linked.slug).map((entry) => entry.key).sort());
	}, 120_000);

	test("in the project's box, yard context add links a doc by its path, with what it depends on; yard context show lists it all", async () => {
		const box = runner.test.runner.boxes.spec(runner.test.runner.account(wsId), linked.slug);
		releases.push(runner.test.runner.boxCli.hold(box));
		mkdirSync(join(box.runDir, "cli"), { recursive: true });
		const session = stack.api.deps.boxSessions.issue({ userId: alex.id, workspaceId: wsId, container: linked.slug, kind: "turn", ref: "trn_test", ttlMs: 30 * 60_000 });
		const added = await yardIn(box, session, "context", "add", docFile(ids.extra, "extra"));
		expect(added.err).toBe("");
		expect(added.code).toBe(0);
		expect(added.out).toContain("Added to this project, with what it depends on");
		expect(added.out).toContain("- Doc “Extra”");
		expect(added.out).toContain("  - Note “Copy”");
		await until(() => existsSync(join(home(), linked.slug, docFile(ids.extra, "extra"))) && existsSync(join(home(), linked.slug, "canvas", `${ids.note}.md`)), 20_000, "the doc and its note");
		expect(manifest(linked.slug).some((entry) => entry.key.startsWith(`doc:${ids.extra}`))).toBe(true);
		const shown = await yardIn(box, session, "context");
		expect(shown.code).toBe(0);
		expect(shown.out).toContain("- Doc “Plan”");
		expect(shown.out).toContain(`  - Prototype “Login” — ${DIR}/prototype.json`);
		expect(shown.out).toContain("- Doc “Extra”");
		// A path outside the workspace is refused.
		const outside = await yardIn(box, session, "context", "add", "../etc/passwd");
		expect(outside.code).not.toBe(0);
		expect(outside.err).toContain("is not a path inside the workspace home");
	}, 120_000);
});
