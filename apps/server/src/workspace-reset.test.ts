/** `workspace.resetFiles`: a workspace's files start again, the old home kept in the runner's trash, never deleted. */
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { paths } from "./config.ts";
import { createTestRunner, type TestRunner } from "./testing/harness.ts";

const WS = "ws_resetresetresetresetreset";
const ORG = "org_bbbbbbbbbbbbbbbbbbbbbbbbbb";

let t: TestRunner;
let home: string;

beforeAll(async () => {
	t = createTestRunner();
	home = (await t.call("workspace.provision", { workspaceId: WS, orgId: ORG })).home;
});
afterAll(() => t.stop());

describe("workspace.resetFiles", () => {
	test("moves the old home to the trash and provisions an empty one for the same account", async () => {
		writeFileSync(join(home, "canvas", "broken.md"), "half-written");
		const { trashed } = await t.call("workspace.resetFiles", { workspaceId: WS, orgId: ORG });
		expect(trashed).not.toBeNull();
		expect(trashed!.startsWith(paths(t.config).trash)).toBe(true);
		expect(readFileSync(join(trashed!, "canvas", "broken.md"), "utf8")).toBe("half-written");
		// The same home, provisioned again and empty of what was there.
		expect(existsSync(join(home, "canvas"))).toBe(true);
		expect(existsSync(join(home, "canvas", "broken.md"))).toBe(false);
		expect((await t.call("workspace.status", { workspaceId: WS })).homeMissing).toBe(false);
	});

	test("a home that is already gone: nothing to trash, an empty one is made", async () => {
		const before = readdirSync(paths(t.config).trash).length;
		rmSync(home, { recursive: true, force: true });
		expect((await t.call("workspace.status", { workspaceId: WS })).homeMissing).toBe(true);
		const { trashed } = await t.call("workspace.resetFiles", { workspaceId: WS, orgId: ORG });
		expect(trashed).toBeNull();
		expect(readdirSync(paths(t.config).trash).length).toBe(before);
		expect((await t.call("workspace.status", { workspaceId: WS })).homeMissing).toBe(false);
	});
});
