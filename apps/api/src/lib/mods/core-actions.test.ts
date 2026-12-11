/** What a ticket's details give the project it starts: its files and the things it references, as context. */
import { describe, expect, test } from "bun:test";
import { contextOfMarkdown } from "./core-actions.ts";

describe("contextOfMarkdown", () => {
	test("files, images and references become context once each, in the order written; repos by their id", () => {
		const body = [
			"Fix the total. See [[doc:doc_abc123]](The spec) and [[project:ctr_9x8y7z]](Login).",
			"",
			"![Screenshot](uploads/shot.png)",
			"",
			"[log.txt](uploads/log.txt \"120 bytes\")",
			"",
			"In [[repo:shop]](shop), again [[doc:doc_abc123]](The spec) and [[image:uploads/b.png]](b.png).",
		].join("\n");
		const context = contextOfMarkdown(body, (slug) => (slug === "shop" ? "rpo_1" : undefined));
		expect(context.map((c) => `${c.kind}:${c.id}`)).toEqual(["doc:doc_abc123", "project:ctr_9x8y7z", "file:uploads/shot.png", "file:uploads/log.txt", "repo:rpo_1", "file:uploads/b.png"]);
		expect(context[0]).toMatchObject({ label: "The spec" });
	});

	test("text with nothing attached gives nothing; a path out of the workspace is left out", () => {
		expect(contextOfMarkdown("No refs here.")).toEqual([]);
		expect(contextOfMarkdown("![x](../../etc/passwd)").some((c) => c.id.includes(".."))).toBe(false);
	});
});
