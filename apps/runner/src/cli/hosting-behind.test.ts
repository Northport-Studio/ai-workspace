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

import { classifyProbe, frontProxyLines, hint502, upstreamVerdict } from "./hosting.ts";

describe("the doctor's request from a container", () => {
	test("any HTTP answer below 500, a 404 included, is reachable", () => {
		expect(upstreamVerdict(classifyProbe({ code: 1, stdout: "", stderr: "  HTTP/1.1 404 Not Found\nwget: server returned error: HTTP/1.1 404 Not Found" }), "172.17.0.1:8443").ok).toBe(true);
		expect(upstreamVerdict(classifyProbe({ code: 0, stdout: "", stderr: "  HTTP/1.1 200 OK" }), "172.17.0.1:8443").ok).toBe(true);
	});
	test("a refused connection fails, with the loopback hint", () => {
		const v = upstreamVerdict(classifyProbe({ code: 1, stdout: "", stderr: "wget: can't connect to remote host: Connection refused" }), "127.0.0.1:8443");
		expect(v.ok).toBe(false);
		expect(v.line).toContain("refused");
		expect(v.line).toContain("loopback");
	});
	test("a timeout fails", () => {
		const v = upstreamVerdict(classifyProbe({ code: 1, stdout: "", stderr: "wget: download timed out" }), "172.17.0.1:8443");
		expect(v.ok).toBe(false);
		expect(v.line).toContain("timed out");
	});
	test("a 5xx fails", () => {
		const v = upstreamVerdict(classifyProbe({ code: 1, stdout: "", stderr: "  HTTP/1.1 502 Bad Gateway" }), "172.17.0.1:8443");
		expect(v).toMatchObject({ ok: false });
		expect(v.line).toContain("502");
	});
});

describe("the doctor's front proxy block", () => {
	const info = { id: "ab12cd34", name: "yard-proxy-ab12cd34", network: "yard-proxy-ab12cd34", image: "traefik:v3.4", dataDir: "/data/proxy", adoptedLegacy: false };
	test("prints name, network, listen with source, data dir and the upstream to use", () => {
		const r = frontProxyLines({ info, listen: { address: "172.17.0.1:8443", source: "chosen by the runner" }, published: "172.17.0.1:8443", shellListen: null, domain: "apps.example.com", others: [] });
		expect(r.ok).toBe(true);
		const t = r.lines.join("\n");
		for (const w of ["yard-proxy-ab12cd34", "172.17.0.1:8443 (chosen by the runner)", "/data/proxy", "upstream  http://172.17.0.1:8443", "apps.example.com"]) expect(t).toContain(w);
	});
	test("flags a published port that differs and a shell env the runner did not get", () => {
		const r = frontProxyLines({ info, listen: { address: "172.17.0.1:8443", source: "env" }, published: "127.0.0.1:8443", shellListen: "172.17.0.1:8443x", domain: null, others: [] });
		expect(r.ok).toBe(false);
		expect(r.lines.join("\n")).toContain("published on 127.0.0.1:8443");
		expect(r.lines.join("\n")).toContain("RUNNER_HOSTING_LISTEN");
	});
	test("warns when two runners share a domain", () => {
		const r = frontProxyLines({ info, listen: { address: "172.17.0.1:8443", source: "env" }, published: "172.17.0.1:8443", shellListen: null, domain: "apps.example.com", others: [{ name: "yard-proxy-ffff", domains: ["apps.example.com"] }] });
		expect(r.ok).toBe(false);
		expect(r.lines.join("\n")).toContain("share a domain");
	});
	test("a 502 with the proxy on loopback names RUNNER_HOSTING_LISTEN; else a missing network", () => {
		expect(hint502({ published: "127.0.0.1:8443", configuredUpstream: "172.17.0.1:8443", proxyName: "p", missingNetworks: [] })).toContain("did not receive RUNNER_HOSTING_LISTEN");
		expect(hint502({ published: "172.17.0.1:8443", configuredUpstream: "172.17.0.1:8443", proxyName: "p", missingNetworks: ["yard-net-x"] })).toContain("docker network connect yard-net-x p");
	});
});
