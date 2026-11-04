// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { messageMentions, referenceChipOf } from "./message-mentions.ts";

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

	test("no mentions: the text is drawn as it is", () => {
		expect(messageMentions(message("hello @nobody")).parts).toBeUndefined();
	});

	test("@Name of someone in the chat is a person pill", () => {
		const { parts } = messageMentions(message("ask @Hannah Lee"), { people: [{ id: "u1", name: "Hannah Lee" }] });
		expect(parts?.[1]).toEqual({ chip: expect.objectContaining({ kind: "person", label: "Hannah Lee", key: "person:u1" }) });
	});
});

describe("referenceChipOf", () => {
	test("a block the page says is gone is missing", () => {
		expect(referenceChipOf({ kind: "block", target: "blk_9", title: "Old" }, { missing: () => true })).toMatchObject({ kind: "block", missing: true, label: "Old" });
	});

	test("only web addresses become link chips", () => {
		expect(referenceChipOf({ kind: "link", target: "https://example.com", title: "" }, {})).toMatchObject({ kind: "url", href: "https://example.com", external: true });
		expect(referenceChipOf({ kind: "link", target: "javascript:alert(1)", title: "x" }, {})).toBeNull();
	});

	test("a picture is a file chip with the image icon", () => {
		expect(referenceChipOf({ kind: "image", target: "shot.png", title: "Shot" }, { fileHref: () => "/f" })).toMatchObject({ kind: "file", icon: "image", file: true, href: "/f" });
	});
});
