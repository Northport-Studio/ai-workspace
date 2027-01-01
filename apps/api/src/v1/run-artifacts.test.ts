/**
 * The Download of a run's artifact (W43): only a path the run lists is read, from where its source wrote it (a
 * remote run's files under `.yard/remote/<remote run>/` of its project, its screenshots as listed); a picture is shown
 * in the page unless `download=1` asks to save it; someone who cannot open the project is not told it exists.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { container, remoteRun, run } from "../db/schema/index.ts";
import { fakeRunner } from "../testing/fake-runner.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let sam: TestUser;
let runId: string;
let remoteId: string;
const reads: { root: unknown; path: string }[] = [];

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	sam = await t.signUp("sam@elsewhere.dev", "Sam Lee");
	const orgId = await t.createOrg(alex, "Northport");
	const runnerId = await t.addRunner(orgId, { name: "northport-01" });
	const wsId = await t.addWorkspace(orgId, alex, { runnerId });
	fakeRunner(t, runnerId, (method, params: { root: unknown; path: string }) => {
		if (method !== "fs.read") return { ok: true };
		reads.push({ root: params.root, path: params.path });
		return { content: Buffer.from("hello").toString("base64"), truncated: false, size: 5 };
	});
	t.deps.links.isLocal = () => false;
	const [ctr] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "shed", title: "Shed", instructions: "x" }).returning();
	const [rr] = await t.deps.db
		.insert(remoteRun)
		.values({ workspaceId: wsId, containerId: ctr!.id, runnerName: "gpu-box", needKey: "gpu", command: "bun test", state: "passed", artifacts: [{ path: "report/out.txt", size: 5 }], screenshots: [".yard/screenshots/remote-x-home.png"] })
		.returning();
	remoteId = rr!.id;
	const [row] = await t.deps.db.insert(run).values({ orgId, projectId: wsId, number: 7, kind: "remote", sourceTable: "remote_run", sourceId: rr!.id, title: "bun test", status: "succeeded" }).returning();
	runId = row!.id;
}, 60_000);
afterAll(() => t.close());

const get = (who: TestUser, query: string) => who.get(`/v1/runs/${runId}/artifact?${query}`);

describe("Run artifact download", () => {
	test("a file the run lists is read from its project's remote folder and saved as an attachment", async () => {
		const res = await get(alex, "path=report/out.txt");
		expect(res.status).toBe(200);
		expect(await res.text()).toBe("hello");
		expect(res.headers.get("content-disposition")).toContain('filename="out.txt"');
		expect(res.headers.get("content-security-policy")).toContain("sandbox");
		expect(reads.at(-1)).toEqual({ root: { workspaceId: expect.any(String), scope: "container", container: "shed" }, path: `.yard/remote/${remoteId}/report/out.txt` });
	});

	test("a screenshot is shown in the page, and saved with download=1", async () => {
		const shown = await get(alex, `path=${encodeURIComponent(".yard/screenshots/remote-x-home.png")}`);
		expect(shown.status).toBe(200);
		expect(shown.headers.get("content-disposition")).toBe("inline");
		const saved = await get(alex, `path=${encodeURIComponent(".yard/screenshots/remote-x-home.png")}&download=1`);
		expect(saved.headers.get("content-disposition")).toContain("attachment");
	});

	test("a path the run does not list, or one that climbs out, is not found", async () => {
		expect((await get(alex, "path=secrets.env")).status).toBe(404);
		expect((await get(alex, `path=${encodeURIComponent("report/../../x")}`)).status).toBe(404);
	});

	test("someone outside the project is not told the run exists", async () => {
		expect((await get(sam, "path=report/out.txt")).status).toBe(404);
	});
});
