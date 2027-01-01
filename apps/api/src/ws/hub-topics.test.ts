import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { channels } from "@yard/shared/protocol";
import { topic } from "@yard/shared/realtime";
import type { ServerWebSocket } from "bun";
import { publishOrg, publishProject } from "../lib/realtime.ts";
import { createTestApp, TEST_ORIGIN, type TestApp, type TestUser } from "../testing/harness.ts";
import { hubRoute } from "./hub.ts";
import type { WsData } from "./router.ts";

/** F55: `project:<id>` and `org:<id>` beside `ws:<id>`; each is authorised on its own. */
let t: TestApp;
let owner: TestUser;
let outsider: TestUser;
let orgId: string;
let projectId: string;

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@northport.test", "Owner");
	outsider = await t.signUp("eve@elsewhere.test", "Eve");
	orgId = await t.createOrg(owner, "Northport");
	await t.createOrg(outsider, "Elsewhere");
	projectId = await t.addWorkspace(orgId, owner);
});
afterAll(() => t.close());

async function connect(user: TestUser) {
	const route = hubRoute(t.deps);
	const data = await route.upgrade(new Request("http://localhost/ws", { headers: { origin: TEST_ORIGIN, cookie: user.cookie } }), {});
	if (data instanceof Response) throw new Error(`upgrade refused: ${data.status}`);
	const sent: { type: string; channel?: string; code?: string; name?: string; payload?: unknown }[] = [];
	const ws = { send: (text: string | Uint8Array) => typeof text === "string" && sent.push(JSON.parse(text)) } as unknown as ServerWebSocket<WsData>;
	await route.open!(ws, data);
	const sub = async (channel: string) => {
		await route.message!(ws, data, JSON.stringify({ type: "sub", channel }));
		return sent.filter((m) => m.channel === channel && (m.type === "sub.ok" || m.type === "sub.error")).at(-1);
	};
	return { sub, sent };
}

describe("hub topics", () => {
	test("project: is open to people who can see the project and refused to others", async () => {
		expect(channels.project(projectId)).toBe(`project:${projectId}`);
		expect(topic("project", projectId)).toBe(`project:${projectId}`);
		expect((await (await connect(owner)).sub(`project:${projectId}`))?.type).toBe("sub.ok");
		expect(await (await connect(outsider)).sub(`project:${projectId}`)).toMatchObject({ type: "sub.error", code: "forbidden" });
	});

	test("org: is open to members only", async () => {
		expect((await (await connect(owner)).sub(`org:${orgId}`))?.type).toBe("sub.ok");
		expect(await (await connect(outsider)).sub(`org:${orgId}`)).toMatchObject({ type: "sub.error", code: "forbidden" });
	});

	test("events published to a topic reach its subscribers", async () => {
		const c = await connect(owner);
		await c.sub(`project:${projectId}`);
		await c.sub(`org:${orgId}`);
		publishProject(t.deps.broker, projectId, "queue.changed", { projectId });
		publishOrg(t.deps.broker, orgId, "pins.changed", { orgId });
		await Bun.sleep(10);
		expect(c.sent.some((m) => m.type === "event" && m.channel === `project:${projectId}` && m.name === "queue.changed")).toBe(true);
		expect(c.sent.some((m) => m.type === "event" && m.channel === `org:${orgId}` && m.name === "pins.changed")).toBe(true);
	});
});
