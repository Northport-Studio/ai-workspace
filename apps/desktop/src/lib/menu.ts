/**
 * The app menu bar (O52): the native Tauri menu is built from `DESKTOP_MENU` (`@yard/shared/commands`, the web command
 * registry's ids), which the window sends to the shell (`set_menu` in src-tauri/src/main.rs). A click comes back as a
 * `yard-tray` event `{ kind: "menu", id }`, and `menuAction` says what the id does here:
 *
 *   page      a page of this window (Settings, Run)
 *   run-last  ⌘R: the project last run here, locally
 *   updates   Check for updates
 *   quit      ⌘Q (workspaces keep running)
 *   show      bring this window up
 *   web       open the web app at a path: in the browser, or in the optional "Yard" window when that is on (Q2)
 *   command   a web command (palette, panes, Ask): sent to the "Yard" window when it is open, else the web app opens
 *             at `fallback` in the browser
 */
import { DESKTOP_MENU, menuItemIds, type MenuGroup } from "@yard/shared/commands";
import type { DesktopState } from "@yard/shared/desktop";
import type { Page } from "./desktop.svelte.ts";

export type MenuAction =
	| { kind: "page"; page: Page }
	| { kind: "run-last" }
	| { kind: "updates" }
	| { kind: "quit" }
	| { kind: "show" }
	| { kind: "web"; url: string; window?: boolean }
	| { kind: "command"; id: string; fallback: string };

export interface MenuContext {
	/** The web app's origin, no trailing slash (`https://useyard.app`). */
	web: string;
	/** The org the person is in (the first of the account's); null before sign-in. */
	org: string | null;
}

/** The web app of the server in use (what its API says), else the hosted Yard's. */
export function webBase(s: DesktopState | null): string {
	const web = s?.server?.webUrl ?? (s?.account?.apiUrl ?? "https://api.useyard.app").replace(/\/\/api\./, "//");
	return web.replace(/\/+$/, "");
}

export function menuContext(s: DesktopState | null): MenuContext {
	return { web: webBase(s), org: s?.account?.orgs[0]?.slug ?? null };
}

/** The org-wide apps live at `/[org]/<app>`, the project apps at `/[org]/all/<app>` (all projects). */
const ORG_APPS = new Set(["inbox", "chat"]);
const PROJECT_APPS = new Set(["items", "docs", "files", "runs", "automations", "apps"]);

/** The web address of a `go.<app>` command, or null when the id is not one. */
export function goPath(id: string, org: string | null): string | null {
	const m = /^go\.([a-z]+)$/.exec(id);
	if (!m) return null;
	const app = m[1]!;
	if (!org) return "/app";
	if (app === "home") return `/${org}`;
	if (app === "settings") return `/${org}/settings`;
	if (ORG_APPS.has(app)) return `/${org}/${app}`;
	if (PROJECT_APPS.has(app)) return `/${org}/all/${app}`;
	return null;
}

/** What a menu id does in the desktop app; null for an id the menu does not carry. */
export function menuAction(id: string, ctx: MenuContext, menu: MenuGroup[] = DESKTOP_MENU): MenuAction | null {
	if (!menuItemIds(menu).includes(id)) return null;
	const home = ctx.org ? `/${ctx.org}` : "/app";
	switch (id) {
		case "yard.settings":
			return { kind: "page", page: "settings" };
		case "yard.updates":
			return { kind: "updates" };
		case "yard.quit":
			return { kind: "quit" };
		case "yard.window":
			return { kind: "show" };
		case "run.last":
			return { kind: "run-last" };
		case "run.page":
			return { kind: "page", page: "run" };
		case "window.web":
			return { kind: "web", url: `${ctx.web}${home}`, window: true };
		case "help.docs":
			return { kind: "web", url: `${ctx.web}/docs` };
		case "help.whatsNew":
			return { kind: "web", url: `${ctx.web}/#whats-new` };
		case "help.feedback":
			return { kind: "command", id: "feedback", fallback: `${ctx.web}${home}` };
	}
	const go = goPath(id, ctx.org);
	if (go) return { kind: "web", url: `${ctx.web}${go}` };
	return { kind: "command", id, fallback: `${ctx.web}${home}` };
}
