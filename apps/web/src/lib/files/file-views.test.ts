// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { run } from "@yard/shared/view";
import { checkModFiles } from "@yard/shared/mod";
import { ViewRegistry } from "#lib/views/registry.svelte.ts";
import { fileSlotContext } from "./file-views.ts";
import { toRow } from "./listing.ts";

/* W10 gaps step 4: the `files.view` slot in Files, exercised end to end by the Feedback mod's file view. */

const MOD = fileURLToPath(new URL("../../../../../mods/feedback", import.meta.url));
const read = (path: string) => readFileSync(join(MOD, path), "utf8");
const parse = (_path: string, text: string) => JSON.parse(text);

describe("the files.view slot", () => {
	const row = toRow({ path: "site/index.html", name: "index.html", dir: false, size: 120, mtimeMs: 0 } as never);

	test("the inspector's entry is the slot's entity, with its project", () => {
		const ctx = fileSlotContext(row, "ws1");
		expect(ctx).toEqual({ entity: { kind: "file", path: "site/index.html", name: "index.html", dir: false, type: "HTML", bundle: false }, project: "ws1" });
		expect(fileSlotContext(null, "ws1")).toBeNull();
		expect(fileSlotContext(row, null)).toBeNull();
	});

	test("Feedback declares a file view that checks and fits the slot", () => {
		const manifest = JSON.parse(read("mod.json")) as { views: string[] };
		expect(manifest.views).toContain("views/file.json");
		const files = Object.fromEntries(["mod.json", ...manifest.views].map((p) => [p, read(p)]));
		const checked = checkModFiles(files, parse, "feedback", { shipped: true });
		expect(checked.problems.filter((p) => p.path.startsWith("views/file.json"))).toEqual([]);

		const registry = new ViewRegistry();
		registry.register("feedback", JSON.parse(read("views/file.json")));
		const [entry] = registry.forSlot("files.view");
		expect(entry?.key).toBe("feedback/file");
		expect(registry.forSlot("entity.hover")).toEqual([]);

		// It draws for a file in Files (the entity the host passes), not for anything else.
		const when = (entry!.view.body[0] as { when?: string }).when!;
		expect(run(when, { $entity: fileSlotContext(row, "ws1")!.entity })).toBe(true);
		expect(run(when, { $entity: { kind: "feedback" } })).toBe(false);
	});
});
