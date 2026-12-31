// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { PLACES } from "#lib/shell/places.ts";
import { DEFAULT_COMMANDS } from "./defaults.ts";
import { CommandRegistry } from "./registry.svelte.ts";
import { newHereHref, provideShellCommands } from "./shell-commands.ts";

function setup(app: string | null = "items", scope = "ACME") {
	const registry = new CommandRegistry({ defaults: DEFAULT_COMMANDS, mac: true });
	const went: string[] = [];
	let toggled = 0;
	const off = provideShellCommands(registry, {
		org: "acme",
		app: () => app,
		scope: () => scope,
		rail: () => PLACES.filter((p) => p.id !== "inbox"),
		hrefOf: (id) => `/acme/${scope}/${id}`,
		toggleSidebar: () => toggled++,
		goto: (href) => went.push(href),
	});
	return { registry, went, toggled: () => toggled, off };
}

describe("the shell's commands", () => {
	test("Toggle sidebar has a handler", () => {
		const { registry, toggled } = setup();
		expect(registry.run("sidebar.toggle")).toBe(true);
		expect(toggled()).toBe(1);
	});

	test("New in this app goes to the app's own new page, else a new item; ⌘N and C both name it", () => {
		expect(newHereHref("docs", "ACME", "acme")).toBe("/acme/ACME/docs?new=1");
		expect(newHereHref("docs", "all", "acme")).toBe("/acme/all/items?new=1");
		expect(newHereHref("automations", "all", "acme")).toBe("/acme/all/automations?new=1");
		expect(newHereHref("runs", "ACME", "acme")).toBe("/acme/ACME/items?new=1");
		const { registry, went } = setup("docs");
		expect(registry.get("compose")?.keys).toEqual(["C", "Mod+N"]);
		expect(registry.run("compose")).toBe(true);
		expect(went).toEqual(["/acme/ACME/docs?new=1"]);
	});

	test("⌘1–⌘9 go to the rail's apps in order, in the desktop app", () => {
		const { registry, went } = setup();
		expect(registry.run("rail.1")).toBe(false);
		const leave = registry.enter("desktop");
		expect(registry.run("rail.1")).toBe(true);
		expect(registry.run("rail.2")).toBe(true);
		leave();
		expect(went).toEqual(["/acme/ACME/home", "/acme/ACME/chat"]);
	});

	test("taking them back leaves the keys passing through", () => {
		const { registry, off } = setup();
		off();
		expect(registry.available("sidebar.toggle")).toBe(false);
		expect(registry.available("compose")).toBe(false);
	});

	test("no two commands of the table share a key within one context (a canvas's ⌘Z is the canvas's)", () => {
		const seen = new Map<string, string>();
		for (const c of DEFAULT_COMMANDS)
			for (const k of c.keys ?? []) {
				const at = `${c.when ?? ""}|${k}`;
				expect(seen.get(at) ?? c.id).toBe(c.id);
				seen.set(at, c.id);
			}
	});
});
