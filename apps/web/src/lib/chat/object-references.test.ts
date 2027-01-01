// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { renderMarkdown } from "./markdown.ts";
import { referenceChipOf } from "./message-mentions.ts";
import { exampleMentions, objectReferenceChip, readObjectReference, type ObjectChipPlace } from "./object-references.ts";

const place: ObjectChipPlace = { org: "acme", scope: "SHED", fileHref: (path) => `/acme/SHED/files/${path}` };

describe("readObjectReference", () => {
	test("reads the object kinds a # pick writes, with their label", () => {
		expect(readObjectReference("[[item:SHED-41]](Fix the door) and more")).toEqual({ ref: { kind: "item", target: "SHED-41", title: "Fix the door" }, length: 30 });
		expect(readObjectReference("[[run:run_abc]](Run \\(4\\))")?.ref).toEqual({ kind: "run", target: "run_abc", title: "Run (4)" });
		expect(readObjectReference("[[example:ex_1]]()")?.ref).toEqual({ kind: "example", target: "ex_1", title: "" });
	});

	test("reads a doc by its registry id; leaves unknown kinds and broken ones alone", () => {
		expect(readObjectReference("[[doc:d1]](Plan)")?.ref).toEqual({ kind: "doc", target: "d1", title: "Plan" });
		expect(readObjectReference("[[widget:w1]](W)")).toBeNull();
		expect(readObjectReference("[[run:run_abc]] no label")).toBeNull();
		expect(readObjectReference("[[run:run abc]](x)")).toBeNull();
	});
});

describe("objectReferenceChip", () => {
	test("an item, a run, an app and an example open where they live; the key is what the hover reads", () => {
		expect(objectReferenceChip({ kind: "item", target: "SHED-41", title: "Fix the door" }, place)).toEqual({ key: "item:SHED-41", kind: "item", kindLabel: "Item", icon: "circle-dot", label: "Fix the door", href: "/acme/SHED/items/SHED-41" });
		expect(objectReferenceChip({ kind: "run", target: "run_abc", title: "" }, place)).toMatchObject({ key: "run:run_abc", kindLabel: "Run", icon: "activity", label: "run_abc", href: "/acme/SHED/runs/run_abc" });
		expect(objectReferenceChip({ kind: "app", target: "app_1", title: "Shed site" }, place)).toMatchObject({ key: "app:app_1", icon: "app-window", href: "/acme/SHED/apps/app_1" });
		expect(objectReferenceChip({ kind: "example", target: "ex_1", title: "Teapot" }, place)).toMatchObject({ key: "example:ex_1", kindLabel: "Research example", icon: "box", href: "/acme/SHED/docs/research/examples/ex_1" });
	});

	test("an item of another project goes to its own project when the place has none", () => {
		expect(objectReferenceChip({ kind: "item", target: "NORTH-2", title: "" }, { org: "acme" }).href).toBe("/acme/NORTH/items/NORTH-2");
	});

	test("a file opens as the conversation opens files", () => {
		expect(objectReferenceChip({ kind: "file", target: "src/door.ts", title: "door.ts" }, place)).toMatchObject({ key: "file:src/door.ts", mono: true, file: true, href: "/acme/SHED/files/src/door.ts" });
	});
});

describe("referenceChipOf with a place", () => {
	test("a doc gets its page, a research resolves, an object has its key; items still resolve through objectChip", () => {
		expect(referenceChipOf({ kind: "doc", target: "doc_1", title: "Plan" }, { place })).toMatchObject({ key: "doc:doc_1", label: "Plan", href: "/acme/SHED/docs/doc_1" });
		expect(referenceChipOf({ kind: "research", target: "res_1", title: "Sign-in" }, { place })).toMatchObject({ key: "research:res_1", icon: "search", href: "/acme/SHED/docs/res_1" });
		expect(referenceChipOf({ kind: "research", target: "res_1", title: "Sign-in" }, {})).toBeNull();
		expect(referenceChipOf({ kind: "object", target: "obj_9", title: "Door" }, {})).toMatchObject({ key: "object:obj_9", label: "Door" });
	});
});

describe("renderMarkdown", () => {
	const objectChip = (ref: Parameters<typeof objectReferenceChip>[0]) => objectReferenceChip(ref, place);
	const referenceChip = (ref: Parameters<typeof referenceChipOf>[0]) => referenceChipOf(ref, { place, fileHref: place.fileHref });

	test("item, run, file, doc and example references read as chips", () => {
		const html = renderMarkdown("See [[item:SHED-41]](Fix the door), [[run:run_abc]](Run 4), [[file:src/door.ts]](door.ts), [[doc:doc_abc123]](Plan), [[doc:d1]](Notes) and [[example:ex_1]](Teapot).", { objectChip, referenceChip });
		for (const key of ["item:SHED-41", "run:run_abc", "file:src/door.ts", "doc:doc_abc123", "doc:d1", "example:ex_1"]) expect(html).toContain(`data-mention-key="${key}"`);
		expect(html).toContain('href="/acme/SHED/docs/doc_abc123"');
		expect(html).toContain('href="/acme/SHED/items/SHED-41"');
		expect(html).not.toContain("[[");
	});

	test("without a chip an object reads as its label, never as the raw reference", () => {
		const html = renderMarkdown("Fixed in [[run:run_abc]](Run 4).");
		expect(html).toContain("Fixed in Run 4.");
		expect(html).not.toContain("[[run");
	});
});

describe("exampleMentions", () => {
	test("links and references to examples, in order, once each", () => {
		const text = "Look at [[example:ex_2]](Gear) and [the teapot](/acme/SHED/docs/research/examples/ex_1), again /acme/SHED/docs/research/examples/ex_2.";
		expect(exampleMentions(text)).toEqual([{ id: "ex_2", title: "Gear" }, { id: "ex_1", title: null }]);
		expect(exampleMentions("No examples, just /docs/research.")).toEqual([]);
		expect(exampleMentions("See [[example:exm_model]](Shelf bracket (STL)).")).toEqual([{ id: "exm_model", title: "Shelf bracket (STL)" }]);
	});
});
