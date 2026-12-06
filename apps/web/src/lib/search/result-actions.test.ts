// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { filePathOf, referenceOf, resultActions } from "./result-actions.ts";

describe("row actions of a found thing", () => {
	test("every row opens, shows its Linked panel and copies a link; only files download", () => {
		expect(resultActions({ ref: "task:tsk_one" }).map((a) => a.id)).toEqual(["open", "linked", "copy-link"]);
		expect(resultActions({ ref: "file:uploads/brief.pdf" }).map((a) => a.id)).toEqual(["open", "linked", "copy-link", "download"]);
	});

	test("a file row's path, and the reference a row copies", () => {
		expect(filePathOf({ ref: "file:uploads/messages/cnv_1/shot.png" })).toBe("uploads/messages/cnv_1/shot.png");
		expect(filePathOf({ ref: "doc:doc_1" })).toBeNull();
		expect(referenceOf({ ref: "doc:doc_1", title: "Brief (v2)" })).toBe("[[doc:doc_1]](Brief v2)");
		expect(referenceOf({ ref: "task:tsk_1", title: "" })).toBe("[[task:tsk_1]](Untitled)");
	});
});
