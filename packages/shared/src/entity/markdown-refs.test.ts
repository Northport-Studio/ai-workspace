import { describe, expect, test } from "bun:test";
import { quotedPassagesOf } from "./markdown-refs.ts";

describe("quotedPassagesOf", () => {
	test("a quote followed by its doc's reference is that doc's passage", () => {
		const body = "> Ship the export queue\n> before the freeze\n\n[[doc:doc_plan01]](Launch plan)\n\nCan we make it?";
		expect([...quotedPassagesOf(body)]).toEqual([["doc:doc_plan01", "Ship the export queue before the freeze"]]);
	});
	test("a doc mentioned without a quote, or a quote without a doc, is no passage", () => {
		expect(quotedPassagesOf("See [[doc:doc_plan01]](Launch plan)").size).toBe(0);
		expect(quotedPassagesOf("> just a quote\n\nand words").size).toBe(0);
	});
	test("each doc keeps its first quoted passage", () => {
		const body = "> one\n[[doc:doc_aaaaaa]](A)\n\n> two\n[[doc:doc_bbbbbb]](B)\n\n> three\n[[doc:doc_aaaaaa]](A)";
		expect(Object.fromEntries(quotedPassagesOf(body))).toEqual({ "doc:doc_aaaaaa": "one", "doc:doc_bbbbbb": "two" });
	});
});
