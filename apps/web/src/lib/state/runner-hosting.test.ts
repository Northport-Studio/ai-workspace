// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import { DEMO_COOLIFY_HOSTING, DEMO_RUNNER_HOSTING } from "#lib/catalog/hosting-demo.ts";
import type * as Module from "./runner-hosting.svelte.ts";

let m: typeof Module;
beforeAll(async () => {
	m = await import("./runner-hosting.svelte.ts");
});

const coolify = DEMO_COOLIFY_HOSTING as unknown as Module.RunnerHosting;
const pending = DEMO_RUNNER_HOSTING as unknown as Module.RunnerHosting;

describe("the listen address", () => {
	test("a taken port is read from the runner's error, and one click moves the proxy and turns on the tunnel", () => {
		expect(m.portTaken(coolify)).toEqual({ port: 443, holder: "coolify-proxy" });
		expect(m.portTaken(pending)).toBeNull();
		const form = new m.HostingForm(coolify);
		expect(form.dirty).toBe(false);
		form.moveOffTakenPort(true);
		expect(form.body).toMatchObject({ listen: "127.0.0.1:8443", publicSubdomains: true, publicMode: "tunnel" });
		expect(form.dirty).toBe(true);
	});

	test("the detected address wins over the constant: bridge gateway for a container, suggested when only the port error is known", () => {
		const gateway = { ...coolify, state: { ...coolify.state!, suggestedListen: "172.17.0.1:8443" } } as unknown as Module.RunnerHosting;
		expect(m.detectedListen(gateway)).toBe("172.17.0.1:8443");
		const form = new m.HostingForm(gateway);
		form.moveOffTakenPort(false);
		expect(form.body).toMatchObject({ listen: "172.17.0.1:8443" });
		expect(m.detectedListen(null)).toBe("127.0.0.1:8443");
		expect(m.listenHint({ ...pending, state: { ...pending.state!, suggestedListen: "172.17.0.1:8443" } } as unknown as Module.RunnerHosting)).toContain("172.17.0.1:8443");
	});

	test("a domain of its own keeps its route: only the address moves", () => {
		const form = new m.HostingForm(pending);
		form.publicSubdomains = false;
		form.moveOffTakenPort(true);
		expect(form.body).toMatchObject({ listen: "127.0.0.1:8443", publicSubdomains: false });
	});

	test("Behind another proxy is a view of TLS off: the API still gets off", () => {
		const form = new m.HostingForm(coolify);
		form.moveOffTakenPort(false);
		expect(form.tls).toBe("behind");
		expect(form.body).toMatchObject({ tls: "off", listen: "127.0.0.1:8443" });
		// Detected by the runner: shown preselected, and not dirty although the saved TLS differs.
		const detected = { ...pending, tls: "http01" as const, state: { ...pending.state!, behindProxy: { owner: "coolify-proxy", ownerKind: "container" as const, upstream: "127.0.0.1:8443", bridgeUpstream: "172.17.0.1:8443", reason: "x" } } };
		expect(m.tlsChoice(detected)).toBe("behind");
		expect(new m.HostingForm(detected).dirty).toBe(false);
		expect(m.isBehindProxy(pending)).toBe(false);
	});

	test("a saved domain keeps its route: the free subdomain is not turned on", () => {
		const withDomain = { ...coolify, domain: pending.domain } as unknown as Module.RunnerHosting;
		const form = new m.HostingForm(withDomain);
		form.moveOffTakenPort(true);
		expect(form.body).toMatchObject({ listen: "127.0.0.1:8443", publicSubdomains: false });
	});

	test("only host:port is sent; empty is null", () => {
		const form = new m.HostingForm(pending);
		for (const bad of ["8443", "127.0.0.1", "127.0.0.1:70000"]) {
			form.listen = bad;
			expect([bad, form.errors.listen, form.body]).toEqual([bad, expect.any(String), null]);
		}
		form.listen = " [::1]:8443 ";
		expect(form.body?.listen).toBe("[::1]:8443");
		form.listen = "";
		expect(form.body?.listen).toBeNull();
	});

	test("the hint says when the machine's address wins", () => {
		expect(m.listenHint({ ...pending, state: { ...pending.state!, listen: "127.0.0.1:9443", listenFrom: "env" } })).toContain("RUNNER_HOSTING_LISTEN");
		expect(m.listenHint({ ...pending, listen: "127.0.0.1:8443", state: { ...pending.state!, listenFrom: undefined } })).toContain("too old");
		expect(m.listenHint(pending)).toContain("another proxy holds the port");
	});
});
