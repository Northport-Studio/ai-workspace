/**
 * The window's calls to the Tauri shell (apps/desktop/src-tauri/src/main.rs), and what it tells the shell about the web
 * app: which origin it loads, where it goes in the window, and what the web app may know (`desktop_info`). Outside the
 * shell (a browser on `yard desktop`'s address, the tests) every call does nothing.
 */
import type { DesktopState } from "@yard/shared/desktop";

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

/** Tauri's IPC, injected into every page of the window. `__TAURI__` only exists with `withGlobalTauri`. */
function invoker(): Invoke | null {
	const g = globalThis as { __TAURI__?: { core?: { invoke?: Invoke } }; __TAURI_INTERNALS__?: { invoke?: Invoke } };
	return g.__TAURI__?.core?.invoke ?? g.__TAURI_INTERNALS__?.invoke ?? null;
}

/** Whether the window runs in the shell (the rail and the web app only make sense there). */
export const inShell = (): boolean => invoker() !== null;

export function invoke(cmd: string, args: Record<string, unknown> = {}): Promise<unknown> {
	const call = invoker();
	return call ? call(cmd, args).catch(() => undefined) : Promise.resolve(undefined);
}

/** The API in use: the account's, else the server chosen, else the hosted Yard. */
export function apiOrigin(s: DesktopState | null): string {
	const api = s?.account?.apiUrl ?? s?.server?.apiUrl ?? "https://api.useyard.app";
	try {
		return new URL(api).origin;
	} catch {
		return "https://api.useyard.app";
	}
}

/**
 * The web app the window shows: what the server's API says (`/health`'s `webUrl`), else the API's address without
 * `api.` for the hosted Yard. A server that is neither (a self-hosted API on its own name that does not say its web
 * app) has none: the window then keeps today's flow, the browser.
 */
export function webOrigin(s: DesktopState | null): string | null {
	const told = s?.server?.webUrl;
	if (told) {
		try {
			return new URL(told).origin;
		} catch {
			return null;
		}
	}
	const api = apiOrigin(s);
	if (!/\/\/api\./.test(api)) return null;
	return api.replace(/\/\/api\./, "//");
}

/** What `desktop_info` answers the web app: never the window's key or a token. */
export function desktopInfo(s: DesktopState | null): { runnerId: string | null; apiOrigin: string; localDirect: string | null } {
	return { runnerId: s?.runner?.runnerId ?? null, apiOrigin: apiOrigin(s), localDirect: s?.localDirect ?? null };
}

/** The pages the shell may switch to (the tray, the web app's `open_runner_screen`). */
export const SCREENS = ["yard", "computer", "workspaces", "control", "activity", "logs", "settings"] as const;
export type Screen = (typeof SCREENS)[number];
export const isScreen = (v: unknown): v is Screen => typeof v === "string" && (SCREENS as readonly string[]).includes(v);
