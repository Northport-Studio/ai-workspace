// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { WorkspaceRunners } from "#lib/runners/workspace-runners.svelte.ts";
import { HOME_MACHINE, MachineChoice, machinesOf } from "./machine-choice.svelte.ts";

const runner = (id: string, name: string, online = true) => ({ id, name, kind: "org", online, state: "ok", missing: [] }) as unknown as WorkspaceRunners["candidates"][number];
const allowance = (r: ReturnType<typeof runner>, containerId: string | null = null) => ({ runner: r, containerId, containerTitle: null, source: "settings", addedBy: null, createdAt: "" }) as WorkspaceRunners["allowed"][number];

describe("Runs on", () => {
	test("the workspace's machine first, then the ones added for every project, once each", () => {
		const home = runner("run_home", "northport-01");
		const mac = runner("run_mac", "studio-mac", false);
		const data = { home, allowed: [allowance(mac), allowance(runner("run_lent", "lent"), "ctr_1"), allowance(mac), allowance(home)], candidates: [], canEdit: true } as unknown as WorkspaceRunners;
		expect(machinesOf(data)).toEqual([
			{ id: null, name: HOME_MACHINE, online: true },
			{ id: "run_mac", name: "studio-mac", online: false },
		]);
		expect(machinesOf(null)).toEqual([{ id: null, name: HOME_MACHINE, online: true }]);
	});

	test("the project is made with the machine picked; the workspace's own sends nothing", () => {
		const choice = new MachineChoice(() => null);
		expect([choice.label, choice.body]).toEqual([HOME_MACHINE, {}]);
		choice.runners.data = { home: null, allowed: [allowance(runner("run_mac", "studio-mac"))], candidates: [], canEdit: false } as unknown as WorkspaceRunners;
		choice.pick("run_mac");
		expect([choice.label, choice.body, choice.anchor]).toEqual(["studio-mac", { runnerId: "run_mac" }, null]);
	});
});
