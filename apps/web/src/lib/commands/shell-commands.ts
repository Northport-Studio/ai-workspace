/**
 * The shell's own commands of the keymap (`defaults.ts`) that no page provides: Toggle sidebar (`⌘\`), New in this
 * app (`C`, `⌘N`) and the rail's apps one to nine (`⌘1`–`⌘9`, in the desktop app; a browser keeps those keys for its
 * tabs). Provided by the org's layout while an organization is open.
 */
import { ALL, type Place, type Scope } from "#lib/shell/places.ts";

/** Where "New in this app" goes: the app's own new page when it has one, a new item everywhere else. */
export function newHereHref(app: string | null, scope: Scope, org: string): string {
	if (app === "docs" && scope !== ALL) return `/${org}/${scope}/docs?new=1`;
	if (app === "automations") return `/${org}/${scope}/automations?new=1`;
	return `/${org}/${scope}/items?new=1`;
}

export interface ShellCommandHost {
	provide(id: string, run: () => void): () => void;
}

export interface ShellCommandDeps {
	org: string;
	/** The app on screen (`shell.app`) and the scope links are made for (`shell.linkScope`). */
	app: () => string | null;
	scope: () => Scope;
	/** The rail's apps, in order (`shell.rail`), and where one goes (`shell.hrefOf`). */
	rail: () => readonly Place[];
	hrefOf: (app: string) => string;
	toggleSidebar: () => void;
	goto: (href: string) => void;
}

/** Provides the commands; the returned function takes them back. */
export function provideShellCommands(host: ShellCommandHost, deps: ShellCommandDeps): () => void {
	const offs = [
		host.provide("sidebar.toggle", () => deps.toggleSidebar()),
		host.provide("compose", () => deps.goto(newHereHref(deps.app(), deps.scope(), deps.org))),
		...Array.from({ length: 9 }, (_, i) =>
			host.provide(`rail.${i + 1}`, () => {
				const place = deps.rail()[i];
				if (place) deps.goto(deps.hrefOf(place.id));
			}),
		),
	];
	return () => offs.forEach((off) => off());
}
