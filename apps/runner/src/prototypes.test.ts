import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { addBlock, type BlockOf, connectBlocks, deleteBlocks, docIds, getBlock, noteFragmentName, pendingComments, prototypeRefineMessage, prototypeRequestMessage, readBlocks, readEdges, sendForRefine, SPEC_FRAGMENT, updateBlock } from "@yard/shared/canvas";
import type { Container } from "@yard/shared/contract";
import { formatAnswers } from "@yard/shared/chat";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import { startFakeGithub, type FakeGithub } from "@yard/shared/testing";
import { log } from "./log.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";
import type { TestRunner } from "./testing/harness.ts";

/**
 * Prototypes end to end without a browser: the block's own chat makes round 1 with the scripted agent (which runs
 * the real `yard-canvas prototype`), a refine makes round 2 and turns the comments it used into history, and a
 * project made from the prototype (directly, and through a spec) gets the round's pages in its directory, the
 * prototype in its context and the open comments in its first instructions.
 */
let gh: FakeGithub;
let stack: TestStack;
let alex: Person;
let wsId: string;
let runner: { runnerId: string; test: TestRunner };

type Proto = BlockOf<"prototype">;
const rooms = () => stack.api.deps.rooms;
const wsDoc = () => docIds.workspace(wsId);
const home = () => runner.test.runner.account(wsId).home;
const container = (id: string) => alex.json<Container>(`/v1/containers/${id}`);
const proto = async (id: string) => (await rooms().read(wsDoc(), runner.runnerId, (doc) => getBlock(doc, id))) as Proto;
const DIR = "prototypes/bulk-select-in-the-asset-library";

beforeAll(async () => {
	gh = startFakeGithub();
	stack = await bootStack({ GITHUB_API_URL: gh.url, GITHUB_WEB_URL: gh.url, YARD_ENABLE_FAKE_AGENT: "1" });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	runner = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
}, 90_000);

afterAll(async () => {
	await stack?.stop();
});

