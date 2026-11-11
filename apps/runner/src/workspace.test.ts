import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addBlock, deleteBlocks, docIds, getBlock, moveBlocks, noteFragmentName, readBlocks } from "@yard/shared/canvas";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import { DocProvider, HubSocket, type HubEvent } from "@yard/shared/realtime";
import { startFakeS3, type FakeS3 } from "@yard/shared/testing";
import * as Y from "yjs";
import { bootStack, ORIGIN, type Person, type TestStack, until } from "./testing/stack.ts";
import { git, type TestRunner } from "./testing/harness.ts";

let stack: TestStack;
let s3: FakeS3;
let alex: Person; // org owner
let hannah: Person; // org member
let mallory: Person; // another org
let orgId: string;
let runner: { runnerId: string; test: TestRunner };
let wsId: string;
let home: string;
const sockets: HubSocket[] = [];

const hub = (who: Person, origin = ORIGIN) => {
	const socket = new HubSocket({ url: `${stack.url.replace("http", "ws")}/ws`, headers: { cookie: who.cookie, origin }, backoffMinMs: 50, pingEveryMs: 60_000 });
	socket.start();
	sockets.push(socket);
	return socket;
};

async function openDoc(who: Person, docId: string) {
	const socket = hub(who);
	const doc = new Y.Doc();
	const provider = new DocProvider(socket, docId, doc);
	await provider.whenSynced(8000);
	return { socket, doc, provider };
}

beforeAll(async () => {
	stack = await bootStack();
	s3 = startFakeS3("northport-yard");
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const invite = await alex.json<{ url: string }>(`/v1/orgs/${orgId}/invites`, { json: { role: "member" } });
	hannah = await stack.signUp("hannah@northport.dev", "Hannah Lee");
	await hannah.json(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
	mallory = await stack.signUp("mallory@elsewhere.dev", "Mallory");
	await mallory.json("/v1/orgs", { json: { name: "Elsewhere" } });
	runner = await stack.startRunner(alex, orgId, "northport-gpu-01");
});
afterAll(async () => {
	for (const s of sockets) s.stop();
	s3.stop();
	await stack.stop();
});

const workspace = (who: Person = alex) => who.json<{ id: string; status: string; role: string; blockCount: number; head: string | null; runner: { online: boolean } | null; slug: string; error: string | null }>(`/v1/workspaces/${wsId}`);

describe("workspaces", () => {
	test("creating one provisions a home on the chosen runner", async () => {
		const created = await alex.json<{ id: string; status: string; slug: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId: runner.runnerId } });
		expect(created).toMatchObject({ status: "provisioning", slug: "asset-library" });
		wsId = created.id;
		await until(async () => (await workspace()).status === "ready", 10_000, "provisioning");
		home = runner.test.runner.account(wsId).home;
		for (const dir of ["canvas", "uploads", "contexts", ".yard", ".git"]) expect(existsSync(join(home, dir))).toBe(true);
		const listed = await alex.json<{ workspaces: { id: string; runner: { name: string; online: boolean } }[] }>(`/v1/orgs/${orgId}/workspaces`);
		expect(listed.workspaces[0]).toMatchObject({ id: wsId, runner: { name: "northport-gpu-01", online: true } });
		expect((await alex.json<{ runners: { workspaceCount: number }[] }>(`/v1/orgs/${orgId}/runners`)).runners[0]!.workspaceCount).toBe(1);
	});

	test("an offline or foreign runner cannot be chosen, and other orgs see nothing", async () => {
		const offline = await alex.json<{ runner: { id: string } }>(`/v1/orgs/${orgId}/runners`, { json: { name: "yard-server-01" } });
		expect((await alex.request(`/v1/orgs/${orgId}/workspaces`, { json: { name: "X", runnerId: offline.runner.id } })).status).toBe(409);
		const theirOrg = (await mallory.json<{ orgs: { id: string }[] }>("/v1/orgs")).orgs[0]!.id;
		expect((await mallory.request(`/v1/orgs/${theirOrg}/workspaces`, { json: { name: "Steal", runnerId: runner.runnerId } })).status).toBe(404);
		for (const path of [`/v1/workspaces/${wsId}`, `/v1/workspaces/${wsId}/history`, `/v1/workspaces/${wsId}/share`, `/v1/workspaces/${wsId}/file?path=canvas/x.md`, `/v1/workspaces/${wsId}/snapshot`]) {
			expect((await mallory.request(path)).status).toBe(404);
		}
		expect((await mallory.request(`/v1/workspaces/${wsId}/archive`, { method: "POST", json: {} })).status).toBe(404);
	});
});

