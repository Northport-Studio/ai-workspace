/**
 * Views that used to poll read again on an event instead (spec Phase 8): a runner's hosting (`runner.hosting` on
 * `runner:<id>`), a workspace's numbers when its runner reports new ones (`workspace.usage`), and a pull request whose
 * mergeability GitHub has not decided yet, which the API asks again itself (`PrRecheck`). What is published is recorded.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { BoxStats, LinkMessage } from "@yard/shared/protocol";
import { workspace } from "../db/schema/index.ts";
import { body, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { PrRecheck } from "./pr-recheck.ts";

let t: TestApp;
let alex: TestUser;
let orgId: string;
const seen: { channel: string; name: string; payload: unknown }[] = [];

async function heard(channel: string, name: string): Promise<void> {
	for (let i = 0; i < 100; i++) {
		if (seen.some((e) => e.channel === channel && e.name === name)) return;
		await Bun.sleep(20);
	}
	throw new Error(`no ${name} on ${channel}; heard ${JSON.stringify(seen.map((e) => [e.channel, e.name]))}`);
}

const hostingState = { enabled: true, docker: true, proxy: "up", ports: [], certificate: "none", originCertificate: null, fingerprint: null, tunnel: "off", tunnels: null, maxApps: 10, lastError: null };

/** A connected runner that speaks hosting and answers `hosting.configure` with `hostingState`. */
function connect(runnerId: string) {
	const socket = {
		send(message: LinkMessage) {
			if (message.type !== "rpc.req") return;
			const result = message.method === "hosting.configure" ? hostingState : message.method === "workspace.list" ? { workspaceIds: [] } : { ok: true };
			queueMicrotask(() => void t.deps.links.receive(runnerId, { type: "rpc.res", id: message.id, ok: true, result }));
		},
		close() {
			t.deps.links.detach(runnerId, socket);
		},
	};
	t.deps.links.attach(runnerId, socket, { capabilities: { os: "linux", arch: "x64", hostname: "fake", cpus: 1, memBytes: 1, docker: "27", gpu: [], display: false, driver: "docker", posixMode: "off", hosting: { docker: true, maxApps: 10 } }, version: "0.66.0", instance: "fake", protocol: 3 });
	return socket;
}

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev");
	orgId = (await body(await alex.post("/v1/orgs", { name: "Northport" }))).id;
	const publish = t.deps.broker.publish.bind(t.deps.broker) as (...args: unknown[]) => void;
	t.deps.broker.publish = ((channel: string, name: string, payload: unknown) => {
		seen.push({ channel, name, payload });
		return publish(channel, name, payload);
	}) as typeof t.deps.broker.publish;
});
afterAll(() => t.close());

describe("runner.hosting", () => {
	test("saving the hosting settings, a new reported state and going offline are announced on the runner's channel", async () => {
		const id = (await body(await alex.post(`/v1/orgs/${orgId}/runners`, { name: "host" }))).runner.id as string;
		const socket = connect(id);
		await heard(`runner:${id}`, "runner.hosting");

		seen.length = 0;
		expect((await alex.put(`/v1/orgs/${orgId}/runners/${id}/hosting`, { enabled: true, maxApps: 5 })).status).toBe(200);
		await heard(`runner:${id}`, "runner.hosting");

		seen.length = 0;
		await t.deps.links.receive(id, { type: "event", name: "hosting.state", payload: { ...hostingState, proxy: "down", lastError: "port 443 taken" } });
		await heard(`runner:${id}`, "runner.hosting");

		seen.length = 0;
		await t.deps.links.receive(id, { type: "event", name: "hosting.state", payload: { ...hostingState, proxy: "down", lastError: "port 443 taken" } });
		await Bun.sleep(50);
		expect(seen.filter((e) => e.name === "runner.hosting")).toEqual([]);

		socket.close();
		await heard(`runner:${id}`, "runner.hosting");
	});
});

describe("workspace.usage", () => {
	test("a new box snapshot is announced on the workspace and its org, only for the workspaces whose numbers moved", async () => {
		const id = (await body(await alex.post(`/v1/orgs/${orgId}/runners`, { name: "boxes" }))).runner.id as string;
		const socket = connect(id);
		const [a] = await t.deps.db.insert(workspace).values({ orgId, slug: "a", name: "A", status: "ready", runnerId: id, createdBy: alex.id }).returning();
		const [b] = await t.deps.db.insert(workspace).values({ orgId, slug: "b", name: "B", status: "ready", runnerId: id, createdBy: alex.id }).returning();
		const box = (cpuPercent: number): BoxStats[] => [{ container: null, cpuPercent, cpuLimit: 2, memBytes: 100, memLimitBytes: 1000 }];
		const usage = () => seen.filter((e) => e.name === "workspace.usage").map((e) => e.channel);

		seen.length = 0;
		t.deps.links.heard(id, socket, 5, undefined, { [a!.id]: box(10), [b!.id]: box(20) });
		await heard(`ws:${b!.id}`, "workspace.usage");
		expect(usage().sort()).toEqual([`org:${orgId}`, `org:${orgId}`, `ws:${a!.id}`, `ws:${b!.id}`].sort());

		seen.length = 0;
		t.deps.links.heard(id, socket, 5, undefined, { [a!.id]: box(10), [b!.id]: box(20) });
		await Bun.sleep(50);
		expect(usage()).toEqual([]);

		t.deps.links.heard(id, socket, 5, undefined, { [a!.id]: box(55), [b!.id]: box(20) });
		await heard(`ws:${a!.id}`, "workspace.usage");
		expect(usage().sort()).toEqual([`org:${orgId}`, `ws:${a!.id}`]);
		socket.close();
	});
});

describe("PrRecheck", () => {
	test("asks again while undecided, once per project at a time, and gives up after its tries", async () => {
		const asked: string[] = [];
		let undecided = true;
		const recheck = new PrRecheck(
			async (id) => {
				asked.push(id);
				return undecided;
			},
			5,
			3,
		);
		recheck.soon("c1", "u1");
		recheck.soon("c1", "u1");
		await Bun.sleep(60);
		expect(asked).toEqual(["c1", "c1", "c1"]);

		asked.length = 0;
		recheck.soon("c2", "u1");
		await Bun.sleep(8);
		undecided = false;
		await Bun.sleep(40);
		expect(asked.length).toBeLessThanOrEqual(2);
		const settled = asked.length;
		await Bun.sleep(30);
		expect(asked.length).toBe(settled);

		asked.length = 0;
		undecided = true;
		recheck.soon("c3", "u1");
		recheck.stop();
		await Bun.sleep(30);
		expect(asked).toEqual([]);
	});
});
