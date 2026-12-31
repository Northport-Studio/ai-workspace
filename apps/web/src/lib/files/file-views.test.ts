// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { run } from "@yard/shared/view";
import { syncFeedbackFileView } from "#lib/feedback/file-view.ts";
import { ViewRegistry } from "#lib/views/registry.svelte.ts";
import { fileSlotContext } from "./file-views.ts";
import { toRow } from "./listing.ts";

/* W10 gaps step 4: the `files.view` slot in Files, exercised end to end by Feedback's file view (core since D5). */

describe("the files.view slot", () => {
	const row = toRow({ path: "site/index.html", name: "index.html", dir: false, size: 120, mtimeMs: 0 } as never);

	test("the inspector's entry is the slot's entity, with its project", () => {
		const ctx = fileSlotContext(row, "ws1");
		expect(ctx).toEqual({ entity: { kind: "file", path: "site/index.html", name: "index.html", dir: false, type: "HTML", bundle: false }, project: "ws1" });
		expect(fileSlotContext(null, "ws1")).toBeNull();
		expect(fileSlotContext(row, null)).toBeNull();
	});

	test("Feedback's file view checks, fits the slot, and goes while Feedback is off", () => {
		const registry = new ViewRegistry();
		// `register` checks the view: a broken one throws.
		syncFeedbackFileView(true, registry);
		const [entry] = registry.forSlot("files.view");
		expect(entry?.key).toBe("feedback/file");
		// Core: the slot keeps its picks in the browser, not in a Feedback mod's cache (`/mods/feedback/kv`, a 404).
		expect(entry?.core).toBe(true);
		expect(registry.forSlot("entity.hover")).toEqual([]);

		// It draws for a file in Files (the entity the host passes), not for anything else.
		const when = (entry!.view.body[0] as { when?: string }).when!;
		expect(run(when, { $entity: fileSlotContext(row, "ws1")!.entity })).toBe(true);
		expect(run(when, { $entity: { kind: "feedback" } })).toBe(false);

		syncFeedbackFileView(false, registry);
		expect(registry.forSlot("files.view")).toEqual([]);
	});
});
