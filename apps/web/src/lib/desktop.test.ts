// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { afterEach, describe, expect, test } from "bun:test";
import { connectStart, desktopBlocksPasskeys, desktopInfo, inDesktop, openRunnerScreen } from "./desktop.ts";

const g = globalThis as unknown as { window?: unknown; __TAURI_INTERNALS__?: unknown };

function shell(answer: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>) {
	g.window = g;
	g.__TAURI_INTERNALS__ = { invoke: answer };
}

afterEach(() => {
	delete g.__TAURI_INTERNALS__;
	delete g.window;
});

describe("in a browser", () => {
	test("there is no desktop and nothing to ask", async () => {
		expect(inDesktop()).toBe(false);
		expect(await desktopInfo(true)).toBeNull();
		expect(await openRunnerScreen("logs")).toBe(false);
		expect(desktopBlocksPasskeys("Mozilla/5.0 (Macintosh)")).toBe(false);
	});
});

describe("in Yard for desktop", () => {
	test("desktop_info comes from the shell", async () => {
		const info = { version: "1.2.0", runnerId: "run_1", apiOrigin: "https://api.example.com", localDirect: null };
		shell(async (cmd) => (cmd === "desktop_info" ? info : null));
		expect(inDesktop()).toBe(true);
		expect(await desktopInfo(true)).toEqual(info);
	});

	test("a refused call reads as no answer", async () => {
		shell(async () => {
			throw new Error("not allowed");
		});
		expect(await desktopInfo(true)).toBeNull();
		expect(await openRunnerScreen("overview")).toBe(false);
	});

	test("open_runner_screen names the screen", async () => {
		const calls: unknown[] = [];
		shell(async (cmd, args) => calls.push([cmd, args]));
		expect(await openRunnerScreen("workspaces")).toBe(true);
		expect(calls).toEqual([["open_runner_screen", { screen: "workspaces" }]]);
	});

	test("connect_start hands over the code only, and a refusal reads as an error to show", async () => {
		shell(async (cmd) => (cmd === "connect_start" ? { code: "HQ4M-7TZC", expiresAt: "2026-12-11T15:00:00Z", deviceToken: "never" } : null));
		expect(await connectStart()).toEqual({ code: "HQ4M-7TZC", expiresAt: "2026-12-11T15:00:00Z" });
		shell(async () => {
			throw "Already connecting this computer";
		});
		expect(await connectStart()).toEqual({ error: "Already connecting this computer" });
	});

	test("passkeys are hidden except on Windows", () => {
		shell(async () => null);
		expect(desktopBlocksPasskeys("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15")).toBe(true);
		expect(desktopBlocksPasskeys("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15")).toBe(true);
		expect(desktopBlocksPasskeys("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/131.0")).toBe(false);
	});
});
