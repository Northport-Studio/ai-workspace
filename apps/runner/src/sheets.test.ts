/**
 * Sheets of a workspace (its canvases, and documents of docs kept apart from its own), end to end: the API's rules about who sees which sheet, its realtime rooms, and the
 * runner keeping each sheet's files apart.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addBlock, docIds, readBlocks } from "@yard/shared/canvas";
import type { Sheet } from "@yard/shared/contract";
import { DocProvider, HubSocket, type HubEvent } from "@yard/shared/realtime";
import * as Y from "yjs";
import type { TestRunner } from "./testing/harness.ts";
import { bootStack, ORIGIN, type Person, type TestStack, until } from "./testing/stack.ts";

const apiSrc = join(import.meta.dir, "..", "..", "api", "src");

let stack: TestStack;
let alex: Person;
let hannah: Person;
let orgId: string;
let wsId: string;
let home: string;
let runner: { runnerId: string; test: TestRunner };
const sockets: HubSocket[] = [];

const hub = (who: Person) => {
	const socket = new HubSocket({ url: `${stack.url.replace("http", "ws")}/ws`, headers: { cookie: who.cookie, origin: ORIGIN }, backoffMinMs: 50, pingEveryMs: 60_000 });
	socket.start();
	sockets.push(socket);
	return socket;
};
const open = (who: Person, docId: string) => {
	const doc = new Y.Doc();
	const provider = new DocProvider(hub(who), docId, doc);
	return { doc, provider };
};
const sheets = (who: Person) => who.json<{ sheets: Sheet[] }>(`/v1/workspaces/${wsId}/sheets`).then((r) => r.sheets);

beforeAll(async () => {
	stack = await bootStack();
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const invite = await alex.json<{ url: string }>(`/v1/orgs/${orgId}/invites`, { json: { role: "member" } });
	hannah = await stack.signUp("hannah@northport.dev", "Hannah Lee");
	await hannah.json(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
	runner = await stack.startRunner(alex, orgId, "northport-01");
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
	home = runner.test.runner.account(wsId).home;
});
afterAll(async () => {
	for (const s of sockets) s.stop();
	await stack.stop();
});

describe("sheets", () => {
	let dev: Sheet;

	test("the workspace canvas is the first sheet; a new one appears for everyone at once and keeps its own blocks", async () => {
		expect(await sheets(hannah)).toMatchObject([{ id: null, name: "Canvas", docId: docIds.workspace(wsId), role: "editor" }]);
		const seen: HubEvent[] = [];
		let ready = false;
		hub(hannah).subscribe(`ws:${wsId}`, (e) => seen.push(e), { onReady: () => (ready = true) });
		await until(() => ready, 5000, "subscribed");

		dev = await alex.json<Sheet>(`/v1/workspaces/${wsId}/sheets`, { json: { name: "Dev" } });
		expect(dev).toMatchObject({ name: "Dev", docId: `sheet:${wsId}:${dev.id}`, role: "owner", canManage: true });
		await until(() => seen.some((e) => e.name === "sheets.changed"), 5000, "the event");
		expect((await sheets(hannah)).map((s) => s.name)).toEqual(["Canvas", "Dev"]);

		// Hannah draws on Dev; Alex sees it there, and the workspace canvas has nothing of it.
		const theirs = open(hannah, dev.docId);
		const mine = open(alex, dev.docId);
		await Promise.all([theirs.provider.whenSynced(8000), mine.provider.whenSynced(8000)]);
		const note = addBlock(theirs.doc, { type: "note", x: 10, y: 10, title: "Dev only" });
		await until(() => readBlocks(mine.doc).some((b) => b.id === note.id), 8000, "alex sees it");
		const first = await stack.api.deps.rooms.read(docIds.workspace(wsId), runner.runnerId, (doc) => readBlocks(doc).map((b) => b.id));
		expect(first).not.toContain(note.id);
		await until(() => existsSync(join(home, "sheets", dev.id!, ".yard", "canvas", `${note.id}.json`)), 8000, "the sheet's files");
		expect(existsSync(join(home, ".yard", "canvas", `${note.id}.json`))).toBe(false);
	});

	test("rename and reorder last; workspace editors may, viewers may not", async () => {
		const second = await alex.json<Sheet>(`/v1/workspaces/${wsId}/sheets`, { json: { name: "Creative" } });
		await hannah.json(`/v1/sheets/${dev.id}`, { method: "PATCH", json: { name: "Engineering", position: 1 } });
		expect((await sheets(alex)).map((s) => s.name)).toEqual(["Canvas", "Creative", "Engineering"]);
		// Deleting is for owners and whoever made the sheet.
		expect((await hannah.request(`/v1/sheets/${second.id}`, { method: "DELETE" })).status).toBe(403);
		await alex.json(`/v1/workspaces/${wsId}/share/members/${hannah.id}`, { method: "PUT", json: { role: "viewer" } });
		expect((await hannah.request(`/v1/sheets/${dev.id}`, { method: "PATCH", json: { name: "Nope" } })).status).toBe(403);
		expect((await hannah.request(`/v1/workspaces/${wsId}/sheets`, { json: { name: "Nope" } })).status).toBe(403);
		await alex.json(`/v1/workspaces/${wsId}/share/members/${hannah.id}`, { method: "PUT", json: { role: "editor" } });
		const creative = open(alex, second.docId);
		await creative.provider.whenSynced(8000);
		const kept = addBlock(creative.doc, { type: "note", x: 0, y: 0, title: "Moodboard" });
		await until(() => existsSync(join(home, "sheets", second.id!, ".yard", "canvas", `${kept.id}.json`)), 8000, "its files");
		await alex.json(`/v1/sheets/${second.id}`, { method: "DELETE" });
		// Whoever had it open is off it, and its files are kept in the history, out of the way.
		await until(() => creative.provider.state === "unavailable", 8000, "closed for everyone");
		expect((await sheets(alex)).map((s) => s.name)).toEqual(["Canvas", "Engineering"]);
		expect(existsSync(join(home, ".yard", "archive", "sheets", second.id!, ".yard", "canvas", `${kept.id}.json`))).toBe(true);
		expect(existsSync(join(home, "sheets", second.id!))).toBe(false);
	});

	test("a restricted canvas: hidden from people not on its list, its document refused to them, open to owners", async () => {
		const leadership = await alex.json<Sheet>(`/v1/workspaces/${wsId}/sheets`, { json: { name: "Leadership" } });
		// Hannah has it open when it is restricted: she is dropped from it.
		const before = open(hannah, leadership.docId);
		await before.provider.whenSynced(8000);
		await alex.json(`/v1/sheets/${leadership.id}/access`, { method: "PUT", json: { access: "restricted" } });
		await until(() => before.provider.state === "unavailable", 8000, "dropped from the sheet");
		expect(before.provider.errorCode).toBe("forbidden");

		expect((await sheets(hannah)).map((s) => s.name)).not.toContain("Leadership");
		expect((await hannah.request(`/v1/sheets/${leadership.id}/members`)).status).toBe(404);
		expect((await hannah.request(`/v1/sheets/${leadership.id}`, { method: "PATCH", json: { name: "Mine now" } })).status).toBe(404);
		// Subscribing to its channel directly gets what an unknown channel gets.
		const direct = open(hannah, leadership.docId);
		await until(() => direct.provider.state === "unavailable", 8000, "refused");
		expect(direct.provider.errorCode).toBe("forbidden");
		// The owner always has it.
		const owner = open(alex, leadership.docId);
		await owner.provider.whenSynced(8000);
		expect((await sheets(alex)).find((s) => s.id === leadership.id)).toMatchObject({ access: "restricted", role: "owner", canManage: true });

		// On the list as a viewer: she sees it, and what she types there is dropped even though she edits the workspace.
		await alex.json(`/v1/sheets/${leadership.id}/members/${hannah.id}`, { method: "PUT", json: { role: "viewer" } });
		expect((await sheets(hannah)).find((s) => s.id === leadership.id)).toMatchObject({ role: "viewer", canManage: false });
		const viewer = open(hannah, leadership.docId);
		await viewer.provider.whenSynced(8000);
		const ignored = addBlock(viewer.doc, { type: "note", x: 0, y: 0, title: "Viewer edit" });
		const allowed = addBlock(owner.doc, { type: "note", x: 0, y: 0, title: "Owner edit" });
		await until(() => readBlocks(viewer.doc).some((b) => b.id === allowed.id), 8000, "the owner's edit reaches her");
		await Bun.sleep(300);
		expect(readBlocks(owner.doc).some((b) => b.id === ignored.id)).toBe(false);
		expect(await stack.api.deps.rooms.read(leadership.docId, runner.runnerId, (doc) => readBlocks(doc).some((b) => b.id === ignored.id))).toBe(false);

		// Taken off the list again while it is open: dropped.
		await alex.json(`/v1/sheets/${leadership.id}/members/${hannah.id}`, { method: "DELETE" });
		await until(() => viewer.provider.state === "unavailable", 8000, "dropped again");
	});
});
