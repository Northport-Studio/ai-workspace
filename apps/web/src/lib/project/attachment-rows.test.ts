// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { expect, test } from "bun:test";
import { attachmentRows } from "./attachment-rows.ts";

const file = (over: object) => ({ id: "a1", name: "limits.md", size: 1, attachedBy: null, attachedAt: "", path: ".yard/attachments/x-limits.md", keptAs: "live", pinnedRef: null, originPath: "docs/limits.md", originVersion: "1", addedBecause: null, ...over }) as never;
const since = (over: object) => ({ runnerOnline: true, since: [{ id: "a1", changed: false, localEdits: false, originMissing: false, ...over }] });

test("what was given sits under what brought it, as a copy", () => {
	const rows = attachmentRows({ context: [{ key: "doc:d1", kind: "Doc", title: "Plan", files: ["docs/plan.md"] }, { key: "file:uploads/a.png", kind: "File", title: "a.png", via: "doc:d1", files: ["uploads/a.png"] }], files: [], since: null, links: [] });
	expect(rows.map((row) => [row.label, row.depth, row.keptAs])).toEqual([["Plan", 0, "Copy"], ["a.png", 1, "Copy"]]);
});

test("Since then says what the origin did, and only then offers Update", () => {
	const row = (over: object, kept: object = {}) => attachmentRows({ context: [], files: [file(kept)], since: since(over), links: [] })[0]!;
	expect(row({})).toMatchObject({ since: "Same" });
	expect(row({}).update).toBeUndefined();
	expect(row({ changed: true })).toMatchObject({ since: "Changed", update: true });
	expect(row({ localEdits: true })).toMatchObject({ since: "Edited here" });
	expect(row({ originMissing: true })).toMatchObject({ since: "Origin gone" });
	expect(row({}, { keptAs: "commit", pinnedRef: "914eb38aa", originPath: null })).toMatchObject({ keptAs: "At 914eb38" });
});

test("a linked project says how it stands", () => {
	const rows = attachmentRows({ context: [], files: [], since: null, links: [{ item: { kind: "project", id: "c1" }, title: "Spike", closed: "Closed" }] });
	expect(rows[0]).toMatchObject({ keptAs: "Link", since: "Closed" });
});
