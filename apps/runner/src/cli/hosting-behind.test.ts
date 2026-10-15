import { describe, expect, test } from "bun:test";
import { behindChecks } from "./hosting.ts";

const ok = { addresses: ["203.0.113.7"], response: { status: 200, body: '{"yard":"runner"}' } };
async function run(over: Partial<Parameters<typeof behindChecks>[0]>) {
	const lines: string[] = [];
	const good = await behindChecks({ listen: "127.0.0.1:8443", owner: { name: "coolify-proxy", kind: "container" }, bridgeUpstream: "172.17.0.1:8443", domain: "apps.example.com", exec: async () => true, probe: async () => ok, ...over }, (l) => lines.push(l));
	return { good, text: lines.join("\n") };
}

describe("yard runner hosting doctor, behind another proxy", () => {
	test("everything reachable passes", async () => {
		const r = await run({ listen: "172.17.0.1:8443" });
		expect(r.good).toBe(true);
		expect(r.text).toContain("coolify-proxy reaches the upstream 172.17.0.1:8443");
	});
	test("an upstream the proxy container cannot reach is named, with the bridge address as the fix", async () => {
		const r = await run({ exec: async () => false });
		expect(r.good).toBe(false);
		expect(r.text).toContain("cannot reach the upstream 172.17.0.1:8443");
	});
	test("a public upstream is warned about", async () => {
		const r = await run({ listen: "0.0.0.0:8443", owner: null });
		expect(r.good).toBe(false);
		expect(r.text).toContain("not on a public one");
	});
	test.each([
		["no address", { addresses: [], response: { error: "no address" } }, "does not resolve"],
		["no router", { addresses: ["1.1.1.1"], response: { status: 404, body: "404 page not found" } }, "no router"],
		["certificate", { addresses: ["1.1.1.1"], response: { error: "unable to verify the first certificate" } }, "certificate"],
		["upstream", { addresses: ["1.1.1.1"], response: { status: 502, body: "Bad Gateway" } }, "could not reach the runner"],
	])("a sample host failing on %s says so", async (_n, probe, words) => {
		const r = await run({ probe: async () => probe as never });
		expect(r.good).toBe(false);
		expect(r.text).toContain(words);
	});
});
