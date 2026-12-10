/**
 * Changes that take edit access away without removing anyone still announce it (`access.changed`), so open shells and
 * sockets are checked again (`ws/terminal.ts`, `lib/previews.ts`): a personal runner's owner turning "others can edit"
 * off. What is published on the access channel is recorded.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { ACCESS_CHANNEL, type AccessChange } from "./access-changed.ts";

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
	t = await createTestApp();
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
		const orgId = await t.createOrg(sam, "Sam's");
		const own = await t.addRunner(orgId, { scope: "personal", orgId: null, ownerId: sam.id, name: "laptop", othersCanEdit: true });
		const wsId = await t.addWorkspace(orgId, sam, { slug: "notes", name: "Notes", runnerId: own });
		seen.length = 0;
		expect((await sam.patch(`/v1/me/runners/${own}`, { othersCanEdit: false })).status).toBe(200);
		await heard((c) => c.workspaceId === wsId && !c.userId);
	});
});
