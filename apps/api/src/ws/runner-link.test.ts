/** The oldest runner the link accepts: an older one is refused at hello, with a reason that says how to update. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sha256Hex } from "@yard/shared";
import { deviceProofMessage, LINK_PROTOCOL_VERSION, LinkCloseCode, type RunnerCapabilities } from "@yard/shared/protocol";
import type { ServerWebSocket } from "bun";
import { runner } from "../db/schema/index.ts";
import { createTestApp, type TestApp } from "../testing/harness.ts";
import type { WsData } from "./router.ts";
import { MIN_RUNNER_VERSION, runnerLinkRoute, runnerOutdated } from "./runner-link.ts";

let t: TestApp;
let orgId: string;
const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };

/** A runner of `version` says hello on its own link: what the API sent it, and how it closed the link (if it did). */
async function hello(name: string, version: string) {
	const token = `rt_${name}`;
	await t.deps.db.insert(runner).values({ scope: "org", orgId, name, tokenHash: await sha256Hex(token), capabilities: caps });
	const route = runnerLinkRoute(t.deps);
	const data = await route.upgrade(new Request("http://localhost/ws/runner", { headers: { authorization: `Bearer ${token}` } }), {});
	if (data instanceof Response) throw new Error(`upgrade refused: ${data.status}`);
	const sent: { type: string }[] = [];
	let closed: { code: number; reason: string } | null = null;
	const ws = {
		send: (frame: string) => void sent.push(JSON.parse(frame)),
		close: (code: number, reason: string) => {
			closed = { code, reason };
		},
	} as unknown as ServerWebSocket<WsData>;
	route.open?.(ws, data);
	await route.message?.(ws, data, JSON.stringify({ type: "hello", protocol: LINK_PROTOCOL_VERSION, version, capabilities: caps, instance: name }));
	route.close?.(ws, data, 1000, "done");
	return { sent, closed: closed as { code: number; reason: string } | null };
}

beforeAll(async () => {
	t = await createTestApp();
	const alex = await t.signUp("alex@northport.dev", "Alex Kim");
	orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
});
afterAll(() => t.close());

describe(`the minimum runner version (${MIN_RUNNER_VERSION})`, () => {
	test("a 0.59 runner is refused for good, told to run yard update", async () => {
		const { sent, closed } = await hello("old-01", "0.59.9");
		expect(sent.some((m) => m.type === "welcome")).toBe(false);
		// versionMismatch is fatal on every runner: it stops instead of reconnecting.
		expect(closed?.code).toBe(LinkCloseCode.versionMismatch);
		expect(closed?.reason).toStartWith("runner_outdated: ");
		expect(closed?.reason).toContain("yard update");
		expect(new TextEncoder().encode(closed!.reason).length).toBeLessThanOrEqual(123);
	});

	test("a 0.60.0 runner connects", async () => {
		const { sent, closed } = await hello("new-01", "0.60.0");
		expect(closed).toBeNull();
		expect(sent.some((m) => m.type === "welcome")).toBe(true);
	});

	test("a version that does not parse is refused too", () => {
		expect(runnerOutdated("dev")).toStartWith("runner_outdated: ");
		expect(runnerOutdated("0.66.1")).toBeNull();
	});
});

describe("a ping before the welcome", () => {
	test("is answered, and the device proof that follows still welcomes the runner", async () => {
		const token = "rt_pinger";
		await t.deps.db.insert(runner).values({ scope: "org", orgId, name: "pinger-01", tokenHash: await sha256Hex(token), capabilities: caps });
		const keys = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as unknown as CryptoKeyPair;
		const publicKey = Buffer.from(await crypto.subtle.exportKey("raw", keys.publicKey)).toString("base64");
		const device = { publicKey, machineIdHash: "a".repeat(64), hostname: "box-01", os: "linux", arch: "x64" };
		const route = runnerLinkRoute(t.deps);
		const data = await route.upgrade(new Request("http://localhost/ws/runner", { headers: { authorization: `Bearer ${token}` } }), {});
		if (data instanceof Response) throw new Error(`upgrade refused: ${data.status}`);
		const sent: { type: string; nonce?: string }[] = [];
		let closed: { code: number; reason: string } | null = null;
		const ws = {
			send: (frame: string) => void sent.push(JSON.parse(frame)),
			close: (code: number, reason: string) => {
				closed = { code, reason };
			},
		} as unknown as ServerWebSocket<WsData>;
		route.open?.(ws, data);
		await route.message?.(ws, data, JSON.stringify({ type: "hello", protocol: LINK_PROTOCOL_VERSION, version: MIN_RUNNER_VERSION, capabilities: caps, instance: "pinger", device }));
		const nonce = sent.find((m) => m.type === "challenge")?.nonce;
		expect(nonce).toBeString();
		// The runner's watchdog fires while it signs: this closed the link with 4001 "expected proof", for good.
		await route.message?.(ws, data, JSON.stringify({ type: "ping", t: 1 }));
		expect(closed).toBeNull();
		expect(sent.some((m) => m.type === "pong")).toBe(true);
		const signature = Buffer.from(await crypto.subtle.sign({ name: "Ed25519" }, keys.privateKey, new TextEncoder().encode(deviceProofMessage(nonce!)))).toString("base64");
		await route.message?.(ws, data, JSON.stringify({ type: "proof", signature }));
		expect(closed).toBeNull();
		expect(sent.some((m) => m.type === "welcome")).toBe(true);
		route.close?.(ws, data, 1000, "done");
	});
});
