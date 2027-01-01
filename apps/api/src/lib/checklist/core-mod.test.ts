import { describe, expect, test } from "bun:test";
import { checkModFiles, modSurfaces } from "@yard/shared/mod";
import { CHECKLIST_FILES, CHECKLIST_ID } from "./core-mod.ts";

const parse = (_path: string, text: string) => Bun.YAML.parse(text);

// Was the `checklist` mod's test in packages/shared (mods/checklist); the files are core now (spec D5) and live here.
describe("the core checklist", () => {
	test("has its kind, actions, view, steps and rules, and checks clean", () => {
		const checked = checkModFiles(CHECKLIST_FILES, parse, CHECKLIST_ID);
		expect(checked.problems).toEqual([]);
		expect(Object.keys(checked.manifest?.entities ?? {})).toEqual(["checklist.item"]);
		expect(checked.views.map((v) => v.view.id)).toEqual(["checklist"]);
		expect(checked.steps["actions/add.yaml"]?.[0]?.type).toBe("create");
		expect(checked.rules).toContain("checklist.toggle");
		expect(modSurfaces(checked)).toEqual(["agent.rules", "agent.tools", "doc.block", "item.tab", "sidebar.section"]);
	});
});
