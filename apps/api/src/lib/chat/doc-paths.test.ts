/** Where a chat's agent is told a doc is: the file the project's layout keeps it in, in the docs list and as context. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { addDoc, docFilePrefix, docIds, renameDoc } from "@yard/shared/canvas";
import { entityOfPath, pathOfEntity } from "@yard/shared/entity";
import { eq } from "drizzle-orm";
import { workspace } from "../../db/schema/index.ts";
import { type FakeRunner, fakeRunner } from "../../testing/fake-runner.ts";
import { createTestApp, type TestApp, type TestUser } from "../../testing/harness.ts";
import { docLayoutOf } from "../make-doc.ts";
import { workspaceHost } from "./context-host.ts";
import { docsLibrary } from "./engine/helpers.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;
let runnerId: string;
let docId: string;
let docOf: FakeRunner["docOf"];
/** The file `.yard/docs.json` lists the doc at; null: there is no index. */
let listed: string | null = null;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = await t.createOrg(alex, "Northport");
	runnerId = await t.addRunner(orgId);
	wsId = await t.addWorkspace(orgId, alex, { runnerId });
	({ docOf } = fakeRunner(t, runnerId));
	const doc = docOf(docIds.workspace(wsId));
	docId = addDoc(doc, { title: "Untitled" }).id;
	renameDoc(doc, docId, "Undo versus confirm");
	const call = t.deps.links.call.bind(t.deps.links) as (...args: unknown[]) => Promise<unknown>;
	t.deps.links.call = (async (id: string, method: string, params: { path?: string }, ...rest: unknown[]) => {
		if (method !== "fs.read" || params.path !== ".yard/docs.json") return call(id, method, params, ...rest);
		if (!listed) throw new Error("not found");
		const content = JSON.stringify([{ id: docId, title: "Undo versus confirm", file: listed }]);
		return { content, encoding: "utf8", size: content.length, truncated: false };
	}) as typeof t.deps.links.call;
}, 60_000);
afterAll(() => t.close());

/** The doc's file as the list, as context, and read back from its path. */
async function told() {
	const library = docsLibrary(docOf(docIds.workspace(wsId)), "", undefined, await docLayoutOf(t.deps, { workspaceId: wsId, runnerId }));
	const host = workspaceHost(t.deps, { runnerId, userId: alex.id, workspaceId: wsId }, { home: null, docSheets: [null] });
	const ref = { kind: "doc" as const, id: docId, scope: { sheetId: null } };
	const path = (await host.doc(ref))!.path;
	const lookup = await host.lookup();
	expect(pathOfEntity(ref, lookup)).toBe(path);
	expect(entityOfPath(path, lookup)).toEqual(ref);
	return [library?.docs[0]?.file, path];
}

test("layout v1: docs/<prefix>-<slug>.md", async () => {
	const file = `docs/${docFilePrefix(docId)}-undo-versus-confirm.md`;
	listed = file;
	expect(await told()).toEqual([file, file]);
});

test("layout v2: its bundle's page, in the folder it was made with", async () => {
	// A project made on v2: its row still says 1.
	listed = ".yard/docs/untitled.ydoc/index.md";
	expect(await told()).toEqual([listed, listed]);
});

test("no index to read: the row's layout, and the folder its title gives", async () => {
	listed = null;
	await t.deps.db.update(workspace).set({ layoutVersion: 2 }).where(eq(workspace.id, wsId));
	const file = ".yard/docs/undo-versus-confirm.ydoc/index.md";
	expect(await told()).toEqual([file, file]);
});
