/**
 * Changes that take edit access away without removing anyone still announce it (`access.changed`), so open shells and
 * sockets are checked again (`ws/terminal.ts`, `lib/previews.ts`): a personal runner's owner turning "others can edit"
 * off, and a license that ends. What is published on the access channel is recorded.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { license, runner, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { ACCESS_CHANNEL, type AccessChange } from "./access-changed.ts";

const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "laptop", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };

let t: TestApp;
let sam: TestUser;
const seen: AccessChange[] = [];

async function heard(match: (change: AccessChange) => boolean): Promise<void> {
	for (let i = 0; i < 100; i++) {
		if (seen.some(match)) return;
		await Bun.sleep(20);
	}
	throw new Error(`no access change heard; heard ${JSON.stringify(seen)}`);
}

beforeAll(async () => {
	t = await createTestApp({ BILLING: "1", STRIPE_SECRET_KEY: "sk_test_key" });
	sam = await t.signUp("sam@northport.dev", "Sam Ito");
	const publish = t.deps.broker.publish.bind(t.deps.broker) as (...args: unknown[]) => void;
	t.deps.broker.publish = ((channel: string, name: string, payload: unknown) => {
		if (channel === ACCESS_CHANNEL) seen.push(payload as AccessChange);
		return publish(channel, name, payload);
	}) as typeof t.deps.broker.publish;
});
afterAll(() => t.close());

describe("access changes are announced", () => {
	test("turning 'others can edit' off on a personal runner, for each workspace on it", async () => {
		const orgId = ((await (await sam.post("/v1/orgs", { name: "Sam's" })).json()) as { id: string }).id;
		const [own] = await t.deps.db.insert(runner).values({ scope: "personal", ownerId: sam.id, name: "laptop", tokenHash: "h-laptop", version: "0.46.0", capabilities: caps, othersCanEdit: true }).returning();
		const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "notes", name: "Notes", status: "ready", runnerId: own!.id, createdBy: sam.id }).returning();
		seen.length = 0;
		expect((await sam.patch(`/v1/me/runners/${own!.id}`, { othersCanEdit: false })).status).toBe(200);
		await heard((c) => c.workspaceId === ws!.id && !c.userId);
	});

	test("a license that ends now (one carried over from a seat plan, cancelled)", async () => {
		const [carried] = await t.deps.db.insert(license).values({ userId: sam.id, status: "active" }).returning();
		seen.length = 0;
		const res = await sam.post(`/v1/me/licenses/${carried!.id}/cancel`, {});
		expect(res.status).toBe(200);
		await heard((c) => c.userId === sam.id);
	});
});
