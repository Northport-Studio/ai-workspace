/**
 * A project started from a selection in a doc: it links to the doc (`started_from`) with the selected passage, and the
 * doc lists it among what links to it.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addDoc } from "@yard/shared/canvas";
import type { LinksDto } from "@yard/shared/contract";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import * as Y from "yjs";
import { runner, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };
let t: TestApp;
let alex: TestUser;
let wsId: string;
let docId: string;
const home = new Y.Doc();
const json = async <T>(res: Response) => (await res.json()) as T;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = (await json<{ id: string }>(await alex.post("/v1/orgs", { name: "Northport" }))).id;
	const [r] = await t.deps.db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.66.0", capabilities: caps }).returning();
	const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", runnerId: r!.id, createdBy: alex.id }).returning();
	wsId = ws!.id;
	const { links } = t.deps;
	links.isOnline = () => true;
	links.capabilities = () => caps;
	links.call = (async () => ({ ok: true })) as typeof links.call;
	docId = addDoc(home, { title: "Pricing" }).id;
	const rooms = t.deps.rooms as unknown as { read: unknown; edit: unknown };
	rooms.read = async (_id: string, _runner: string, fn: (doc: Y.Doc) => unknown) => fn(home);
	rooms.edit = async (_id: string, _runner: string, fn: (doc: Y.Doc) => unknown) => fn(home);
}, 60_000);
afterAll(() => t.close());

describe("start a project from a selection", () => {
	test("the project links to the doc with the passage, both ways", async () => {
		const quote = "Annual plans get two months free.";
		const res = await alex.post(`/v1/workspaces/${wsId}/containers`, { title: "Annual plans", instructions: quote, start: false, docId, fromQuote: quote });
		expect(res.status).toBe(200);
		const made = await json<{ id: string }>(res);
		const out = await json<LinksDto>(await alex.get(`/v1/workspaces/${wsId}/links?ref=project:${made.id}`));
		const link = out.outgoing.find((l) => l.relation === "started_from");
		expect(link).toMatchObject({ to: { key: `doc:${docId}` }, quote });
		const back = await json<LinksDto>(await alex.get(`/v1/workspaces/${wsId}/links?ref=doc:${docId}`));
		expect(back.incoming.map((l) => [l.from.key, l.relation])).toContainEqual([`project:${made.id}`, "started_from"]);
	});

	test("a doc that is not in the workspace is refused", async () => {
		const res = await alex.post(`/v1/workspaces/${wsId}/containers`, { title: "Nope", instructions: "x", start: false, docId: "doc_missing", fromQuote: "x" });
		expect(res.status).toBe(404);
	});
});
