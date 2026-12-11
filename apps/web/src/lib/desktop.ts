/**
 * The web app inside Yard for desktop: the window's shell (apps/desktop/src-tauri) loads this origin in a webview and
 * answers a few commands, the bridge, to pages of this origin only (decision 029). In a browser none of this exists
 * and every function here says so: the app works as it always did.
 */

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

/** Tauri's IPC, which the shell injects into the window's pages. */
function bridge(): Invoke | null {
	if (typeof window === "undefined") return null;
	const g = window as unknown as { __TAURI_INTERNALS__?: { invoke?: Invoke } };
	return typeof g.__TAURI_INTERNALS__?.invoke === "function" ? g.__TAURI_INTERNALS__.invoke : null;
}

/** Whether this page runs in Yard for desktop's window. */
export const inDesktop = (): boolean => bridge() !== null;

/** What the shell says about the computer it runs on. Never a key or a token. */
export interface DesktopInfo {
	version: string;
	/** This computer's runner, once it is connected. */
	runnerId: string | null;
	apiOrigin: string;
	/** The runner's loopback listener (`http://127.0.0.1:<port>`), when it runs one. */
	localDirect: string | null;
}

let info: Promise<DesktopInfo | null> | null = null;

/** The shell's `desktop_info`; null in a browser, or when the shell refuses (another origin). Asked once, then kept. */
export function desktopInfo(refresh = false): Promise<DesktopInfo | null> {
	const call = bridge();
	if (!call) return Promise.resolve(null);
	if (!info || refresh) info = call("desktop_info").then((v) => (v as DesktopInfo) ?? null, () => null);
	return info;
}

/**
 * Starts connecting this computer (Get started's Computer step in the window): the shell runs `yard connect` and gives
 * back only its code, which the person approves on `/connect`. The computer is connected only after they say yes in
 * the window's own screen. Never a token.
 */
export async function connectStart(): Promise<{ code: string; expiresAt: string } | { error: string }> {
	const call = bridge();
	if (!call) return { error: "This only works in Yard for desktop." };
	return call("connect_start").then(
		(v) => {
			const c = v as { code?: unknown; expiresAt?: unknown } | null;
			return typeof c?.code === "string" && typeof c.expiresAt === "string" ? { code: c.code, expiresAt: c.expiresAt } : { error: "This computer could not start connecting." };
		},
		(err: unknown) => ({ error: typeof err === "string" ? err : err instanceof Error ? err.message : "This computer could not start connecting." }),
	);
}

/** Sends the window to one of this computer's screens (the rail's "This computer"). */
export async function openRunnerScreen(screen: "overview" | "workspaces" | "control" | "activity" | "logs" | "settings"): Promise<boolean> {
	const call = bridge();
	if (!call) return false;
	return call("open_runner_screen", { screen }).then(() => true, () => false);
}

/**
 * Passkeys in the desktop window work only where the engine offers them to an app: WebView2 on Windows does (Windows
 * Hello); WebKitGTK on Linux has no WebAuthn, and WKWebView on macOS needs the app's associated-domains entitlement,
 * which Yard for desktop does not have yet (decision 029). There the passkey buttons are hidden.
 */
export function desktopBlocksPasskeys(agent = typeof navigator === "undefined" ? "" : navigator.userAgent): boolean {
	return inDesktop() && !/Windows/i.test(agent);
}
