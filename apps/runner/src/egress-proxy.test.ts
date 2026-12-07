import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { connect } from "node:net";
import { EgressRefused, egressListed, resolveEgress, startEgressProxy, type EgressProxy, type EgressResolve } from "./egress-proxy.ts";

/** Names this test knows; anything else does not resolve (no real DNS). */
const dns: Record<string, string[]> = {
	"allowed.test": ["127.0.0.1"],
	"api.example.com": ["93.184.215.14"],
	"rebind.example.com": ["127.0.0.1"],
	"mixed.example.com": ["93.184.215.14", "10.0.0.7"],
	"meta.example.com": ["169.254.169.254"],
	"inside.example.com": ["10.1.2.3"],
	"v6.example.com": ["::1"],
};
const resolve: EgressResolve = async (host) => {
	const found = dns[host];
	if (!found) throw new Error(`ENOTFOUND ${host}`);
	return found.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
};

/** Sends raw bytes to the proxy and reads everything it answers until it closes (or `until` is seen). */
function raw(port: number, text: string, until?: string): Promise<string> {
	return new Promise((done, fail) => {
		const socket = connect({ host: "127.0.0.1", port });
		let got = "";
		socket.on("data", (chunk) => {
			got += chunk.toString("latin1");
			if (until && got.includes(until)) {
				socket.destroy();
				done(got);
			}
		});
		socket.on("error", fail);
		socket.on("close", () => done(got));
		socket.write(text);
	});
}

describe("egress allowlist", () => {
	test("a listed name on 443 or 80 goes; another port only when listed with it", () => {
		expect(egressListed("api.example.com", 443, ["api.example.com"])).toBe(true);
		expect(egressListed("api.example.com", 80, ["api.example.com"])).toBe(true);
		expect(egressListed("api.example.com", 8443, ["api.example.com"])).toBe(false);
		expect(egressListed("api.example.com", 8443, ["api.example.com:8443"])).toBe(true);
		expect(egressListed("x.example.com", 443, ["*.example.com"])).toBe(true);
		expect(egressListed("example.com", 443, ["*.example.com"])).toBe(false);
		expect(egressListed("evil.com", 443, ["api.example.com"])).toBe(false);
	});

	test("a listed name resolving to public addresses is pinned to the first", async () => {
		expect(await resolveEgress("API.Example.com.", 443, { allow: ["api.example.com"], allowPrivate: false }, resolve)).toEqual({ host: "api.example.com", address: "93.184.215.14", family: 4 });
	});

	test("a listed name that resolves to a private, loopback or metadata address is refused (DNS rebinding)", async () => {
		const policy = { allow: ["*.example.com"], allowPrivate: false };
		for (const host of ["rebind.example.com", "mixed.example.com", "meta.example.com", "inside.example.com", "v6.example.com"]) {
			const err = await resolveEgress(host, 443, policy, resolve).catch((e: unknown) => e);
			expect(err).toBeInstanceOf(EgressRefused);
			expect((err as EgressRefused).reason).toMatch(/resolves to a (loopback|private|metadata) address/);
		}
		// A self-hosted computer may reach its own network by a listed name, never the metadata address.
		expect((await resolveEgress("inside.example.com", 443, { ...policy, allowPrivate: true }, resolve)).address).toBe("10.1.2.3");
		expect(await resolveEgress("meta.example.com", 443, { ...policy, allowPrivate: true }, resolve).catch((e: EgressRefused) => e.reason)).toContain("metadata");
		// Or the address the name gives is listed as itself.
		expect((await resolveEgress("inside.example.com", 443, { allow: ["inside.example.com", "10.1.2.3"], allowPrivate: false }, resolve)).address).toBe("10.1.2.3");
	});

	test("an address written as the host must be listed as itself, in whatever form it is written", async () => {
		const policy = { allow: ["*.0.0.1", "api.example.com", "*.example.com"], allowPrivate: true };
		for (const host of ["127.0.0.1", "2130706433", "0x7f.1", "[::1]", "::ffff:127.0.0.1", "169.254.169.254"]) {
			expect(await resolveEgress(host, 443, policy, resolve).catch((e: unknown) => e)).toBeInstanceOf(EgressRefused);
		}
		expect((await resolveEgress("2130706433", 443, { allow: ["127.0.0.1"], allowPrivate: false }, resolve)).address).toBe("127.0.0.1");
		expect((await resolveEgress("10.0.0.5", 8443, { allow: ["10.0.0.5:8443"], allowPrivate: false }, resolve)).address).toBe("10.0.0.5");
	});

	test("a name that does not resolve, or is not a host, is refused", async () => {
		const policy = { allow: ["*.example.com", "nowhere.test"], allowPrivate: false };
		expect(await resolveEgress("nowhere.test", 443, policy, resolve).catch((e: EgressRefused) => e.reason)).toContain("did not resolve");
		expect(await resolveEgress("a@api.example.com", 443, policy, resolve).catch((e: unknown) => e)).toBeInstanceOf(EgressRefused);
		expect(await resolveEgress("api.example.com", 0, policy, resolve).catch((e: unknown) => e)).toBeInstanceOf(EgressRefused);
	});
});

