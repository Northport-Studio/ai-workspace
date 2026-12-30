import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { AgentItemResult } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { item } from "../db/schema/index.ts";
import { titleOf } from "../lib/agent-items.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { lineCounts, parseFlowYaml } from "./automation-drafts.ts";
import { exifFor } from "./photos.ts";

let t: TestApp;
let owner: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let project: string;

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@docwork.dev", "Owner");
	const orgId = await t.createOrg(owner, "Docwork");
	viewer = await t.addMember(owner, orgId, "viewer@docwork.dev", "Viewer", "viewer");
	outsider = await t.signUp("out@elsewhere.dev");
	await t.createOrg(outsider, "Elsewhere");
	project = await t.addWorkspace(orgId, owner, { slug: "shed", name: "Shed", key: "SHED" });
});
afterAll(() => t.close());

const row = async (id: string) => (await t.deps.db.select().from(item).where(eq(item.id, id)))[0]!;

describe("doc start work (A32)", () => {
	test("start work makes an item linked to the doc that plans first", async () => {
		const res = await owner.post(`/v1/projects/${project}/docs/doc_recorder/start-work`, { kind: "plan", title: "Recorder spec" });
		expect(res.status).toBe(200);
		const out = (await res.json()) as AgentItemResult;
		expect(out.key).toMatch(/^SHED-\d+$/);
		// No computer in the test app: the item is kept and says why the work did not start.
		expect(out.notStarted?.code).toBe("runner_offline");
		const r = await row(out.itemId);
		expect(r.title).toBe("Plan from Recorder spec");
		expect(r.docId).toBe("doc_recorder");
		expect(r.instructions).toContain("plan");
	});

	test("make a prototype asks for a .yproto and skips the plan", async () => {
		const out = (await (await owner.post(`/v1/projects/${project}/docs/doc_recorder/start-work`, { kind: "prototype", title: "Recorder spec" })).json()) as AgentItemResult;
		expect((await row(out.itemId)).instructions).toContain(".yproto");
	});

	test("an issue from a selection quotes it and starts nothing", async () => {
		const res = await owner.post(`/v1/projects/${project}/docs/doc_recorder/issue-from-selection`, { quote: "Record in stereo at 48 kHz.\nSecond line" });
		expect(res.status).toBe(200);
		const out = (await res.json()) as AgentItemResult;
		expect(out.work).toBeNull();
		expect(out.title).toBe("Record in stereo at 48 kHz.");
		expect((await row(out.itemId)).body).toContain("> Record in stereo");
	});

	test("viewers cannot, other orgs get 404", async () => {
		expect((await viewer.post(`/v1/projects/${project}/docs/doc_recorder/start-work`, {})).status).toBe(403);
		expect((await outsider.post(`/v1/projects/${project}/docs/doc_recorder/start-work`, {})).status).toBe(404);
	});
});

describe("helpers", () => {
	test("titleOf takes the first line, trimmed and capped", () => {
		expect(titleOf("  Hello world \nmore")).toBe("Hello world");
		expect(titleOf("   ", "Untitled")).toBe("Untitled");
		expect(titleOf("x".repeat(300)).length).toBe(200);
	});

	test("lineCounts counts added and removed lines", () => {
		expect(lineCounts("a\nb\nc\n", "a\nB\nc\nd\n")).toEqual({ added: 2, removed: 1 });
		expect(lineCounts("same\n", "same\n")).toEqual({ added: 0, removed: 0 });
	});

	test("parseFlowYaml validates a written flow", () => {
		const ok = parseFlowYaml("# yard/flow@1\nschema: yard/flow@1\nname: nightly\ntitle: Nightly\nsteps:\n  - id: a\n    name: A\n    type: script\n    run: \"true\"\n", "nightly");
		expect(ok.flow?.name).toBe("nightly");
		expect(ok.problems).toEqual([]);
		const bad = parseFlowYaml("steps: 3\n", "nightly");
		expect(bad.flow).toBeNull();
		expect(bad.problems.length).toBeGreaterThan(0);
	});

	test("guests never see where a photo was taken", () => {
		const exif = { make: "Pixel", gps: { lat: 1, lon: 2 } };
		expect(exifFor(exif, false)).toEqual(exif);
		expect(exifFor(exif, true)).toEqual({ make: "Pixel" });
	});
});