describe("live collaboration", () => {
	test("a document that takes a while to open still syncs: the client's first request is held, not dropped", async () => {
		const second = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Slow to open", runnerId: runner.runnerId } })).id;
		await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${second}`)).status === "ready", 10_000, "workspace");
		// Make the runner slow to hand the document over, as it is after an idle period.
		const links = stack.api.deps.links;
		const call = links.call.bind(links);
		links.call = (async (runnerId: string, method: string, params: unknown, options?: unknown) => {
			if (method === "doc.load") await Bun.sleep(400);
			return (call as (...args: unknown[]) => Promise<unknown>)(runnerId, method, params, options);
		}) as typeof links.call;
		try {
			const socket = hub(alex);
			const provider = new DocProvider(socket, docIds.workspace(second), new Y.Doc());
			const startedAt = Date.now();
			await provider.whenSynced(4000);
			expect(Date.now() - startedAt).toBeLessThan(2500);
			provider.destroy();
		} finally {
			links.call = call;
			await alex.json(`/v1/workspaces/${second}/archive`, { method: "POST" });
			await alex.json(`/v1/workspaces/${second}`, { method: "DELETE" });
		}
	});

	test("two people edit the same canvas; the runner writes the files", async () => {
		const a = await openDoc(alex, docIds.workspace(wsId));
		const b = await openDoc(hannah, docIds.workspace(wsId));

		const note = addBlock(a.doc, { type: "note", x: 40, y: 60, by: "Alex" });
		applyMarkdownToFragment(a.doc.getXmlFragment(noteFragmentName(note.id)), "# Bulk select\n\nSelect many assets.\n", "user");
		await until(() => readBlocks(b.doc).length === 1 && fragmentToMarkdown(b.doc.getXmlFragment(noteFragmentName(note.id))).includes("Select many"), 12_000, "b sees a's note");

		// Hannah edits the same note; Alex sees it.
		applyMarkdownToFragment(b.doc.getXmlFragment(noteFragmentName(note.id)), "# Bulk select\n\nSelect many assets.\n\n- [ ] Shift-click range\n", "user");
		moveBlocks(b.doc, [{ id: note.id, x: 100, y: 120 }]);
		await until(() => getBlock(a.doc, note.id)?.x === 100 && fragmentToMarkdown(a.doc.getXmlFragment(noteFragmentName(note.id))).includes("Shift-click"), 12_000, "a sees b's edit");
		// The move was not undone by anything the runner did in the meantime (it derives the title but keeps it to itself).
		await Bun.sleep(200);
		expect(getBlock(b.doc, note.id)).toMatchObject({ x: 100, y: 120 });

		await until(() => existsSync(join(home, "canvas", `${note.id}.md`)) && readFileSync(join(home, "canvas", `${note.id}.md`), "utf8").includes("Shift-click"), 12_000, "file written");
		await until(() => JSON.parse(readFileSync(join(home, ".yard", "canvas", `${note.id}.json`), "utf8")).x === 100, 12_000, "meta written");
		expect(JSON.parse(readFileSync(join(home, ".yard", "canvas", `${note.id}.json`), "utf8"))).toMatchObject({ x: 100, y: 120 });
		await until(async () => (await workspace()).blockCount === 1, 12_000, "block count");

		// An edit on disk (as an agent would make) reaches both browsers.
		writeFileSync(join(home, "canvas", `${note.id}.md`), "# Bulk select\n\nSelect many assets.\n\n- [x] Shift-click range\n");
		await until(() => [a, b].every((c) => fragmentToMarkdown(c.doc.getXmlFragment(noteFragmentName(note.id))).includes("[x] Shift-click")), 12_000, "disk edit");
	});

	test("events reach subscribers of the workspace channel; presence lists who is here", async () => {
		const socketA = hub(alex);
		const socketB = hub(hannah);
		const seenByA: HubEvent[] = [];
		const seenByB: HubEvent[] = [];
		let readyA = false;
		let readyB = false;
		socketA.subscribe(`ws:${wsId}`, (e) => seenByA.push(e), { onReady: () => (readyA = true) });
		socketB.subscribe(`ws:${wsId}`, (e) => seenByB.push(e), { onReady: () => (readyB = true) });
		await until(() => readyA && readyB, 12_000, "subscribed");

		const present = (seen: HubEvent[]) => ((seen.filter((e) => e.name === "presence").at(-1)?.payload as { people: { name: string }[] } | undefined)?.people ?? []).map((p) => p.name);
		// Arriving, each is told who is already here: nobody yet.
		await until(() => seenByB.some((e) => e.name === "presence"), 12_000, "the list on arrival");
		expect(present(seenByB)).toEqual([]);

		socketA.sendPresence({ workspaceId: wsId, view: "canvas", cursor: { x: 10, y: 20 } });
		await until(() => present(seenByB).length === 1, 12_000, "presence");
		expect(present(seenByB)).toEqual(["Alex Kim"]);
		// The announcer gets the list too, so a tab knows it is counted.
		await until(() => present(seenByA).length === 1, 12_000, "own presence");

		const saved = await alex.json<{ sha: string | null }>(`/v1/workspaces/${wsId}/history/save`, { json: { message: "First note" } });
		expect(saved.sha).toMatch(/^[0-9a-f]{40}$/);
		await until(() => seenByB.some((e) => e.name === "history.changed"), 12_000, "history event");

		socketA.stop();
		await until(() => (seenByB.filter((e) => e.name === "presence").at(-1)!.payload as { people: unknown[] }).people.length === 0, 12_000, "presence cleared");
	});

	test("subscriptions are authorised one by one; a foreign origin cannot connect", async () => {
		const socket = hub(mallory);
		const errors: string[] = [];
		for (const channel of [`ws:${wsId}`, `org:${orgId}`, `user:${alex.id}`, `doc:${docIds.workspace(wsId)}`, `doc:ctr:${wsId}:../..`]) {
			socket.subscribe(channel, () => {}, { onError: (code) => errors.push(`${channel}:${code}`) });
		}
		await until(() => errors.length === 5, 12_000, "all refused");
		expect(errors.every((e) => e.endsWith(":forbidden"))).toBe(true);

		const foreign = hub(alex, "http://evil.example");
		await Bun.sleep(300);
		expect(foreign.status).not.toBe("open");
		const anonymous = new HubSocket({ url: `${stack.url.replace("http", "ws")}/ws`, headers: { origin: ORIGIN }, backoffMinMs: 50 });
		anonymous.start();
		sockets.push(anonymous);
		await Bun.sleep(300);
		expect(anonymous.status).not.toBe("open");
	});

	test("a runner cannot speak for a workspace it does not host", async () => {
		const before = (await workspace()).blockCount;
		const theirOrg = (await mallory.json<{ orgs: { id: string }[] }>("/v1/orgs")).orgs[0]!.id;
		const rogue = await stack.startRunner(mallory, theirOrg, "rogue");
		rogue.test.runner.api.emit("canvas.dirty", { workspaceId: wsId, container: null, changes: ["Hacked"], blocks: 999 });
		rogue.test.runner.api.emit("history.changed", { workspaceId: wsId, container: null, head: "f".repeat(40) });
		expect(rogue.test.runner.api.call("storage.sign", { workspaceId: wsId, items: [{ op: "get", path: "manifest.json" }] })).rejects.toMatchObject({ code: "forbidden" });
		await Bun.sleep(200);
		const after = await workspace();
		expect(after.blockCount).toBe(before);
		expect(after.head).not.toBe("f".repeat(40));
	});
});

describe("resources and connection health", () => {
	test("limits are an owner's setting, reach the runner, and shape the workspace's boxes", async () => {
		expect((await workspace() as unknown as { limits: unknown }).limits).toEqual({ cpus: null, memoryMb: null, shmMb: null, checkMemoryMb: null });
		expect((await hannah.request(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { limits: { cpus: 1, memoryMb: 512 } } })).status).toBe(403);
		expect((await alex.request(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { limits: { cpus: 0, memoryMb: 16 } } })).status).toBe(400);
		const limited = await alex.json<{ limits: { cpus: number | null; memoryMb: number | null; shmMb?: number | null; checkMemoryMb?: number | null } }>(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { limits: { cpus: 1.5, memoryMb: 2048 } } });
		expect(limited.limits).toEqual({ cpus: 1.5, memoryMb: 2048, shmMb: null, checkMemoryMb: null });
		const r = runner.test.runner;
		expect(r.boxes.spec(r.account(wsId), null)).toMatchObject({ limits: { cpus: "1.5", memory: "2048m", shm: "1024m" }, hostname: "asset-library" });
		expect(r.boxes.spec(r.account(wsId), "some-project").limits).toEqual({ cpus: "1.5", memory: "2048m", shm: "1024m" });
		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { limits: { cpus: null, memoryMb: null } } });
		expect(r.boxes.spec(r.account(wsId), null).limits).toEqual({ shm: "1024m" });
	});

	test("usage reports the disk of each part of the workspace; without containers the rest says it is not measured", async () => {
		const usage = await hannah.json<{ supported: boolean; boxes: { container: string | null; running: boolean; cpuPercent: number | null }[]; disk: { totalBytes: number; workspaceBytes: number; reposBytes: number; archivedBytes: number; projects: unknown[] }; limits: unknown; measuredAt: string }>(`/v1/workspaces/${wsId}/usage`);
		expect(usage.supported).toBe(false);
		expect(usage.boxes).toEqual([{ container: null, running: true, cpuPercent: null, memBytes: null, memLimitBytes: null, netRxBytes: null, netTxBytes: null, pids: null, memPeakBytes: null, oomKills24h: 0, lastOomKill: null }] as never);
		expect(usage.disk.totalBytes).toBeGreaterThan(0);
		expect(usage.disk.workspaceBytes).toBeGreaterThan(0);
		expect(usage.disk.workspaceBytes).toBeLessThanOrEqual(usage.disk.totalBytes);
		expect(usage.limits).toEqual({ cpus: null, memoryMb: null, shmMb: null, checkMemoryMb: null });
		expect((await mallory.request(`/v1/workspaces/${wsId}/usage`)).status).toBe(404);
		// No container, so there is no "inside" to list or to kill in.
		expect(await alex.json<unknown>(`/v1/workspaces/${wsId}/processes`)).toEqual({ supported: false, processes: [] });
		expect((await alex.request(`/v1/workspaces/${wsId}/processes/kill`, { json: { pid: 4242 } })).status).toBeGreaterThanOrEqual(400);
		expect((await alex.request(`/v1/workspaces/${wsId}/processes/kill`, { json: { pid: 1 } })).status).toBe(400);
	});

	test("a pong tells the page how the workspace's runner is doing", async () => {
		const ws = new WebSocket(`${stack.url.replace("http", "ws")}/ws`, { headers: { cookie: alex.cookie, origin: ORIGIN } } as never);
		const pong = await new Promise<{ t: number; runners: Record<string, { rttMs: number | null; quietMs: number } | null> }>((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error("no pong")), 8000);
			ws.addEventListener("message", (event) => {
				const message = JSON.parse(String(event.data)) as { type: string; channel?: string };
				if (message.type === "sub.ok") ws.send(JSON.stringify({ type: "ping", t: 1234 }));
				if (message.type === "pong") {
					clearTimeout(timer);
					resolve(message as never);
				}
			});
			ws.addEventListener("open", () => ws.send(JSON.stringify({ type: "sub", channel: `ws:${wsId}` })));
		});
		ws.close();
		expect(pong.t).toBe(1234);
		const health = pong.runners[wsId]!;
		expect(typeof health.quietMs).toBe("number");
		expect(health.quietMs < 30_000).toBe(true);
	});
});

describe("sharing", () => {
	test("org-wide view access makes members read-only until they are granted edit", async () => {
		expect((await workspace(hannah)).role).toBe("editor");
		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { orgAccess: "view" } });
		expect((await workspace(hannah)).role).toBe("viewer");
		expect((await hannah.request(`/v1/workspaces/${wsId}/history/save`, { json: {} })).status).toBe(403);
		expect((await hannah.request(`/v1/workspaces/${wsId}/terminals`, { json: {} })).status).toBe(403);
		expect((await hannah.request(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { name: "Mine" } })).status).toBe(403);

		// A viewer's document edits are dropped by the API and never reach the runner.
		const viewer = await openDoc(hannah, docIds.workspace(wsId));
		const editor = await openDoc(alex, docIds.workspace(wsId));
		addBlock(viewer.doc, { type: "link", x: 0, y: 0, title: "Sneaky", url: "https://example.com" });
		await Bun.sleep(400);
		expect(readBlocks(editor.doc).some((b) => b.type === "link")).toBe(false);
		expect(readdirSync(join(home, ".yard", "canvas")).length).toBe(1);

		const share = await alex.json<{ members: { userId: string; role: string; explicit: boolean }[] }>(`/v1/workspaces/${wsId}/share/members/${hannah.id}`, { method: "PUT", json: { role: "editor" } });
		expect(share.members.find((m) => m.userId === hannah.id)).toMatchObject({ role: "editor", explicit: true });
		expect((await workspace(hannah)).role).toBe("editor");

		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { orgAccess: "none" } });
		await alex.json(`/v1/workspaces/${wsId}/share/members/${hannah.id}`, { method: "PUT", json: { role: null } });
		expect((await hannah.request(`/v1/workspaces/${wsId}`)).status).toBe(404);
		expect((await hannah.json<{ workspaces: unknown[] }>(`/v1/orgs/${orgId}/workspaces`)).workspaces).toEqual([]);
		// Members cannot grant themselves access; another org's user id is not accepted.
		expect((await hannah.request(`/v1/workspaces/${wsId}/share/members/${hannah.id}`, { method: "PUT", json: { role: "editor" } })).status).toBe(404);
		expect((await alex.request(`/v1/workspaces/${wsId}/share/members/${mallory.id}`, { method: "PUT", json: { role: "editor" } })).status).toBe(404);
		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { orgAccess: "edit" } });
	});

	test("sharing by email grants an existing member, and invites someone new with the role attached", async () => {
		expect(await alex.json(`/v1/workspaces/${wsId}/share/invite`, { json: { email: "hannah@northport.dev", role: "viewer" } })).toMatchObject({ outcome: "granted" });
		expect((await workspace(hannah)).role).toBe("viewer");
		const invited = await alex.json<{ outcome: string; url: string }>(`/v1/workspaces/${wsId}/share/invite`, { json: { email: "sam@northport.dev", role: "viewer" } });
		expect(invited.outcome).toBe("invited");
		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { orgAccess: "none" } });
		const sam = await stack.signUp("sam@northport.dev", "Sam Ortiz");
		await sam.json(`/v1/invites/${invited.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
		expect((await workspace(sam)).role).toBe("viewer");
		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { orgAccess: "edit" } });
		await alex.json(`/v1/workspaces/${wsId}/share/members/${hannah.id}`, { method: "PUT", json: { role: null } });
	});
});

