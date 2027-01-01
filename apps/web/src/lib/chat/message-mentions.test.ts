// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { messageMentions, referenceChipOf, replyChips } from "./message-mentions.ts";
import { renderMarkdown } from "./markdown.ts";

const message = (text: string, context: { id: string; type: string; title: string }[] = [], attachments: string[] = []) => ({ text, context, attachments });

describe("messageMentions", () => {
	test("an @file is a chip in the text and is not repeated in the row", () => {
		const { parts, groups } = messageMentions(message("read @a.ts", [{ id: "blk_1", type: "note", title: "Plan" }], ["/home/w/a.ts"]), { fileHref: (t) => (t === "a.ts" ? "/files?path=a.ts" : null) });
		expect(parts).toEqual([{ text: "read " }, { chip: expect.objectContaining({ kind: "file", label: "a.ts", href: "/files?path=a.ts", file: true }) }]);
		expect(groups.map((g) => [g.id, g.chips.map((c) => c.label)])).toEqual([["blocks", ["Plan"]]]);
	});

	test("in a doc's chat the doc is left out of the row", () => {
		const { groups } = messageMentions(message("sum it up", [{ id: "doc_1", type: "doc", title: "Spec" }, { id: "blk_2", type: "note", title: "Notes" }]), { skip: ["doc:doc_1"] });
		expect(groups.map((g) => g.id)).toEqual(["blocks"]);
	});

	test("@Name of someone in the chat is a person pill; with no mentions the text is drawn as it is", () => {
		expect(messageMentions(message("hello @nobody")).parts).toBeUndefined();
		const { parts } = messageMentions(message("ask @Hannah Lee"), { people: [{ id: "u1", name: "Hannah Lee" }] });
		expect(parts?.[1]).toEqual({ chip: expect.objectContaining({ kind: "person", label: "Hannah Lee", key: "person:u1" }) });
	});

	test("a [[doc:…]](label) the composer wrote is a chip in the text and is not repeated in the row", () => {
		const { parts, groups } = messageMentions(message("see [[doc:doc_y16q05qdb15v8y6x8rc0b8t7g4]](AI usage) please", [{ id: "doc_y16q05qdb15v8y6x8rc0b8t7g4", type: "doc", title: "AI usage" }]));
		expect(parts).toEqual([{ text: "see " }, { chip: expect.objectContaining({ kind: "doc", label: "AI usage" }) }, { text: " please" }]);
		expect(groups).toEqual([]);
	});
});

describe("referenceChipOf", () => {
	test("a block the page says is gone is missing; only web addresses become link chips; a picture is a file chip with the image icon", () => {
		expect(referenceChipOf({ kind: "block", target: "blk_9", title: "Old" }, { missing: () => true })).toMatchObject({ kind: "block", missing: true, label: "Old" });
		expect(referenceChipOf({ kind: "link", target: "https://example.com", title: "" }, {})).toMatchObject({ kind: "url", href: "https://example.com", external: true });
		expect(referenceChipOf({ kind: "link", target: "javascript:alert(1)", title: "x" }, {})).toBeNull();
		expect(referenceChipOf({ kind: "image", target: "shot.png", title: "Shot" }, { fileHref: () => "/f" })).toMatchObject({ kind: "file", icon: "image", file: true, href: "/f" });
	});
});

describe("replyChips (Chat and an item's conversation)", () => {
	test("a run, an app and a registry object open in the conversation's place", () => {
		const chips = replyChips({ org: "acme", scope: "SHED" });
		expect(chips.referenceChip({ kind: "run", target: "run_1", title: "Nightly" })).toMatchObject({ label: "Nightly", href: "/acme/SHED/runs/run_1" });
		expect(chips.referenceChip({ kind: "app", target: "app_1", title: "Site" })).toMatchObject({ href: "/acme/SHED/apps/app_1" });
		expect(chips.objectChip({ kind: "item", target: "SHED-41", title: "" })).toMatchObject({ href: "/acme/SHED/items/SHED-41" });
	});

	test("without a place, object references stay as their labels", () => {
		const chips = replyChips(null);
		expect(chips.referenceChip({ kind: "run", target: "run_1", title: "Nightly" })).toBeNull();
		expect(chips.objectChip({ kind: "item", target: "SHED-41", title: "" })).toBeNull();
	});

	test("an agent's reply in Chat draws them as chips", () => {
		const html = renderMarkdown("See [[run:run_1]](Nightly) and [[item:SHED-41]](Door).", replyChips({ org: "acme", scope: "SHED" }));
		expect(html).toContain("/acme/SHED/runs/run_1");
		expect(html).toContain("/acme/SHED/items/SHED-41");
		expect(renderMarkdown("See [[run:run_1]](Nightly).", replyChips(null))).not.toContain("/runs/run_1");
	});
});
