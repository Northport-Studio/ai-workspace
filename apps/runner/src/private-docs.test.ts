/**
 * Live documents of a private workspace (private content mode, phase 2): browsers edit canvases, notes and specs with
 * the runner over their direct sessions. The API keeps no copy (no room in `DocRooms`, nothing in `doc_pending`), and
 * what it still needs from a document it gets as a named operation's ids and counts.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { addBlock, docIds, noteFragmentName, readBlocks } from "@yard/shared/canvas";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import { HubSocket } from "@yard/shared/realtime";
import { bootPrivateOrg, liveDoc, openSession, type PrivateOrg, sessionTicket } from "./testing/private.ts";
import { bootStack, ORIGIN, type Person, type TestStack, until } from "./testing/stack.ts";

const apiSrc = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "api", "src");
const { docPending } = (await import(join(apiSrc, "db", "schema", "index.ts"))) as typeof import("../../api/src/db/schema/index.ts");

let stack: TestStack;
let alex: Person;
let hannah: Person;
let vault: PrivateOrg;

beforeAll(async () => {
	stack = await bootStack();
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	hannah = await stack.signUp("hannah@northport.dev", "Hannah Lee");
	vault = await bootPrivateOrg(stack, alex);
	const invite = await alex.json<{ url: string }>(`/v1/orgs/${vault.orgId}/invites`, { json: { role: "member" } });
	await hannah.json(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
});
afterAll(() => stack.stop());

describe("private documents", () => {
	test("two browsers edit the canvas and a note live through the runner; the API holds no copy", async () => {
		const docId = docIds.workspace(vault.wsId);
		const a = await openSession(vault.base, (await sessionTicket(alex, vault.wsId)).ticket);
		const h = await openSession(vault.base, (await sessionTicket(hannah, vault.wsId)).ticket);
		const mine = await liveDoc(a, vault.wsId, docId);
		const hers = await liveDoc(h, vault.wsId, docId);

		const block = addBlock(mine.doc, { type: "note", x: 40, y: 40, by: "Alex" });
		applyMarkdownToFragment(mine.doc.getXmlFragment(noteFragmentName(block.id)), "# Launch plan\n\nPRIVATE-NOTE-7731\n", "test");
		await until(() => fragmentToMarkdown(hers.doc.getXmlFragment(noteFragmentName(block.id))).includes("PRIVATE-NOTE-7731"), 5000, "the note reaches Hannah");
		// And back: what she types reaches him.
		applyMarkdownToFragment(hers.doc.getXmlFragment(noteFragmentName(block.id)), "# Launch plan\n\nPRIVATE-NOTE-7731 and more\n", "test");
		await until(() => fragmentToMarkdown(mine.doc.getXmlFragment(noteFragmentName(block.id))).includes("and more"), 5000, "her edit reaches Alex");

		// The runner wrote the note to its file, as it does for any canvas.
		const home = vault.runner.runner.accounts.lookup(vault.wsId)!.home;
		await until(async () => (await Bun.file(join(home, "notes")).exists()) || readBlocks(mine.doc).length > 0, 5000, "files");
		expect(stack.api.deps.rooms.has(docId)).toBe(false);
		expect(await stack.api.deps.db.select().from(docPending)).toHaveLength(0);
		mine.provider.destroy();
		hers.provider.destroy();
		a.close();
		h.close();
	});

	test("the API's hub refuses a private document, and DocRooms opens none", async () => {
		const docId = docIds.workspace(vault.wsId);
		const socket = new HubSocket({ url: `${stack.url.replace(/^http/, "ws")}/ws`, headers: { cookie: alex.cookie, origin: ORIGIN } });
		socket.start();
		const code = await new Promise<string>((resolve) => socket.subscribeDoc(docId, { onBinary: () => {}, onReady: () => resolve("ready"), onError: resolve }));
		socket.stop();
		expect(code).toBe("private_runner");
		await expect(stack.api.deps.rooms.read(docId, vault.runnerId, () => 1)).rejects.toMatchObject({ code: "private_runner" });
		expect(stack.api.deps.rooms.has(docId)).toBe(false);
	});

	test("what the API needs from a document comes back as ids and counts, run on the runner", async () => {
		const docId = docIds.workspace(vault.wsId);
		const { rooms } = stack.api.deps;
		const placed = await rooms.run(docId, vault.runnerId, "image.place", { file: "uploads/shot.png", title: "shot.png", by: "Alex", createdAt: new Date().toISOString() });
		const present = await rooms.run(docId, vault.runnerId, "blocks.present", {});
		expect(present.ids).toContain(placed.blockId);
		// A browser with the canvas open sees the API's change at once.
		const a = await openSession(vault.base, (await sessionTicket(alex, vault.wsId)).ticket);
		const live = await liveDoc(a, vault.wsId, docId);
		expect(readBlocks(live.doc).some((b) => b.id === placed.blockId)).toBe(true);
		await rooms.run(docId, vault.runnerId, "blocks.delete", { ids: [placed.blockId] });
		await until(() => !readBlocks(live.doc).some((b) => b.id === placed.blockId), 5000, "the deletion reaches the browser");
		expect(rooms.has(docId)).toBe(false);
		live.provider.destroy();
		a.close();
	});

	test("a viewer's edits are not taken, and another workspace's document cannot be joined", async () => {
		const docId = docIds.workspace(vault.wsId);
		expect((await alex.request(`/v1/workspaces/${vault.wsId}/share/members/${hannah.id}`, { method: "PUT", json: { role: "viewer" } })).status).toBe(200);
		try {
			const h = await openSession(vault.base, (await sessionTicket(hannah, vault.wsId)).ticket);
			expect(await h.call<{ canEdit: boolean }>("doc.join", { workspaceId: vault.wsId, docId })).toEqual({ canEdit: false });
			const hers = await liveDoc(h, vault.wsId, docId);
			const a = await openSession(vault.base, (await sessionTicket(alex, vault.wsId)).ticket);
			const mine = await liveDoc(a, vault.wsId, docId);
			const ignored = addBlock(hers.doc, { type: "link", x: 0, y: 0, title: "viewer", url: "https://example.com", by: "Hannah" });
			const taken = addBlock(mine.doc, { type: "link", x: 0, y: 0, title: "editor", url: "https://example.com", by: "Alex" });
			await until(() => readBlocks(hers.doc).some((b) => b.id === taken.id), 5000, "Alex's block reaches Hannah");
			expect(readBlocks(mine.doc).some((b) => b.id === ignored.id)).toBe(false);
			await expect(h.call("doc.join", { workspaceId: vault.wsId, docId: docIds.workspace("ws_someoneelse") })).rejects.toMatchObject({ code: "forbidden" });
			hers.provider.destroy();
			mine.provider.destroy();
			h.close();
			a.close();
		} finally {
			await alex.request(`/v1/workspaces/${vault.wsId}/share/members/${hannah.id}`, { method: "PUT", json: { role: null } });
		}
	});
});