describe("history, files and terminals over HTTP", () => {
	test("history lists commits and unsaved changes; revert restores the canvas", async () => {
		const editor = await openDoc(alex, docIds.workspace(wsId));
		const before = await alex.json<{ head: string; commits: { sha: string; message: string; isHead: boolean }[] }>(`/v1/workspaces/${wsId}/history`);
		expect(before.commits[0]).toMatchObject({ message: "First note", isHead: true });

		addBlock(editor.doc, { type: "link", x: 300, y: 300, title: "Temporary", url: "https://example.com" });
		await until(async () => (await alex.json<{ dirty: string[] }>(`/v1/workspaces/${wsId}/history`)).dirty.includes("Added Temporary"), 12_000, "dirty");
		await alex.json(`/v1/workspaces/${wsId}/history/save`, { json: {} });
		const reverted = await alex.json<{ sha: string }>(`/v1/workspaces/${wsId}/history/${before.head}/revert`, { json: {} });
		expect(reverted.sha).toMatch(/^[0-9a-f]{40}$/);
		await until(() => !readBlocks(editor.doc).some((b) => b.type === "link"), 12_000, "revert reaches the browser");
		expect((await alex.request(`/v1/workspaces/${wsId}/history/--help/revert`, { json: {} })).status).toBe(400);
	});

	test("without a bucket, uploads are relayed to the runner; files are served as inert downloads unless they are images", async () => {
		const ticket = await alex.json<{ id: string; mode: string; url: string; path: string }>(`/v1/workspaces/${wsId}/uploads`, { json: { name: "../../Hannah's sketch (1).png", size: 4, contentType: "image/png" } });
		expect(ticket.mode).toBe("relay");
		expect(ticket.path).toMatch(/^uploads\/[a-z0-9]{8}-Hannah-s-sketch-1\.png$/);
		const put = await fetch(ticket.url, { method: "PUT", headers: { origin: ORIGIN, cookie: alex.cookie }, body: new Uint8Array([137, 80, 78, 71]) });
		expect(put.status).toBe(200);
		expect([...readFileSync(join(home, ticket.path))]).toEqual([137, 80, 78, 71]);
		// Someone else cannot finish or reuse the ticket.
		expect((await fetch(ticket.url, { method: "PUT", headers: { origin: ORIGIN, cookie: hannah.cookie }, body: "x" })).status).toBe(404);

		const image = await alex.request(`/v1/workspaces/${wsId}/file?path=${encodeURIComponent(ticket.path)}`);
		expect(image.headers.get("content-type")).toBe("image/png");
		expect(image.headers.get("x-content-type-options")).toBe("nosniff");
		expect(image.headers.get("content-disposition")).toBe("inline");
		// Asked as a download, a picture is saved under its own name instead of shown: without the upload's id.
		const saved = await alex.request(`/v1/workspaces/${wsId}/file?path=${encodeURIComponent(ticket.path)}&download=1`);
		expect(saved.headers.get("content-disposition")).toStartWith(`attachment; filename="Hannah-s-sketch-1.png"`);
		writeFileSync(join(home, "uploads", "page.html"), "<script>alert(1)</script>");
		const html = await alex.request(`/v1/workspaces/${wsId}/file?path=uploads/page.html`);
		expect(html.headers.get("content-disposition")).toStartWith("attachment");
		expect(html.headers.get("content-security-policy")).toContain("sandbox");
		expect((await alex.request(`/v1/workspaces/${wsId}/file?path=../../../etc/passwd`)).status).toBe(400);
	});

	test("with a bucket, the browser uploads straight to it and the runner pulls the file in", async () => {
		await alex.json(`/v1/orgs/${orgId}/storage`, { method: "PUT", json: { kind: "r2", endpoint: s3.url, bucket: s3.bucket, accessKeyId: "key", secretAccessKey: "secret" } });
		const ticket = await alex.json<{ id: string; mode: string; url: string; path: string }>(`/v1/workspaces/${wsId}/uploads`, { json: { name: "notes.pdf", size: 5, contentType: "application/pdf" } });
		expect(ticket.mode).toBe("bucket");
		expect(new URL(ticket.url).origin).toBe(s3.url);
		expect((await fetch(ticket.url, { method: "PUT", body: "hello" })).status).toBe(200);
		const done = await alex.json<{ path: string; size: number }>(`/v1/workspaces/${wsId}/uploads/${ticket.id}/complete`, { method: "POST", json: {} });
		expect(done).toEqual({ path: ticket.path, size: 5 });
		expect(readFileSync(join(home, ticket.path), "utf8")).toBe("hello");

		// The runner's own sync now reaches the bucket through URLs the API signs, and a read-only snapshot is available.
		await stack.api.deps.links.call(runner.runnerId, "sync.now", { workspaceId: wsId });
		const prefix = `orgs/${orgId}/workspaces/${wsId}/`;
		expect(s3.objects.has(`${prefix}manifest.json`)).toBe(true);
		expect(s3.objects.has(`${prefix}files/.yard/snapshot.json`)).toBe(true);
		const snapshot = await alex.json<{ url: string }>(`/v1/workspaces/${wsId}/snapshot`);
		const body = (await (await fetch(snapshot.url)).json()) as { blocks: unknown[]; notes: Record<string, string> };
		expect(body.blocks.length).toBe(1);
		expect(Object.values(body.notes)[0]).toContain("Bulk select");
		await until(async () => (await alex.json<{ lastSyncedAt: string | null }>(`/v1/workspaces/${wsId}`)).lastSyncedAt !== null, 12_000, "lastSyncedAt");
	});

	test("a terminal runs in the workspace home and is shared by its editors", async () => {
		const term = await alex.json<{ id: string; title: string }>(`/v1/workspaces/${wsId}/terminals`, { json: {} });
		expect(term.title).toBe("workspace");
		expect((await alex.json<{ id: string }>(`/v1/workspaces/${wsId}/terminals`, { json: {} })).id).toBe(term.id);

		const url = `${stack.url.replace("http", "ws")}/ws/terminals/${term.id}?cols=100&rows=30`;
		const denied = new WebSocket(url, { headers: { cookie: mallory.cookie, origin: ORIGIN } } as never);
		let deniedOpen = false;
		denied.addEventListener("open", () => (deniedOpen = true));

		const ws = new WebSocket(url, { headers: { cookie: alex.cookie, origin: ORIGIN } } as never);
		let output = "";
		ws.addEventListener("message", (e) => {
			const chunk = JSON.parse(String(e.data)) as { type: string; data?: string };
			if (chunk.type === "output" && chunk.data) output += Buffer.from(chunk.data, "base64").toString("utf8");
		});
		await until(() => ws.readyState === WebSocket.OPEN, 12_000, "terminal socket");
		ws.send(JSON.stringify({ type: "input", data: "pwd; ls; stty size; echo OK-$((1+1))\n" }));
		await until(() => output.includes("OK-2"), 8000, "terminal output");
		expect(output).toContain(home);
		expect(output).toContain("canvas");
		expect(output).toContain("30 100");
		expect(deniedOpen).toBe(false);
		ws.close();

		expect((await alex.request(`/v1/workspaces/${wsId}/terminals/${term.id}`, { method: "DELETE" })).status).toBe(200);
		expect((await alex.json<{ terminals: unknown[] }>(`/v1/workspaces/${wsId}/terminals`)).terminals).toEqual([]);
	});

	test("another editor only watches a terminal: nothing they type reaches it, and no token is minted for them", async () => {
		await alex.json(`/v1/workspaces/${wsId}/share/members/${hannah.id}`, { method: "PUT", json: { role: "editor" } });
		const term = await alex.json<{ id: string }>(`/v1/workspaces/${wsId}/terminals`, { json: {} });
		// Asking for a terminal gives Hannah one of her own, not Alex's.
		const hers = await hannah.json<{ id: string }>(`/v1/workspaces/${wsId}/terminals`, { json: {} });
		expect(hers.id).not.toBe(term.id);

		const url = `${stack.url.replace("http", "ws")}/ws/terminals/${term.id}?cols=100&rows=30`;
		const attach = (who: Person) => {
			const ws = new WebSocket(url, { headers: { cookie: who.cookie, origin: ORIGIN } } as never);
			const seen = { output: "", system: "" };
			ws.addEventListener("message", (e) => {
				const chunk = JSON.parse(String(e.data)) as { type: string; data?: string; message?: string };
				if (chunk.type === "output" && chunk.data) seen.output += Buffer.from(chunk.data, "base64").toString("utf8");
				if (chunk.type === "system" && chunk.message) seen.system += chunk.message;
			});
			return { ws, seen };
		};
		// Alex has connected GitHub: the shell still gets none of it, only what a turn gets (here: no installation, so nothing).
		const ownToken = stack.api.deps.githubUsers.token;
		stack.api.deps.githubUsers.token = (async () => "ghp_alex_personal_token_0123456789") as never;
		const owner = attach(alex);
		try {
			await until(() => owner.ws.readyState === WebSocket.OPEN, 12_000, "the opener's socket");
			owner.ws.send(JSON.stringify({ type: "input", data: 'echo "READY-$((1+1)) GH-${#GH_TOKEN}-${#GITHUB_TOKEN}-${#YARD_GIT_TOKEN} $(env | grep -c ghp_alex)"\n' }));
			await until(() => owner.seen.output.includes("READY-2"), 8000, "the shell");
			expect(owner.seen.output).toContain("READY-2 GH-0-0-0 0");
			expect(owner.seen.system).toContain("GitHub in this shell can only read");
		} finally {
			stack.api.deps.githubUsers.token = ownToken;
		}

		const minted = stack.api.deps.repos.terminalGithub;
		let mintedFor = 0;
		stack.api.deps.repos.terminalGithub = async (orgId, workspaceId) => (mintedFor++, minted.call(stack.api.deps.repos, orgId, workspaceId));
		try {
			const watcher = attach(hannah);
			await until(() => watcher.ws.readyState === WebSocket.OPEN && watcher.seen.system.includes("watching"), 12_000, "the watcher's socket");
			watcher.ws.send(JSON.stringify({ type: "input", data: "echo TYPED-BY-HANNAH-$((2+3))\n" }));
			owner.ws.send(JSON.stringify({ type: "input", data: "echo FROM-ALEX-$((3+4))\n" }));
			// The watcher sees the opener's shell; what they typed never ran.
			await until(() => watcher.seen.output.includes("FROM-ALEX-7"), 8000, "the watcher's output");
			expect(owner.seen.output).not.toContain("TYPED-BY-HANNAH-5");
			expect(watcher.seen.output).not.toContain("TYPED-BY-HANNAH-5");
			expect(mintedFor).toBe(0);
			watcher.ws.close();
		} finally {
			stack.api.deps.repos.terminalGithub = minted;
		}
		owner.ws.close();
		await alex.request(`/v1/workspaces/${wsId}/terminals/${term.id}`, { method: "DELETE" });
		await hannah.request(`/v1/workspaces/${wsId}/terminals/${hers.id}`, { method: "DELETE" });
	});
});

