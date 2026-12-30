// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { expect, test } from "bun:test";
import { CodeBottom } from "./bottom.svelte.ts";

test("the bottom panel opens on a tab, toggles and reads the machine and the agent's run", async () => {
	const asked: string[] = [];
	const bottom = new CodeBottom({ machine: async () => "studio-mac", agentRun: async (org, project) => (asked.push(`${org}/${project}`), { id: "run_1", number: 1201, title: "Fix tests" }) });
	expect(bottom.open).toBe(false);
	bottom.toggle();
	expect([bottom.open, bottom.tab]).toEqual([true, "terminal"]);
	bottom.toggle();
	expect(bottom.open).toBe(false);
	bottom.show("problems");
	bottom.resize(5000);
	expect(bottom.height).toBe(800);
	await bottom.load("ws_1", "org_1", false);
	expect([bottom.machine, bottom.run, asked]).toEqual(["studio-mac", null, []]);
	await bottom.load("ws_1", "org_1", true);
	expect(bottom.run?.number).toBe(1201);
});
