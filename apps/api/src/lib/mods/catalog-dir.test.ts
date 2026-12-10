/**
 * Yard's own mods are read from a folder at runtime (`mods/`, or YARD_MODS_DIR). A build without that folder lost every
 * feature page and the whole Mods list without a word (#571 on useyard.app): these pin where the folder comes from in
 * each build and what happens when it is missing.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FEATURES } from "@yard/shared/mod";
import { byYardMods } from "./catalog.ts";

const repo = join(import.meta.dir, "../../../../..");
const read = (path: string) => readFileSync(join(repo, path), "utf8");

describe("Yard's own mods", () => {
	test("every feature's mod is there, without problems, with its page view", () => {
		const mods = [...byYardMods().values()];
		for (const feature of FEATURES) {
			const entry = mods.find((mod) => mod.checked.manifest?.feature === feature);
			expect(entry, `mod of ${feature}`).toBeDefined();
			expect(entry!.checked.problems).toEqual([]);
		}
		expect(mods.find((mod) => mod.id === "docs")!.checked.views.some(({ path }) => path === "views/page.json")).toBe(true);
	});

	test("a missing folder lists no mods and says so on stderr", () => {
		const script = `import { byYardMods } from "./catalog.ts"; console.log(byYardMods().size);`;
		const run = Bun.spawnSync(["bun", "-e", script], { cwd: import.meta.dir, env: { ...process.env, YARD_MODS_DIR: join(import.meta.dir, "no-such-mods-dir") } });
		expect(run.stdout.toString().trim()).toBe("0");
		expect(run.stderr.toString()).toContain("[mods] no Yard mods at");
	});

	test("every build ships the folder: the API image, and the compiled yard server", () => {
		expect(read("apps/api/Dockerfile")).toMatch(/^COPY mods mods$/m);
		expect(read(".dockerignore")).not.toMatch(/^\/?mods\/?$/m);
		expect(read("scripts/release/runner.ts")).toContain(`mods: filesUnder(join(root, "mods"))`);
		expect(read("apps/runner/src/cli/server.ts")).toContain("process.env.YARD_MODS_DIR ??= assets.modsDir");
	});
});