describe("history remote", () => {
	test("with a remote set on the workspace, each canvas commit is pushed to the workspace's branch there", async () => {
		const remote = join(mkdtempSync(join(tmpdir(), "yard-history-")), "history.git");
		mkdirSync(remote);
		await git(remote, "init", "--bare", "-q");
		expect((await alex.request(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { historyRemote: "https://token:secret@example.com/x.git" } })).status).toBe(400);
		expect((await alex.request(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { historyRemote: "ssh://git@example.com/x.git" } })).status).toBe(400);
		// People paste a bare host and path; that means https.
		expect((await alex.json<{ historyRemote: string }>(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { historyRemote: "github.com/acme/history" } })).historyRemote).toBe("https://github.com/acme/history");
		expect((await hannah.request(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { historyRemote: null } })).status).toBe(403);
		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { historyRemote: `file://${remote}` } });

		const { doc, provider } = await openDoc(alex, docIds.workspace(wsId));
		const added = addBlock(doc, { type: "link", x: 600, y: 400, title: "Mirrored", url: "https://example.com/mirrored" });
		await until(async () => ((await alex.json<{ dirty: string[] }>(`/v1/workspaces/${wsId}/history`)).dirty.length > 0), 12_000, "the change to reach the runner");
		const saved = await alex.json<{ sha: string }>(`/v1/workspaces/${wsId}/history/save`, { json: { message: "Add mirrored link" } });
		await until(async () => (await git(remote, "branch", "--list", "yard/asset-library")).includes("yard/asset-library"), 12_000, "the push");
		expect(await git(remote, "rev-parse", "yard/asset-library")).toBe(saved.sha);
		expect(await git(remote, "log", "-1", "--format=%s", "yard/asset-library")).toBe("Add mirrored link");

		// Leave the canvas as it was found.
		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { historyRemote: null } });
		deleteBlocks(doc, [added.id]);
		await until(async () => ((await alex.json<{ dirty: string[] }>(`/v1/workspaces/${wsId}/history`)).dirty.length > 0), 12_000, "the removal to reach the runner");
		await alex.json(`/v1/workspaces/${wsId}/history/save`, { json: { message: "Remove mirrored link" } });
		provider.destroy();
	});
});

