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
});
