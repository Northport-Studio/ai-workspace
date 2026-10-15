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
		form.moveOffTakenPort(true, "127.0.0.1:8443");
		expect(form.body).toMatchObject({ listen: "127.0.0.1:8443", publicSubdomains: true, publicMode: "tunnel" });
		expect(form.dirty).toBe(true);
	});

	test("a domain of its own keeps its route: only the address moves", () => {
		const form = new m.HostingForm(pending);
		form.publicSubdomains = false;
		form.moveOffTakenPort(true, "127.0.0.1:8443");
		expect(form.body).toMatchObject({ listen: "127.0.0.1:8443", publicSubdomains: false });
	});

	test("Behind another proxy is a view of TLS off: the API still gets off", () => {
		const form = new m.HostingForm(coolify);
		form.moveOffTakenPort(false, "127.0.0.1:8443");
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
		form.moveOffTakenPort(true, "127.0.0.1:8443");
		expect(form.body).toMatchObject({ listen: "127.0.0.1:8443", publicSubdomains: false });
	});

	test("no fixed default: without an address the field stays empty for the runner to choose", () => {
		const form = new m.HostingForm(pending);
		form.moveOffTakenPort(false);
		expect(form.listen).toBe("");
		expect(form.body?.listen).toBeNull();
	});

	test("the suggestion is never 0.0.0.0, and a stale file is told from the port the YAML was copied for", () => {
		const withState = (listenSuggestion: string) => ({ ...pending, state: { ...pending.state!, listenSuggestion } }) as unknown as Module.RunnerHosting;
		expect(m.listenSuggestion(withState("127.0.0.1:8444"))).toBe("127.0.0.1:8444");
		expect(m.listenSuggestion(withState("0.0.0.0:8444"))).toBeNull();
		const store = new Map<string, string>();
		(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
		expect(m.proxyConfigStale("yard-a.yaml", "127.0.0.1:8443")).toBe(false);
		m.rememberCopiedUpstream("yard-a.yaml", "127.0.0.1:8443");
		expect(m.proxyConfigStale("yard-a.yaml", "127.0.0.1:8443")).toBe(false);
		expect(m.proxyConfigStale("yard-a.yaml", "127.0.0.1:8444")).toBe(true);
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

describe("the hosting doctor", () => {
	const report = {
		mode: "coolify",
		modeSummary: "runner runs on the host; proxy is coolify-proxy on 80/443",
		checks: [{ id: "reach", status: "fail", title: "Reachability", reason: "coolify-proxy is on network coolify; runner listens on 127.0.0.1:8443" }],
		skipped: [],
		proposal: { id: "p1", summary: "Listen on 10.0.0.1:8443", changes: [], unifiedDiff: "-a\n+b", manual: [], applicable: true },
		route: null,
	};

	test("runDoctor stores the report and Apply sends only the proposal's id", async () => {
		const { api } = await import("#lib/api.ts");
		const calls: { path: string; body?: unknown }[] = [];
		const orig = api.POST;
		(api as unknown as { POST: unknown }).POST = async (path: string, init?: { body?: unknown }) => {
			calls.push({ path, body: init?.body });
			const data = path.endsWith("/apply") ? { applied: ["listen"], report: { ...report, proposal: null, route: { ok: true, cause: "ok", host: "a.x", message: "ok", fix: null } } } : report;
			return { data, response: new Response("{}", { status: 200 }) };
		};
		try {
			const st = new m.RunnerHostingState(() => ({ kind: "me", id: "r1" }));
			await st.runDoctor();
			expect(st.doctor?.mode).toBe("coolify");
			expect(st.busy).toBeNull();
			await st.applyDoctor();
			expect(calls[1]).toEqual({ path: "/v1/me/runners/{id}/hosting/doctor/apply", body: { proposalId: "p1" } });
			expect(st.applied).toEqual(["listen"]);
			expect(st.route?.ok).toBe(true);
			expect(st.doctor?.proposal).toBeNull();
		} finally {
			(api as unknown as { POST: unknown }).POST = orig;
		}
	});

	test("Apply does nothing when the proposal is not applicable", async () => {
		const st = new m.RunnerHostingState(() => ({ kind: "me", id: "r1" }));
		st.doctor = { ...report, proposal: { ...report.proposal, applicable: false } } as never;
		await st.applyDoctor();
		expect(st.busy).toBeNull();
		expect(st.applied).toEqual([]);
	});
});