describe("edits made while the runner is away", () => {
	test("are kept, reach the runner when it is back, and can be undone in one step", async () => {
		const { doc } = await openDoc(alex, docIds.workspace(wsId));
		const events: { name: string; payload: unknown }[] = [];
		const watcher = hub(alex);
		let ready = false;
		watcher.subscribe(`ws:${wsId}`, (e) => events.push(e), { onReady: () => (ready = true) });
		await until(() => ready, 5000, "the subscription");

		// The link drops the way a sleeping laptop drops it; the page has not been told yet when the edit is made.
		const link = runner.test.runner.link!;
		link.stop();
		const away = addBlock(doc, { type: "link", x: 1400, y: 1400, title: "Typed while away", url: "https://example.com/away" });
		await until(async () => (await stack.api.deps.db.query.docPending.findMany()).length > 0, 10_000, "the edit to be held");
		expect(existsSync(join(home, ".yard", "canvas", `${away.id}.json`))).toBe(false);

		link.start();
		await until(async () => (await stack.api.deps.db.query.docPending.findMany()).length === 0, 20_000, "the held edit to be delivered");
		await until(() => existsSync(join(home, ".yard", "canvas", `${away.id}.json`)), 10_000, "the runner to write it");
		await until(() => events.some((e) => e.name === "doc.offline"), 10_000, "the page to be told");
		const payload = events.find((e) => e.name === "doc.offline")!.payload as { docId: string; applied: number; restoreSha: string };
		expect(payload).toMatchObject({ docId: docIds.workspace(wsId) });
		expect(payload.applied).toBeGreaterThan(0);
		expect(payload.restoreSha).toMatch(/^[0-9a-f]{40}$/);

		// Undo: back to how the runner had it before.
		await alex.json(`/v1/workspaces/${wsId}/history/${payload.restoreSha}/revert`, { json: {} });
		await until(() => !existsSync(join(home, ".yard", "canvas", `${away.id}.json`)), 10_000, "the undo");
		watcher.stop();
	}, 90_000);
});

