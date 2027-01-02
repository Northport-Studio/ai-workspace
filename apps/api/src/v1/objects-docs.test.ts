/** The docs of a project as a list shows them: how each opens, who made it and when it changed, and nothing of a doc kept to some people. */
import { expect, test } from "bun:test";
import { addDoc } from "@yard/shared/canvas";
import type { ObjectSummary } from "@yard/shared/contract";
import { OBJECTS_FEATURE } from "@yard/shared/protocol";
import * as Y from "yjs";
import { docMeta, searchDocument } from "../db/schema/index.ts";
import { createTestApp } from "../testing/harness.ts";

test("a list of docs says how each opens, who made it and when it changed", async () => {
	const t = await createTestApp();
	try {
		const owner = await t.signUp("docs@example.com", "Ada");
		const org = await t.createOrg(owner, "Docs");
		const project = await t.addWorkspace(org, owner, { runnerId: await t.addRunner(org) });
		const me = ((await (await owner.get("/v1/auth/me")).json()) as { user: { id: string } }).user.id;
		const list = new Y.Doc();
		addDoc(list, { id: "doc_plan0001", title: "Plan", by: "Ada", byId: me });
		addDoc(list, { id: "doc_kept0001", title: "Kept" });
		const { links, rooms, db } = t.deps;
		const bundle = (stem: string, id: string) => ({ kind: "doc", path: `.yard/docs/${stem}.ydoc`, name: `${stem}.ydoc`, stem, title: stem, madeBy: null, id, mtimeMs: Date.UTC(2026, 0, 2), broken: false });
		links.isOnline = () => true;
		links.capabilities = () => ({ features: [OBJECTS_FEATURE] }) as never;
		links.call = (async () => ({ bundles: [bundle("plan", "doc_plan0001"), bundle("kept", "doc_kept0001")], truncated: false })) as never;
		rooms.read = (async (_doc: string, _runner: string, read: (doc: Y.Doc) => unknown) => read(list)) as never;
		const changed = new Date(Date.UTC(2026, 5, 1));
		await db.insert(docMeta).values({ workspaceId: project, docId: "doc_plan0001", title: "Plan", updatedAt: changed });
		await db.insert(searchDocument).values([
			{ workspaceId: project, entityKey: "doc:doc_plan0001", kind: "doc", title: "Plan", body: "# Goal\n\nShip it." },
			{ workspaceId: project, entityKey: "doc:doc_kept0001", kind: "doc", title: "Kept", body: "Secret", visibleTo: ["usr_someoneelse"] },
		]);
		const read = async () => {
			const answer = await owner.get(`/v1/projects/${project}/objects?kind=doc`);
			const body = (await answer.json()) as { objects: ObjectSummary[] };
			expect(body).toHaveProperty("objects");
			return body.objects;
		};
		const first = await read();
		expect(first[0]).toMatchObject({ excerpt: "# Goal\n\nShip it.", author: { kind: "person", id: me }, research: false, updatedAt: changed.toISOString() });
		expect(first[1]).toMatchObject({ excerpt: null, author: null, updatedAt: new Date(Date.UTC(2026, 0, 2)).toISOString() });
		// Listing it is not changing it.
		expect((await read()).map((o) => o.updatedAt)).toEqual(first.map((o) => o.updatedAt));
	} finally {
		await t.close();
	}
}, 60_000);
