/**
 * Yard's own add-ons are read from a folder at runtime (`mods/`, or YARD_MODS_DIR). A build without that folder lost
 * the whole Mods list without a word (#571 on useyard.app): these pin where the folder comes from in each build and
 * what happens when it is missing. Yard's features are core (D5): only the checklist's actions and view ride the
 * catalog, from code, so they are there with or without the folder.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_FEATURE_MODS, STAY_MODS } from "@yard/shared/mod";
import { byYardMods } from "./catalog.ts";

const repo = join(import.meta.dir, "../../../../..");
const read = (path: string) => readFileSync(join(repo, path), "utf8");

describe("Yard's own mods", () => {
	test("every add-on Yard makes is there without problems; the checklist is core, with its view", () => {
		const mods = byYardMods();
		for (const id of STAY_MODS) expect(mods.get(id)?.checked.problems, id).toEqual([]);
		for (const id of CORE_FEATURE_MODS) if (id !== "checklist") expect(mods.has(id), id).toBe(false);
		const checklist = mods.get("checklist")!;
		expect(checklist.checked.problems).toEqual([]);
		expect(checklist.checked.views.some(({ path }) => path === "views/checklist.yaml")).toBe(true);
	});

	test("a missing folder lists only the core checklist and says so on stderr", () => {
		const script = `import { byYardMods } from "./catalog.ts"; console.log([...byYardMods().keys()].join(","));`;
		const run = Bun.spawnSync(["bun", "-e", script], { cwd: import.meta.dir, env: { ...process.env, YARD_MODS_DIR: join(import.meta.dir, "no-such-mods-dir") } });
		expect(run.stdout.toString().trim()).toBe("checklist");
		expect(run.stderr.toString()).toContain("[mods] no Yard mods at");
	});

	test("every build ships the folder: the API image, and the compiled yard server", () => {
		expect(read("apps/api/Dockerfile")).toMatch(/^COPY mods mods$/m);
		expect(read(".dockerignore")).not.toMatch(/^\/?mods\/?$/m);
		expect(read("scripts/release/runner.ts")).toContain(`mods: filesUnder(join(root, "mods"))`);
		expect(read("apps/runner/src/cli/server.ts")).toContain("process.env.YARD_MODS_DIR ??= assets.modsDir");
	});
});