describe("recovering an archived workspace", () => {
	test("puts it back on its runner with its files, from the runner's own archived copy", async () => {
		const made = await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Come back", runnerId: runner.runnerId } });
		await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${made.id}`)).status === "ready", 10_000, "provisioning");
		const before = runner.test.runner.account(made.id).home;
		writeFileSync(join(before, "uploads", "keep.txt"), "still here");
		expect((await alex.json<{ status: string }>(`/v1/workspaces/${made.id}/archive`, { method: "POST", json: {} })).status).toBe("archived");
		expect(runner.test.runner.accounts.lookup(made.id)).toBeNull();

		expect((await hannah.request(`/v1/workspaces/${made.id}/unarchive`, { json: {} })).status).toBe(403);
		expect((await alex.json<{ status: string }>(`/v1/workspaces/${made.id}/unarchive`, { json: {} })).status).toBe("provisioning");
		await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${made.id}`)).status === "ready", 20_000, "the recovery");
		const after = runner.test.runner.account(made.id).home;
		expect(readFileSync(join(after, "uploads", "keep.txt"), "utf8")).toBe("still here");
		expect((await alex.json<{ archivedAt: string | null; error: string | null }>(`/v1/workspaces/${made.id}`))).toMatchObject({ archivedAt: null, error: null });
		await alex.json(`/v1/workspaces/${made.id}/archive`, { method: "POST", json: {} });
		await alex.request(`/v1/workspaces/${made.id}`, { method: "DELETE" });
	}, 60_000);
});