describe("prototypes", () => {
	let protoId = "";
	let noteId = "";

	test("the block's own chat makes round 1: pages, pictures and the manifest under prototypes/<slug>/, and the block shows them", async () => {
		// What "Prototype" on a selection does in the browser: the block at once, connected, then the request in its own chat.
		({ protoId, noteId } = await rooms().edit(wsDoc(), runner.runnerId, (doc) => {
			const note = addBlock(doc, { type: "note", x: 0, y: 0, title: "Support thread" });
			applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(note.id)), "# Support thread\n\nPeople want to delete many assets at once.\n", "test");
			const block = addBlock(doc, { type: "prototype", x: 400, y: 0, title: "Bulk select in the asset library", request: { what: "Bulk select in the asset library" } });
			connectBlocks(doc, block.id, note.id);
			return { protoId: block.id, noteId: note.id };
		}));
		const chat = await alex.json<{ id: string }>(`/v1/workspaces/${wsId}/block-chats`, { json: { blockId: protoId, sheetId: null, title: "Bulk select in the asset library" } });
		await alex.json(`/v1/chats/${chat.id}/messages`, { json: { text: prototypeRequestMessage({ what: "Bulk select in the asset library", blocks: ["Support thread"] }), contextBlockIds: [noteId] } });
		// The block says it is working while the turn runs.
		await until(async () => (await alex.json<{ chats: { blockId: string; working: boolean }[] }>(`/v1/workspaces/${wsId}/block-chats?sheet=first`)).chats.some((c) => c.blockId === protoId && c.working), 20_000, "the block to be working");
		await until(async () => (await proto(protoId)).round === 1, 60_000, "round 1");

		const block = await proto(protoId);
		expect(block).toMatchObject({ title: "Bulk select in the asset library", dir: DIR, round: 1, rounds: [] });
		expect(block.screens.map((s) => [s.id, s.page, s.image, !!s.capture])).toEqual([
			["today", "", `${DIR}/round-1/shots/today.png`, true],
			["selecting", `${DIR}/round-1/selecting.html`, `${DIR}/round-1/shots/selecting.png`, false],
			["bulk-bar", `${DIR}/round-1/bulk-bar.html`, `${DIR}/round-1/shots/bulk-bar.png`, false],
		]);
		// The files are in the workspace directory, where Files shows them.
		for (const file of ["prototype.json", "round-1/selecting.html", "round-1/bulk-bar.html", "round-1/assets/app.css", "round-1/shots/today.png", "round-1/shots/bulk-bar.png"]) expect(existsSync(join(home(), DIR, file))).toBe(true);
		// The manifest says what it was made from, and the block is still connected to it.
		expect(block.sources).toContain(`block:${noteId}`);
		expect((await rooms().read(wsDoc(), runner.runnerId, (doc) => readEdges(doc))).some((e) => e.from === protoId && e.to === noteId)).toBe(true);
		// One block shows the folder: the command filled the one that was there.
		expect((await rooms().read(wsDoc(), runner.runnerId, (doc) => readBlocks(doc))).filter((b) => b.type === "prototype")).toHaveLength(1);
		await until(async () => !(await alex.json<{ chats: { blockId: string; working: boolean }[] }>(`/v1/workspaces/${wsId}/block-chats?sheet=first`)).chats.some((c) => c.blockId === protoId && c.working), 30_000, "the turn to end");
	}, 120_000);

	test("Refine sends the open comments and makes round 2: they become its history, the other screen is unchanged, round 1 stays", async () => {
		const before = await proto(protoId);
		const at = new Date().toISOString();
		// One comment on one screen; "Refine" marks it as sent for round 2 and writes one message.
		const { comments, sent } = sendForRefine([{ id: "cmt_a", screen: "bulk-bar", text: "Say how many assets are selected.", author: "Alex K", authorId: "usr_x", at }], before.round);
		// The capture of today is marked "Not kept": round 2 leaves it out, whatever the agent copies.
		await rooms().edit(wsDoc(), runner.runnerId, (doc) => void updateBlock(doc, protoId, { comments, screens: before.screens.map((s) => (s.id === "today" ? { ...s, kept: false } : s)) } as never));
		const chat = await alex.json<{ id: string }>(`/v1/workspaces/${wsId}/block-chats`, { json: { blockId: protoId, sheetId: null } });
		const text = prototypeRefineMessage({ title: before.title, dir: before.dir, round: before.round, screens: before.screens, comments: sent });
		expect(text).toContain("Screen “Bulk bar” (id bulk-bar, page prototypes/bulk-select-in-the-asset-library/round-1/bulk-bar.html):");
		await alex.json(`/v1/chats/${chat.id}/messages`, { json: { text, contextBlockIds: [protoId] } });
		// A comment written while the agent works is not part of this refine.
		await rooms().edit(wsDoc(), runner.runnerId, (doc) => {
			const now = getBlock(doc, protoId) as Proto;
			updateBlock(doc, protoId, { comments: [...now.comments, { id: "cmt_b", screen: "selecting", text: "Show the count here too.", author: "Alex K", authorId: "usr_x", at }] } as never);
		});
		await until(async () => (await proto(protoId)).round === 2, 60_000, "round 2");

		const block = await proto(protoId);
		expect(block.screens.map((s) => s.page)).toEqual([`${DIR}/round-2/selecting.html`, `${DIR}/round-2/bulk-bar.html`]);
		// Round 1 can still be looked at: its screens are kept on the block and its files are untouched.
		expect(block.rounds.map((r) => [r.round, r.screens.length])).toEqual([[1, 3]]);
		expect(existsSync(join(home(), DIR, "round-1/shots/bulk-bar.png"))).toBe(true);
		// The comment it used is history; the one written meanwhile is still open.
		expect(block.comments.map((c) => [c.id, c.usedInRound, c.sentForRound])).toEqual([
			["cmt_a", 2, undefined],
			["cmt_b", undefined, undefined],
		]);
		expect(pendingComments(block.comments).map((c) => c.id)).toEqual(["cmt_b"]);
		// The screen without a comment was copied unchanged; the commented one was reworked.
		const file = (path: string) => readFileSync(join(home(), DIR, path));
		expect(file("round-2/selecting.html").equals(file("round-1/selecting.html"))).toBe(true);
		expect(file("round-2/shots/selecting.png").equals(file("round-1/shots/selecting.png"))).toBe(true);
		expect(file("round-2/bulk-bar.html").equals(file("round-1/bulk-bar.html"))).toBe(false);
		await until(async () => !(await alex.json<{ chats: { blockId: string; working: boolean }[] }>(`/v1/workspaces/${wsId}/block-chats?sheet=first`)).chats.some((c) => c.blockId === protoId && c.working), 30_000, "the turn to end");
	}, 120_000);

	test("a manifest that names a picture that is not there, or a folder outside prototypes/, is refused", async () => {
		const requests = join(home(), ".yard/run/canvas");
		mkdirSync(requests, { recursive: true });
		const ask = async (name: string, request: Record<string, unknown>) => {
			writeFileSync(join(requests, `${name}.json`), JSON.stringify(request));
			await until(() => existsSync(join(requests, `${name}.result.json`)), 20_000, "the runner's answer");
			return JSON.parse(readFileSync(join(requests, `${name}.result.json`), "utf8")) as { ok: boolean; error?: string };
		};
		mkdirSync(join(home(), "prototypes/broken/round-1"), { recursive: true });
		writeFileSync(join(home(), "prototypes/broken/round-1/a.html"), "<p>a</p>");
		writeFileSync(join(home(), "prototypes/broken/prototype.json"), JSON.stringify({ title: "Broken", rounds: [{ round: 1, screens: [{ id: "a", name: "A", page: "round-1/a.html", image: "round-1/shots/a.png" }] }] }));
		const missing = await ask("p1", { op: "prototype", dir: "prototypes/broken" });
		expect(missing.ok).toBe(false);
		expect(missing.error).toContain("prototypes/broken/round-1/shots/a.png");
		expect((await ask("p2", { op: "prototype", dir: "uploads" })).ok).toBe(false);
		expect((await ask("p3", { op: "prototype", dir: "prototypes/../canvas" })).ok).toBe(false);
		expect((await rooms().read(wsDoc(), runner.runnerId, (doc) => readBlocks(doc))).filter((b) => b.type === "prototype")).toHaveLength(1);
		rmSync(join(home(), "prototypes/broken"), { recursive: true, force: true });
	}, 60_000);

	test("asked without --block, the command fills the one block still waiting for its prototype instead of adding a second", async () => {
		const requests = join(home(), ".yard/run/canvas");
		mkdirSync(requests, { recursive: true });
		const ask = async (name: string, request: Record<string, unknown>) => {
			writeFileSync(join(requests, `${name}.json`), JSON.stringify(request));
			await until(() => existsSync(join(requests, `${name}.result.json`)), 20_000, "the runner's answer");
			return JSON.parse(readFileSync(join(requests, `${name}.result.json`), "utf8")) as { ok: boolean; blockId?: string; existing?: boolean; error?: string };
		};
		const folder = (slug: string) => {
			mkdirSync(join(home(), `prototypes/${slug}/round-1/shots`), { recursive: true });
			writeFileSync(join(home(), `prototypes/${slug}/round-1/shots/a.png`), "png");
			writeFileSync(join(home(), `prototypes/${slug}/prototype.json`), JSON.stringify({ title: slug, rounds: [{ round: 1, screens: [{ id: "a", name: "A", image: "round-1/shots/a.png", capture: true }] }] }));
		};
		const empty = () => rooms().edit(wsDoc(), runner.runnerId, (doc) => addBlock(doc, { type: "prototype", x: 900, y: 0, title: "Garden theme", request: { what: "Garden theme" } }).id);
		const waiting = await empty();
		folder("garden-theme");
		expect(await ask("w1", { op: "prototype", dir: "prototypes/garden-theme" })).toMatchObject({ ok: true, blockId: waiting, existing: true });
		expect(await proto(waiting)).toMatchObject({ dir: "prototypes/garden-theme", round: 1 });
		// Two blocks waiting: which one is meant cannot be told, so the folder gets a block of its own.
		const [a, b] = [await empty(), await empty()];
		folder("other-theme");
		const made = await ask("w2", { op: "prototype", dir: "prototypes/other-theme" });
		expect(made).toMatchObject({ ok: true, existing: false });
		expect([a, b, waiting]).not.toContain(made.blockId);
		await rooms().edit(wsDoc(), runner.runnerId, (doc) => void deleteBlocks(doc, [waiting, a, b, made.blockId!]));
		for (const slug of ["garden-theme", "other-theme"]) rmSync(join(home(), `prototypes/${slug}`), { recursive: true, force: true });
	}, 60_000);

	test("the manifest's limit is 4 MB in UTF-8 bytes: a long change log is taken, a larger one is refused with its size, and following it leaves the block alone", async () => {
		const requests = join(home(), ".yard/run/canvas");
		mkdirSync(requests, { recursive: true });
		const ask = async (name: string, request: Record<string, unknown>) => {
			writeFileSync(join(requests, `${name}.json`), JSON.stringify(request));
			await until(() => existsSync(join(requests, `${name}.result.json`)), 30_000, "the runner's answer");
			return JSON.parse(readFileSync(join(requests, `${name}.result.json`), "utf8")) as { ok: boolean; blockId?: string; round?: number; error?: string };
		};
		const slug = "long-change-log";
		const dir = join(home(), `prototypes/${slug}`);
		for (let n = 1; n <= 40; n++) {
			mkdirSync(join(dir, `round-${n}/shots`), { recursive: true });
			writeFileSync(join(dir, `round-${n}/shots/a.png`), "png");
		}
		// Every round at the schema's caps: 60 changes and 60 untouched entries with their longest texts, written in `char`.
		const manifest = (rounds: number, char: string) => {
			const text = (n: number) => char.repeat(n);
			const changes = { changed: Array.from({ length: 60 }, () => ({ what: text(400), why: text(600), screens: ["a"] })), untouched: Array.from({ length: 60 }, () => ({ what: text(400), note: text(400) })) };
			return JSON.stringify({ title: "Long change log", rounds: Array.from({ length: rounds }, (_, i) => ({ round: i + 1, screens: [{ id: "a", name: "A", image: `round-${i + 1}/shots/a.png`, capture: true }], changes })) });
		};
		const write = (text: string) => writeFileSync(join(dir, "prototype.json"), text);
		const block = async (id: string) => (await rooms().read(wsDoc(), runner.runnerId, (doc) => getBlock(doc, id))) as Proto;

		// About 330 000 three-byte characters, about 1 MB: taken.
		const wide = manifest(3, "語");
		expect(wide.length).toBeLessThan(400_000);
		expect(Buffer.byteLength(wide)).toBeGreaterThan(900_000);
		write(wide);
		const first = await ask("size-1", { op: "prototype", dir: `prototypes/${slug}` });
		expect(first).toMatchObject({ ok: true, round: 3 });
		const id = first.blockId!;

		// About 1.1 MB of ASCII over ten rounds: taken, and the block shows the highest round.
		const long = manifest(10, "x");
		expect(Buffer.byteLength(long)).toBeGreaterThan(1_000_000);
		write(long);
		expect(await ask("size-2", { op: "prototype", dir: `prototypes/${slug}` })).toMatchObject({ ok: true, round: 10 });
		await until(async () => (await block(id)).round === 10, 10_000, "round 10 on the block");
		const before = await block(id);
		expect(before.rounds.map((r) => r.round)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);

		// Over 4 MB: refused with its size and what to trim, and the block is as it was.
		write(manifest(40, "x"));
		const over = await ask("size-3", { op: "prototype", dir: `prototypes/${slug}` });
		expect(over.ok).toBe(false);
		expect(over.error).toMatch(new RegExp(`^prototypes/${slug}/prototype\\.json is 4\\.\\d MB, over the 4 MB limit: shorten the change logs of earlier rounds`));
		expect(await block(id)).toEqual(before);

		// Fewer characters than the limit, more bytes: measured in bytes, so refused.
		const dense = manifest(14, "語");
		expect(dense.length).toBeLessThan(4 * 1024 * 1024);
		expect(Buffer.byteLength(dense)).toBeGreaterThan(4 * 1024 * 1024);
		write(dense);
		const bytes = await ask("size-4", { op: "prototype", dir: `prototypes/${slug}` });
		expect(bytes.error).toMatch(/is 4\.\d MB, over the 4 MB limit/);
		expect(await block(id)).toEqual(before);

		// Written without the command: following the manifest skips it, warns once for this content, and does not throw.
		const warn = spyOn(log, "warn");
		try {
			write(manifest(41, "x"));
			expect(runner.test.runner.docs.followPrototypes(wsId, null)).toBe(0);
			expect(runner.test.runner.docs.followPrototypes(wsId, null)).toBe(0);
			await Bun.sleep(1_500);
			const warned = warn.mock.calls.filter(([event]) => event === "prototype_manifest_too_large");
			expect(warned).toHaveLength(1);
			expect(warned[0]?.[1]).toMatchObject({ dir: `prototypes/${slug}`, block: id });
			expect(await block(id)).toEqual(before);
		} finally {
			warn.mockRestore();
		}
		await rooms().edit(wsDoc(), runner.runnerId, (doc) => void deleteBlocks(doc, [id]));
		rmSync(dir, { recursive: true, force: true });
	}, 120_000);

	test("Start work on a prototype: the project has the round's pages in its directory and context, and the open comments in its first instructions", async () => {
		const made = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { blockIds: [protoId], flow: "direct", start: false } });
		expect(made.links).toContain(protoId);
		expect(made.title).toBe("Bulk select in the asset library");
		// The first instructions name the folder and list the open comment under its screen; the used one is not sent.
		expect(made.instructions).toContain(`${DIR}/round-2/`);
		expect(made.instructions).toContain("Changes still to make");
		expect(made.instructions).toContain(`- Selecting (${DIR}/round-2/selecting.html): Show the count here too. (Alex K)`);
		expect(made.instructions).not.toContain("Say how many assets are selected.");
		await until(async () => (await container(made.id)).status !== "creating", 60_000, "the project to be set up");

		const dir = join(home(), made.slug);
		for (const file of ["prototype.json", "round-2/selecting.html", "round-2/bulk-bar.html", "round-2/assets/app.css", "round-2/shots/bulk-bar.png", "round-2/shots/today.png"]) expect(existsSync(join(dir, DIR, file))).toBe(true);
		// The current round only: earlier rounds stay in the workspace.
		expect(existsSync(join(dir, DIR, "round-1"))).toBe(false);
		// The block is in the project's document, as its context, with the same paths.
		const copy = (await rooms().read(docIds.container(wsId, made.slug), runner.runnerId, (doc) => readBlocks(doc).find((b) => b.type === "prototype"))) as Proto & { origin?: string };
		expect(copy).toMatchObject({ origin: protoId, dir: DIR, round: 2, rounds: [] });
		expect(copy.screens.map((s) => s.page)).toContain(`${DIR}/round-2/bulk-bar.html`);
		await alex.json(`/v1/containers/${made.id}?force=true`, { method: "DELETE" });
	}, 120_000);

	test("Create spec, then Write spec: the spec shows the screens, and its project has the pages of that round", async () => {
		const block = await proto(protoId);
		const markdown = `# ${block.title}\n\n![Bulk bar](${DIR}/round-2/shots/bulk-bar.png)\n`;
		// What "Create spec" on the block does in the browser: a spec block connected to the prototype and to what it was made from.
		const specId = await rooms().edit(wsDoc(), runner.runnerId, (doc) => {
			const spec = addBlock(doc, { type: "spec", x: 900, y: 0, title: "" });
			applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(spec.id)), markdown, "test");
			connectBlocks(doc, spec.id, protoId);
			connectBlocks(doc, spec.id, noteId);
			return spec.id;
		});
		const made = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { specBlockId: specId, start: false } });
		expect([...made.links].sort()).toEqual([protoId, noteId].sort());
		expect(made.instructions).toContain("Show the count here too.");
		await until(async () => (await container(made.id)).status !== "creating", 60_000, "the project to be set up");
		const dir = join(home(), made.slug);
		expect(existsSync(join(dir, DIR, "round-2/bulk-bar.html"))).toBe(true);
		expect(existsSync(join(dir, DIR, "round-2/shots/bulk-bar.png"))).toBe(true);
		expect(existsSync(join(dir, DIR, "prototype.json"))).toBe(true);
		const spec = await rooms().read(docIds.container(wsId, made.slug), runner.runnerId, (doc) => fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT)));
		expect(spec).toContain("round-2/shots/bulk-bar.png");
		expect((await rooms().read(docIds.container(wsId, made.slug), runner.runnerId, (doc) => readBlocks(doc))).some((b) => b.type === "prototype" && b.dir === DIR)).toBe(true);
		await alex.json(`/v1/containers/${made.id}?force=true`, { method: "DELETE" });
	}, 120_000);

	test("a prototype asked for inside a project is written into the project's directory and document, not into the workspace's library", async () => {
		const made = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Folder permissions", blockIds: [], flow: "direct", start: false } });
		await until(async () => (await container(made.id)).status !== "creating", 60_000, "the project to be set up");
		const before = (await rooms().read(wsDoc(), runner.runnerId, (doc) => readBlocks(doc))).filter((b) => b.type === "prototype").length;
		const chats = await alex.json<{ chats: { id: string }[] }>(`/v1/workspaces/${wsId}/chats?container=${made.id}`);
		await alex.json(`/v1/chats/${chats.chats[0]!.id}/messages`, { json: { text: "Make a prototype: Share a folder" } });
		const inProject = () => rooms().read(docIds.container(wsId, made.slug), runner.runnerId, (doc) => readBlocks(doc).find((b) => b.type === "prototype")) as Promise<Proto | undefined>;
		await until(async () => (await inProject())?.round === 1, 60_000, "the project's prototype");
		const block = (await inProject())!;
		expect(block).toMatchObject({ dir: "prototypes/share-a-folder", title: "Share a folder" });
		expect((block as { origin?: string }).origin).toBeUndefined();
		expect(existsSync(join(home(), made.slug, "prototypes/share-a-folder/round-1/bulk-bar.html"))).toBe(true);
		expect(existsSync(join(home(), "prototypes/share-a-folder"))).toBe(false);
		expect((await rooms().read(wsDoc(), runner.runnerId, (doc) => readBlocks(doc))).filter((b) => b.type === "prototype")).toHaveLength(before);
		await until(async () => (await container(made.id)).agentState !== "running", 60_000, "the agent to finish");
		await alex.json(`/v1/containers/${made.id}?force=true`, { method: "DELETE" });
	}, 120_000);

	test("a round written to the manifest by hand (no yard-canvas prototype) reaches the block once the turn ends, and its comments leave Refine", async () => {
		// A comment sent for round 3, as Refine marks it.
		const before = await proto(protoId);
		const at = new Date().toISOString();
		const { comments } = sendForRefine([...before.comments, { id: "cmt_c", screen: "bulk-bar", text: "Make the bar sticky.", author: "Alex K", authorId: "usr_x", at }], before.round);
		await rooms().edit(wsDoc(), runner.runnerId, (doc) => void updateBlock(doc, protoId, { comments } as never));
		expect((await proto(protoId)).comments.find((c) => c.id === "cmt_c")).toMatchObject({ sentForRound: 3 });

		// The agent copies round 2 into round 3 and adds it to prototype.json, but never runs the command.
		const dir = join(home(), DIR);
		const manifest = JSON.parse(readFileSync(join(dir, "prototype.json"), "utf8")) as { rounds: { round: number; screens: { page?: string; image: string }[]; changes?: unknown }[] };
		const two = manifest.rounds.find((r) => r.round === 2)!;
		const moved = (path: string) => path.replace("round-2/", "round-3/");
		for (const screen of two.screens) {
			for (const path of [screen.page, screen.image].filter((p): p is string => !!p)) {
				mkdirSync(join(dir, moved(path), ".."), { recursive: true });
				writeFileSync(join(dir, moved(path)), readFileSync(join(dir, path)));
			}
		}
		manifest.rounds.push({ round: 3, screens: two.screens.map((screen) => ({ ...screen, ...(screen.page ? { page: moved(screen.page) } : {}), image: moved(screen.image) })), changes: { changed: [{ what: "Sticky bar", why: "A comment asked for it", screens: ["bulk-bar"] }], untouched: [{ what: "Chat list on the right" }] } });
		writeFileSync(join(dir, "prototype.json"), `${JSON.stringify(manifest, null, 2)}\n`);
		const chat = await alex.json<{ id: string }>(`/v1/workspaces/${wsId}/block-chats`, { json: { blockId: protoId, sheetId: null } });
		await alex.json(`/v1/chats/${chat.id}/messages`, { json: { text: "@@say Round 3 is written.", contextBlockIds: [protoId] } });
		await until(async () => !(await alex.json<{ chats: { blockId: string; working: boolean }[] }>(`/v1/workspaces/${wsId}/block-chats?sheet=first`)).chats.some((c) => c.blockId === protoId && c.working), 30_000, "the turn to end");

		await until(async () => (await proto(protoId)).round === 3, 15_000, "round 3 on the block");
		const block = await proto(protoId);
		expect(block.screens.map((s) => s.page)).toEqual(["", `${DIR}/round-3/selecting.html`, `${DIR}/round-3/bulk-bar.html`]);
		expect(block.rounds.map((r) => r.round)).toEqual([1, 2]);
		// The round's change log is on the block; the earlier rounds keep theirs (none was written for them).
		expect(block.changes).toEqual({ changed: [{ what: "Sticky bar", why: "A comment asked for it", screens: ["bulk-bar"] }], untouched: [{ what: "Chat list on the right" }] });
		expect(block.rounds.map((r) => r.changes)).toEqual([{ changed: [], untouched: [] }, { changed: [], untouched: [] }]);
		// The comment sent for it is its history now: Refine no longer offers it.
		expect(block.comments.find((c) => c.id === "cmt_c")).toMatchObject({ usedInRound: 3 });
		expect(pendingComments(block.comments).map((c) => c.id)).not.toContain("cmt_c");
	}, 120_000);
	test("a prototype with nothing to go on asks first, with the References choice; answering makes round 1", async () => {
		const id = await rooms().edit(wsDoc(), runner.runnerId, (doc) => addBlock(doc, { type: "prototype", x: 0, y: 900, title: "Client portal", request: { what: "Client portal" } }).id);
		const chat = await alex.json<{ id: string }>(`/v1/workspaces/${wsId}/block-chats`, { json: { blockId: id, sheetId: null, title: "Client portal" } });
		const text = prototypeRequestMessage({ what: "Client portal" });
		expect(text).toContain("No context was given");
		await alex.json(`/v1/chats/${chat.id}/messages`, { json: { text, contextBlockIds: [] } });
		type State = { blockId: string; working: boolean; status: string; questions: { id: string; question: string; type: string; options?: string[] }[] };
		const stateOf = async () => (await alex.json<{ chats: State[] }>(`/v1/workspaces/${wsId}/block-chats?sheet=first`)).chats.find((c) => c.blockId === id);
		// The turn ends with questions and no round: the block shows "Needs your answers".
		await until(async () => (await stateOf())?.status === "awaiting_input", 60_000, "the questions");
		const asked = (await stateOf())!.questions;
		expect(asked.find((q) => q.question === "References for the prototype")?.options).toEqual(["Research similar products and designs", "Find reference images for me to approve", "No references, just start"]);
		expect((await proto(id)).round).toBe(0);
		// Answering starts round 1.
		await alex.json(`/v1/chats/${chat.id}/messages`, { json: { text: formatAnswers(asked as never, { for: "Clients see their files", platform: "Web", refs: "No references, just start" }), contextBlockIds: [id] } });
		await until(async () => (await proto(id)).round === 1, 60_000, "round 1 after the answers");
		expect((await proto(id)).dir).toBe("prototypes/client-portal");
		await until(async () => !(await stateOf())?.working, 30_000, "the turn to end");
	}, 120_000);
});

