/** `yard doc create` (`box.call` op `docs.create`): a doc from any chat's turn or a terminal, by someone who may edit. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { docIds, pageFragment, readDocs } from "@yard/shared/canvas";
import { fragmentToMarkdown } from "@yard/shared/doc";
import { BoxCliOp } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import { object } from "../db/schema/index.ts";
import { type FakeRunner, fakeRunner } from "../testing/fake-runner.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { BoxCli } from "./box-cli.ts";
import { pageOf } from "./make-doc.ts";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let wsId: string;
let runnerId: string;
let docOf: FakeRunner["docOf"];

const create = (who: TestUser, request: Record<string, unknown>): Promise<{ id: string; title: string; file: string | null; link: string }> => {
	const session = t.deps.boxSessions.issue({ userId: who.id, workspaceId: wsId, container: null, kind: "turn", ref: "turn-docs", ttlMs: 60_000 });
	// biome-ignore lint/suspicious/noExplicitAny: the private dispatcher, as `box.call` runs it
	return (new BoxCli(t.deps) as any).run(runnerId, { workspaceId: wsId, container: null, session, request: BoxCliOp.parse({ op: "docs.create", ...request }) });
};

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = await t.createOrg(alex, "Northport");
	hannah = await t.addMember(alex, orgId, "hannah@northport.dev", "Hannah Lee");
	runnerId = await t.addRunner(orgId);
	wsId = await t.addWorkspace(orgId, alex, { runnerId });
	expect((await alex.put(`/v1/workspaces/${wsId}/share/members/${hannah.id}`, { role: "viewer" })).status).toBe(200);
	({ docOf } = fakeRunner(t, runnerId));
	// The computer writes each doc's file and lists it.
	const call = t.deps.links.call.bind(t.deps.links) as (...args: unknown[]) => Promise<unknown>;
	t.deps.links.call = (async (id: string, method: string, params: { path?: string }, ...rest: unknown[]) => {
		if (method !== "fs.read" || params.path !== ".yard/docs.json") return call(id, method, params, ...rest);
		const content = JSON.stringify(readDocs(docOf(docIds.workspace(wsId))).map((d) => ({ id: d.id, file: `.yard/docs/${d.title.toLowerCase().replaceAll(" ", "-")}.ydoc/index.md` })));
		return { content, encoding: "utf8", size: content.length, truncated: false };
	}) as typeof t.deps.links.call;
}, 60_000);
afterAll(() => t.close());

test("makes the doc with its page and answers with its id, file and link", async () => {
	const made = await create(alex, { title: "Release notes draft", markdown: "# Release notes draft\n\nWhat changed.\n" });
	expect(made).toEqual({ id: made.id, title: "Release notes draft", file: ".yard/docs/release-notes-draft.ydoc/index.md", link: `[[doc:${made.id}]](Release notes draft)` });
	const doc = docOf(docIds.workspace(wsId));
	// An agent's turn made it, not the person whose turn it was.
	expect(readDocs(doc).find((d) => d.id === made.id)).toMatchObject({ title: "Release notes draft", by: "Agent", byId: "agent:" });
	expect(fragmentToMarkdown(pageFragment(doc, made.id)).trim()).toBe("What changed.");
	expect((await t.deps.db.select().from(object).where(eq(object.refId, made.id)))[0]).toMatchObject({ kind: "doc", projectId: wsId, title: "Release notes draft" });
});

test("a viewer cannot make one", async () => {
	expect(await create(hannah, { title: "Mine" }).catch((err) => err.code)).toBe("forbidden");
});

test("the title as the page's first heading is not said twice; another heading stays", () => {
	expect(pageOf("Plan", "# plan\r\n\r\nText")).toBe("Text");
	expect(pageOf("Plan", "# Goals\n\nText")).toBe("# Goals\n\nText");
	expect(pageOf("Plan", "## Plan\n")).toBe("## Plan\n");
});