describe("moving to another runner", () => {
	test("the home is copied straight from one runner to the other, and the workspace only switches once it is all there", async () => {
		const second = await stack.startRunner(alex, orgId, "northport-mac-02");
		writeFileSync(join(home, "uploads", "moved.txt"), "travels with the workspace");
		mkdirSync(join(home, "repos", "app", "node_modules", "left"), { recursive: true });
		writeFileSync(join(home, "repos", "app", "main.ts"), "export {};\n");
		writeFileSync(join(home, "repos", "app", "node_modules", "left", "index.js"), "// rebuilt by installing\n");
		const before = await workspace();

		const moving = await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { runnerId: second.runnerId } });
		expect(moving.status).toBe("provisioning");
		await until(async () => (await workspace()).status === "ready", 30_000, "the move");
		const moved = await alex.json<{ runner: { id: string } | null; error: string | null; blockCount: number; head: string | null }>(`/v1/workspaces/${wsId}`);
		expect(moved.error).toBeNull();
		expect(moved.runner?.id).toBe(second.runnerId);

		const there = second.test.runner.account(wsId).home;
		expect(there).not.toBe(home);
		expect(readFileSync(join(there, "uploads", "moved.txt"), "utf8")).toBe("travels with the workspace");
		expect(existsSync(join(there, "repos", "app", "main.ts"))).toBe(true);
		expect(existsSync(join(there, "repos", "app", "node_modules"))).toBe(false);
		// The canvas and its history came along.
		expect(moved.blockCount).toBe(before.blockCount);
		expect(moved.head).toBe(before.head);
		// The old machine let go: no account, and the home is out of the way (kept in its archive for a while).
		await until(() => !existsSync(home), 10_000, "the old home to be archived");
		expect(runner.test.runner.accounts.lookup(wsId)).toBeNull();

		// And back again, so the rest of this file finds it where it was.
		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { runnerId: runner.runnerId } });
		await until(async () => (await alex.json<{ status: string; runner: { id: string } | null }>(`/v1/workspaces/${wsId}`)).runner?.id === runner.runnerId && (await workspace()).status === "ready", 30_000, "the move back");
		expect(readFileSync(join(home, "uploads", "moved.txt"), "utf8")).toBe("travels with the workspace");
		await until(() => second.test.runner.accounts.lookup(wsId) === null, 10_000, "the second runner to let go");
	}, 120_000);

	test("a copy cut short by a link drop starts again once the runner is back", async () => {
		const blip = await stack.startRunner(alex, orgId, "northport-blip-04");
		const registry = blip.test.runner.registry as unknown as { streams: Map<string, (p: unknown, stream: unknown) => unknown> };
		const unpack = registry.streams.get("workspace.import")!;
		let tries = 0;
		// The first time it is asked to unpack, its link drops (it reconnects by itself); after that it unpacks as usual.
		registry.streams.set("workspace.import", async (p, stream) => {
			if (++tries === 1) return stack.api.deps.links.drop(blip.runnerId, "test: link blip mid-copy");
			return unpack(p, stream);
		});
		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { runnerId: blip.runnerId } });
		await until(async () => (await workspace()).status === "ready", 60_000, "the move");
		const moved = await alex.json<{ runner: { id: string } | null; error: string | null }>(`/v1/workspaces/${wsId}`);
		expect(moved).toMatchObject({ runner: { id: blip.runnerId }, error: null });
		expect(tries).toBe(2);
		expect(readFileSync(join(blip.test.runner.account(wsId).home, "uploads", "moved.txt"), "utf8")).toBe("travels with the workspace");

		// Back again, so the rest of this file finds it where it was.
		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { runnerId: runner.runnerId } });
		await until(async () => (await alex.json<{ status: string; runner: { id: string } | null }>(`/v1/workspaces/${wsId}`)).runner?.id === runner.runnerId && (await workspace()).status === "ready", 30_000, "the move back");
		expect(readFileSync(join(home, "uploads", "moved.txt"), "utf8")).toBe("travels with the workspace");
	}, 120_000);

	test("a move that cannot finish leaves the workspace where it was", async () => {
		const third = await stack.startRunner(alex, orgId, "northport-flaky-03");
		// The target dies as soon as it is asked to unpack.
		third.test.runner.registry.stream("workspace.import", async () => {
			await third.test.runner.stop();
		});
		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { runnerId: third.runnerId } });
		await until(async () => (await workspace()).status === "ready", 30_000, "the failed move to settle");
		const after = await alex.json<{ runner: { id: string } | null; error: string | null }>(`/v1/workspaces/${wsId}`);
		expect(after.runner?.id).toBe(runner.runnerId);
		expect(after.error).toContain("northport-flaky-03");
		expect(readFileSync(join(home, "uploads", "moved.txt"), "utf8")).toBe("travels with the workspace");
	}, 120_000);
});

