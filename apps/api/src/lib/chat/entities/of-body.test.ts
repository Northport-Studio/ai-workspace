import { describe, expect, test } from "bun:test";
import { entitiesOfBody, placeFieldsOf } from "./of-body.ts";

const BLOCK = "blk_aaaaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER = "blk_bbbbbbbbbbbbbbbbbbbbbbbbbb";
const SHEET = "sht_cccccccccccccccccccccccc";

describe("a request that gives its context as things", () => {
	test("blocks go where the turn decides on them: the place's own, another tab's, a screen of a prototype", () => {
		const body = placeFieldsOf({ contextBlockIds: [] as string[], context: [{ kind: "block", id: BLOCK }, { kind: "block", id: OTHER, scope: { sheetId: SHEET } }, { kind: "block", id: OTHER, scope: { sheetId: null }, parts: ["form", "list"] }] });
		expect(body.contextBlockIds).toEqual([BLOCK]);
		expect(body.blocks).toEqual([{ sheetId: SHEET, blockId: OTHER }, { sheetId: null, blockId: `${OTHER}#form` }, { sheetId: null, blockId: `${OTHER}#list` }]);
		expect(body.context).toEqual([]);
	});

	test("docs, canvases and monitors join their lists; the rest stays given as things", () => {
		const body = placeFieldsOf({ context: [{ kind: "doc", id: "doc_abcdef" }, { kind: "doc", id: "doc_ghijkl", parts: ["Goal"] }, { kind: "canvas", id: SHEET }, { kind: "monitor", id: "flw_1" }, { kind: "project", id: "ctr_1" }] });
		expect(body.contextDocs).toEqual([{ docId: "doc_abcdef", whole: true }, { docId: "doc_ghijkl", whole: false, sections: ["Goal"] }]);
		expect(body.contextCanvases).toEqual([{ sheetId: SHEET }]);
		expect(body.monitorIds).toEqual(["flw_1"]);
		expect(body.context).toEqual([{ kind: "project", id: "ctr_1" }]);
	});

	test("on no tab yet, a block without one is on the first tab", () => {
		expect(placeFieldsOf({ context: [{ kind: "block", id: BLOCK }] }, { own: false }).blocks).toEqual([{ sheetId: null, blockId: BLOCK }]);
	});

	test("read back as things, it is what was given", () => {
		const given = [{ kind: "doc" as const, id: "doc_abcdef" }, { kind: "block" as const, id: OTHER, scope: { sheetId: SHEET } }];
		const body = placeFieldsOf({ context: given });
		const others = [{ sheetId: SHEET, blockIds: body.blocks!.map((b) => b.blockId) }];
		expect(entitiesOfBody({ others, contextDocs: body.contextDocs, context: body.context })).toEqual([{ kind: "block", id: OTHER, scope: { sheetId: SHEET } }, { kind: "doc", id: "doc_abcdef" }]);
	});
});