describe("egress proxy", () => {
	let upstream: ReturnType<typeof Bun.serve>;
	let proxy: EgressProxy;
	const lines: { event: string; fields: Record<string, unknown> }[] = [];

	beforeAll(async () => {
		upstream = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req) => new Response(`hello from ${new URL(req.url).pathname} host=${req.headers.get("host")} proxy-auth=${req.headers.get("proxy-authorization") ?? "none"}`) });
		// allowed.test resolves to loopback: it goes because this test's computer allows private addresses.
		proxy = await startEgressProxy({ policy: { allow: [`allowed.test:${upstream.port}`, "*.example.com"], allowPrivate: true }, resolve, log: (event, fields) => lines.push({ event, fields }), context: { modId: "demo" } });
	});
	afterAll(async () => {
		await proxy.stop();
		upstream.stop(true);
	});

	test("a listed host goes through, as a plain http request", async () => {
		const res = await fetch(`http://allowed.test:${upstream.port}/hi?x=1`, { proxy: proxy.url, headers: { "proxy-authorization": "Basic c2VjcmV0" } });
		expect(res.status).toBe(200);
		expect(await res.text()).toBe(`hello from /hi host=allowed.test:${upstream.port} proxy-auth=none`);
	});

	test("a listed host goes through a CONNECT tunnel", async () => {
		const got = await raw(proxy.port, `CONNECT allowed.test:${upstream.port} HTTP/1.1\r\nHost: allowed.test:${upstream.port}\r\n\r\nGET /tunnel HTTP/1.1\r\nHost: allowed.test\r\nConnection: close\r\n\r\n`, "hello from /tunnel");
		expect(got).toStartWith("HTTP/1.1 200 Connection Established\r\n\r\n");
		expect(got).toContain("hello from /tunnel host=allowed.test");
	});

	test("a host not listed gets a 403 and a log line", async () => {
		lines.length = 0;
		const res = await fetch("http://evil.test/steal", { proxy: proxy.url });
		expect(res.status).toBe(403);
		expect(res.headers.get("x-yard-egress")).toBe("blocked");
		expect(await res.text()).toContain("evil.test:80 is not under the mod's needs");
		const tunnel = await raw(proxy.port, "CONNECT evil.test:443 HTTP/1.1\r\nHost: evil.test:443\r\n\r\n");
		expect(tunnel).toStartWith("HTTP/1.1 403 Forbidden");
		expect(lines).toEqual([
			{ event: "egress_blocked", fields: { modId: "demo", method: "GET", host: "evil.test", port: 80, reason: "is not under the mod's needs (network: …)" } },
			{ event: "egress_blocked", fields: { modId: "demo", method: "CONNECT", host: "evil.test", port: 443, reason: "is not under the mod's needs (network: …)" } },
		]);
		expect(proxy.blocked).toBeGreaterThanOrEqual(2);
	});

	test("a listed host on a port it was not listed with is refused", async () => {
		expect(await raw(proxy.port, `CONNECT api.example.com:${upstream.port} HTTP/1.1\r\n\r\n`)).toStartWith("HTTP/1.1 403 Forbidden");
	});

	test("an address, in any spelling, or a name that resolves to the metadata address is refused", async () => {
		lines.length = 0;
		for (const target of [`127.0.0.1:${upstream.port}`, `2130706433:${upstream.port}`, `[::1]:${upstream.port}`, "169.254.169.254:80", "meta.example.com:443"]) {
			expect(await raw(proxy.port, `CONNECT ${target} HTTP/1.1\r\n\r\n`)).toStartWith("HTTP/1.1 403 Forbidden");
		}
		expect((await fetch(`http://127.0.0.1:${upstream.port}/`, { proxy: proxy.url })).status).toBe(403);
		expect(lines.map((l) => l.fields.host)).toEqual(["127.0.0.1", "127.0.0.1", "::1", "169.254.169.254", "meta.example.com", "127.0.0.1"]);
	});

	test("a name that resolves to loopback is refused where private addresses are not allowed", async () => {
		const strict = await startEgressProxy({ policy: { allow: [`allowed.test:${upstream.port}`], allowPrivate: false }, resolve, log: () => {} });
		try {
			const res = await fetch(`http://allowed.test:${upstream.port}/`, { proxy: strict.url });
			expect(res.status).toBe(403);
			expect(await res.text()).toContain("resolves to a loopback address (127.0.0.1)");
		} finally {
			await strict.stop();
		}
	});

	test("what is not a proxy request is refused", async () => {
		expect(await raw(proxy.port, "GET /direct HTTP/1.1\r\nHost: allowed.test\r\n\r\n")).toStartWith("HTTP/1.1 400 Bad Request");
		expect(await raw(proxy.port, `GET https://allowed.test:${upstream.port}/ HTTP/1.1\r\n\r\n`)).toStartWith("HTTP/1.1 400 Bad Request");
		expect(await raw(proxy.port, "CONNECT nonsense HTTP/1.1\r\n\r\n")).toStartWith("HTTP/1.1 400 Bad Request");
	});
});
