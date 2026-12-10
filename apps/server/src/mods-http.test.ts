import { describe, expect, test } from "bun:test";
import { secretToken } from "@yard/shared/mod";
import { modsHttp } from "./mods-http.ts";

const base = {
	workspaceId: "ws_1",
	modId: "jira",
	sealedSecrets: { JIRA_TOKEN: { sealed: "env", aad: "aad" } },
	plainSecrets: {},
	allow: ["*.atlassian.net"],
	allowPrivate: true,
	timeoutMs: 5000,
	maxBytes: 1000,
};
const open = async () => "tok-123456";

describe("mods.http", () => {
	test("fills secrets just before the call and masks them in the answer", async () => {
		const seen: { url: string; headers: Record<string, string> }[] = [];
		const res = await modsHttp(
			{
				open,
				fetchHop: async (url, init) => {
					seen.push({ url, headers: init.headers as Record<string, string> });
					return new Response(`{"echo":"tok-123456"}`, { status: 200, headers: { "x-token": "tok-123456" } });
				},
			},
			{ ...base, request: { method: "GET", url: `https://acme.atlassian.net/rest?k=${secretToken("JIRA_TOKEN")}`, headers: {}, body: null, auth: { basic: { user: "me@acme.com", password: secretToken("JIRA_TOKEN") } } } },
		);
		expect(seen[0]!.url).toBe("https://acme.atlassian.net/rest?k=tok-123456");
		expect(seen[0]!.headers.authorization).toBe(`Basic ${Buffer.from("me@acme.com:tok-123456").toString("base64")}`);
		expect(res.body).toBe(`{"echo":"••••"}`);
		expect(res.headers["x-token"]).toBe("••••");
	});

	test("a host not under needs is blocked, redirects included", async () => {
		const call = (url: string, location?: string) =>
			modsHttp({ open, fetchHop: async () => new Response("", { status: location ? 302 : 200, headers: location ? { location } : {} }) }, { ...base, request: { method: "GET", url, headers: {}, body: null, auth: null } });
		await expect(call("https://evil.example.org/x")).rejects.toThrow("Blocked: evil.example.org is not under needs");
		await expect(call("https://acme.atlassian.net/x", "https://evil.example.org/steal")).rejects.toThrow("Blocked: evil.example.org");
	});

	test("a long answer is cut at maxBytes", async () => {
		const res = await modsHttp({ open, fetchHop: async () => new Response("x".repeat(5000)) }, { ...base, request: { method: "GET", url: "https://a.atlassian.net/", headers: {}, body: null, auth: null } });
		expect(res.body.length).toBe(1000);
		expect(res.truncated).toBe(true);
	});

	test("every hop goes through the egress allowlist: resolved here, sent to the address that was checked", async () => {
		let port = 0;
		const upstream = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req) => (new URL(req.url).pathname === "/away" ? Response.redirect(`http://rebind.test:${port}/`, 302) : new Response(`hi ${req.headers.get("host")}`)) });
		port = upstream.port ?? 0;
		const resolve = async (host: string) => (host === "rebind.test" ? [{ address: "127.0.0.2", family: 4 }] : host.endsWith(".test") ? [{ address: "127.0.0.1", family: 4 }] : []);
		const get = (url: string, allow: string[], allowPrivate: boolean) => modsHttp({ open, resolve }, { ...base, allow, allowPrivate, sealedSecrets: {}, request: { method: "GET", url, headers: {}, body: null, auth: null } });
		try {
			// A listed name on a computer that allows private addresses, and an address listed as itself, go.
			expect((await get(`http://local.test:${upstream.port}/`, [`local.test:${upstream.port}`], true)).body).toBe(`hi local.test:${upstream.port}`);
			expect((await get(`http://127.0.0.1:${upstream.port}/`, [`127.0.0.1:${upstream.port}`], false)).status).toBe(200);
			// A listed name that resolves to loopback (DNS rebinding) does not, here or after a redirect (127.0.0.2 is not listed).
			await expect(get(`http://local.test:${upstream.port}/`, [`local.test:${upstream.port}`], false)).rejects.toThrow("resolves to a loopback address (127.0.0.1)");
			await expect(get(`http://127.0.0.1:${upstream.port}/away`, [`127.0.0.1:${upstream.port}`, `rebind.test:${upstream.port}`], false)).rejects.toThrow("Blocked: rebind.test");
			// An address must be listed as itself, in whatever form it is written.
			await expect(get(`http://2130706433:${upstream.port}/`, [`*.0.0.1:${upstream.port}`], true)).rejects.toThrow("is an address");
			await expect(get("http://169.254.169.254/latest/meta-data", ["meta.test"], true)).rejects.toThrow("Blocked");
		} finally {
			upstream.stop(true);
		}
	});
});
