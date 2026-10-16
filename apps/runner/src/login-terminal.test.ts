import { afterAll, beforeAll, expect, test } from "bun:test";
import type { AgentAccount, AgentLoginState } from "@yard/shared/contract";
import type { TestRunner } from "./testing/harness.ts";
import { bootStack, ORIGIN, type Person, type TestStack, until } from "./testing/stack.ts";

let stack: TestStack;
let alex: Person;
let mallory: Person;
let runner: { runnerId: string; test: TestRunner };

beforeAll(async () => {
	stack = await bootStack({ YARD_ENABLE_FAKE_AGENT: "1" });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	mallory = await stack.signUp("mallory@elsewhere.dev");
	await mallory.json("/v1/orgs", { json: { name: "Elsewhere" } });
	runner = await stack.startRunner(alex, orgId);
});
afterAll(async () => {
	await stack.stop();
});

test("a sign-in's CLI opens as a terminal for its person: typing in it takes over, and the sign-in still saves the account", async () => {
	const account = await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake" } });
	const phase = async () => (await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`)).phase;
	// Nothing runs yet: there is no terminal to open.
	expect((await alex.request(`/v1/agent-accounts/${account.id}/login/terminal`, { method: "POST" })).status).toBe(409);

	await alex.json(`/v1/agent-accounts/${account.id}/login`, { json: {} });
	await until(async () => (await phase()) === "awaiting_code", 10_000, "the sign-in URL");

	// Someone else's sign-in does not exist for them.
	expect((await mallory.request(`/v1/agent-accounts/${account.id}/login/terminal`, { method: "POST" })).status).toBe(404);
	const { terminalId } = await alex.json<{ terminalId: string }>(`/v1/agent-accounts/${account.id}/login/terminal`, { method: "POST" });
	expect(terminalId).toStartWith("trm_");
	// The same terminal for the whole attempt.
	expect((await alex.json<{ terminalId: string }>(`/v1/agent-accounts/${account.id}/login/terminal`, { method: "POST" })).terminalId).toBe(terminalId);

	const url = `${stack.url.replace("http", "ws")}/ws/terminals/${terminalId}?cols=100&rows=30`;
	// The sign-in sandbox is no workspace: another person cannot attach, even by its id.
	const denied = new WebSocket(url, { headers: { cookie: mallory.cookie, origin: ORIGIN } } as never);
	let deniedOpen = false;
	denied.addEventListener("open", () => (deniedOpen = true));

	const ws = new WebSocket(url, { headers: { cookie: alex.cookie, origin: ORIGIN } } as never);
	let output = "";
	const system: string[] = [];
	let closed = false;
	ws.addEventListener("message", (e) => {
		const chunk = JSON.parse(String(e.data)) as { type: string; data?: string; message?: string };
		if (chunk.type === "output" && chunk.data) output += Buffer.from(chunk.data, "base64").toString("utf8");
		if (chunk.type === "system" && chunk.message) system.push(chunk.message);
	});
	ws.addEventListener("close", () => (closed = true));
	await until(() => ws.readyState === WebSocket.OPEN, 10_000, "the terminal socket");
	// What the CLI printed before anyone attached is replayed.
	await until(() => output.includes("https://claude.ai/oauth/authorize"), 5000, "the replayed sign-in screen");
	const logins = runner.test.runner.logins;
	expect(logins.list()).toEqual([{ loginId: expect.any(String), manual: false }]);
	const loginId = logins.list()[0]!.loginId;
	expect(runner.test.runner.ptys.get(`login-${loginId}`)).toBeDefined();

	// The person types the code into the CLI themselves, a key at a time, instead of pasting it into Yard.
	for (const key of ["l", "e", "t", "x", "\x7f", "m", "e", "i", "n"]) ws.send(JSON.stringify({ type: "input", data: key }));
	await until(() => output.includes("letx\b \bmein"), 5000, "the typed keys drawn by the CLI");
	expect(logins.list()[0]?.manual).toBe(true);
	ws.send(JSON.stringify({ type: "input", data: "\r" }));

	// The driver still watches for the credentials: the account is saved as with a pasted code.
	await until(async () => (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts[0]?.status === "active", 10_000, "the account signed in");
	expect(await phase()).toBe("authorized");
	expect(output).toContain("Login successful");
	// The attempt is over: its terminal goes with it, on the runner and in the API.
	await until(() => closed, 5000, "the terminal to close");
	expect(system).toContain("The sign-in ended.");
	await until(() => logins.size === 0, 5000, "the attempt to end");
	expect(runner.test.runner.ptys.get(`login-${loginId}`)).toBeUndefined();
	expect((await alex.request(`/v1/agent-accounts/${account.id}/login/terminal`, { method: "POST" })).status).toBe(409);
	expect((await new Promise<number>((resolve) => {
		const again = new WebSocket(url, { headers: { cookie: alex.cookie, origin: ORIGIN } } as never);
		again.addEventListener("open", () => resolve(1));
		again.addEventListener("error", () => resolve(0));
		again.addEventListener("close", () => resolve(0));
	}))).toBe(0);
	expect(deniedOpen).toBe(false);
}, 60_000);
