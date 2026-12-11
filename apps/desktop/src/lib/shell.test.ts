// @ts-expect-error The desktop app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { DesktopState } from "@yard/shared/desktop";
import { apiOrigin, desktopInfo, inShell, invoke, isScreen, webOrigin } from "./shell.ts";

const state = (over: Partial<DesktopState>): DesktopState => ({ account: null, server: null, runner: null, ...over }) as DesktopState;
const server = (apiUrl: string, webUrl: string | null) => ({ kind: "custom", apiUrl, webUrl, reachable: true }) as DesktopState["server"];

describe("the web app the window shows", () => {
	test("the hosted Yard by default", () => {
		expect(webOrigin(null)).toBe("https://useyard.app");
		expect(apiOrigin(null)).toBe("https://api.useyard.app");
	});
	test("what the server's API says its web app is", () => {
		expect(webOrigin(state({ server: server("https://yard-api.example.com", "https://yard.example.com/app") }))).toBe("https://yard.example.com");
	});
	test("api.<host> → <host> when the server does not say", () => {
		expect(webOrigin(state({ server: server("https://api.example.com", null) }))).toBe("https://example.com");
	});
	test("none for a server whose web app is unknown: the window keeps today's flow", () => {
		expect(webOrigin(state({ server: server("https://yard-api.example.com", null) }))).toBeNull();
	});
	test("the account's API wins over the server chosen", () => {
		const s = state({ server: server("https://api.useyard.app", null), account: { apiUrl: "https://api.example.com", user: { id: "u", name: "A", email: "a@example.com" }, orgs: [] } });
		expect(apiOrigin(s)).toBe("https://api.example.com");
	});
});

describe("desktop_info", () => {
	test("the runner, the API and the local direct address; nothing else", () => {
		const s = state({ runner: { runnerId: "run_1" } as DesktopState["runner"], localDirect: "http://127.0.0.1:41234" });
		expect(desktopInfo(s)).toEqual({ runnerId: "run_1", apiOrigin: "https://api.useyard.app", localDirect: "http://127.0.0.1:41234" });
		expect(desktopInfo(null)).toEqual({ runnerId: null, apiOrigin: "https://api.useyard.app", localDirect: null });
	});
});

test("screens the shell may switch to", () => {
	expect(isScreen("logs")).toBe(true);
	expect(isScreen("yard")).toBe(true);
	expect(isScreen("x")).toBe(false);
	expect(isScreen(1)).toBe(false);
});

test("outside the shell every call does nothing", async () => {
	expect(inShell()).toBe(false);
	expect(await invoke("web_show", {})).toBeUndefined();
});