describe("runner offline and archive", () => {
	test("without a bucket, a workspace cannot leave a runner that is down, and its files wait for the runner", async () => {
		const elsewhere = (await mallory.json<{ orgs: { id: string }[] }>("/v1/orgs")).orgs[0]!.id;
		const first = await stack.startRunner(mallory, elsewhere, "elsewhere-01");
		const spare = await stack.startRunner(mallory, elsewhere, "elsewhere-02");
		const created = await mallory.json<{ id: string }>(`/v1/orgs/${elsewhere}/workspaces`, { json: { name: "No bucket", runnerId: first.runnerId } });
		await until(async () => (await mallory.json<{ status: string }>(`/v1/workspaces/${created.id}`)).status === "ready", 10_000, "provisioning");
		await first.test.runner.stop();
		await until(async () => (await mallory.json<{ runner: { online: boolean } | null }>(`/v1/workspaces/${created.id}`)).runner?.online === false, 12_000, "offline");

		const refused = await mallory.request(`/v1/workspaces/${created.id}`, { method: "PATCH", json: { runnerId: spare.runnerId } });
		expect(refused.status).toBe(409);
		expect((await refused.json()) as { code: string; error: string }).toMatchObject({ code: "runner_offline", error: expect.stringContaining("no storage bucket") });
		const file = await mallory.request(`/v1/workspaces/${created.id}/file?path=uploads/a.png`);
		expect(file.status).toBe(409);
		expect(((await file.json()) as { error: string }).error).toContain("no storage bucket");
		expect((await mallory.json<{ runner: { id: string } | null }>(`/v1/workspaces/${created.id}`)).runner?.id).toBe(first.runnerId);
	}, 60_000);

	test("while the runner is away the workspace refuses edits but stays readable from storage", async () => {
		await runner.test.runner.stop();
		await until(async () => (await workspace()).runner?.online === false, 12_000, "offline");
		for (const [path, init] of [
			[`/v1/workspaces/${wsId}/history`, undefined],
			[`/v1/workspaces/${wsId}/history/save`, { json: {} }],
			[`/v1/workspaces/${wsId}/uploads`, { json: { name: "a.txt", size: 1 } }],
			[`/v1/workspaces/${wsId}/terminals`, { json: {} }],
		] as const) {
			const res = await alex.request(path, init);
			expect(res.status).toBe(409);
			expect(((await res.json()) as { code: string }).code).toBe("runner_offline");
		}
		expect((await alex.json<{ url: string | null }>(`/v1/workspaces/${wsId}/snapshot`)).url).toContain(s3.url);

		// Images and files: from the last copy in the bucket while the runner is away, with the same inert headers.
		const prefix = `orgs/${orgId}/workspaces/${wsId}/files/`;
		const stored = [...s3.objects.keys()].find((key) => key.startsWith(`${prefix}uploads/`) && key.endsWith("notes.pdf"))!;
		const offlineFile = await alex.request(`/v1/workspaces/${wsId}/file?path=${encodeURIComponent(stored.slice(prefix.length))}`);
		expect(offlineFile.status).toBe(200);
		expect(await offlineFile.text()).toBe("hello");
		// A PDF is shown in the page (the API sends it with a sandbox policy, so it cannot run anything).
		expect(offlineFile.headers.get("content-disposition")).toBe("inline");
		expect(offlineFile.headers.get("content-security-policy")).toContain("sandbox");
		expect((await alex.request(`/v1/workspaces/${wsId}/file?path=uploads/never-synced.png`)).status).toBe(404);
		expect((await alex.request(`/v1/workspaces/${wsId}/file?path=../../../etc/passwd`)).status).toBe(400);
		expect((await mallory.request(`/v1/workspaces/${wsId}/file?path=${encodeURIComponent(stored.slice(prefix.length))}`)).status).toBe(404);

		// With a synced copy in the bucket the workspace can leave a runner that is down: it is restored elsewhere.
		const rescue = await stack.startRunner(alex, orgId, "northport-rescue-04");
		await alex.json(`/v1/workspaces/${wsId}`, { method: "PATCH", json: { runnerId: rescue.runnerId } });
		await until(async () => (await workspace()).status === "ready", 30_000, "the restore from storage");
		const restored = await alex.json<{ runner: { id: string; online: boolean } | null; error: string | null }>(`/v1/workspaces/${wsId}`);
		expect(restored).toMatchObject({ error: null, runner: { id: rescue.runnerId, online: true } });
		expect(readFileSync(join(rescue.test.runner.account(wsId).home, stored.slice(prefix.length)), "utf8")).toBe("hello");
		const archived = await alex.json<{ status: string }>(`/v1/workspaces/${wsId}/archive`, { method: "POST", json: {} });
		expect(archived.status).toBe("archived");
		expect((await alex.json<{ workspaces: unknown[] }>(`/v1/orgs/${orgId}/workspaces`)).workspaces).toEqual([]);
		expect((await alex.json<{ workspaces: unknown[] }>(`/v1/orgs/${orgId}/workspaces?archived=true`)).workspaces.length).toBe(1);
		expect((await hannah.request(`/v1/workspaces/${wsId}`, { method: "DELETE" })).status).toBe(403);
		expect((await alex.request(`/v1/workspaces/${wsId}`, { method: "DELETE" })).status).toBe(200);
	});
});
