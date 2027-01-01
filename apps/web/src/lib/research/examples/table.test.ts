// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { cellNumber, parseDelimited, readTable, TABLE_MAX_ROWS, tableChart } from "./table.ts";

describe("parseDelimited", () => {
	test("quotes, doubled quotes, line breaks in quotes, CRLF and a BOM", () => {
		const text = '﻿name,note\r\n"Smith, J","said ""hi"""\r\nLee,"two\nlines"\r\n';
		expect(parseDelimited(text, ",")).toEqual([
			["name", "note"],
			["Smith, J", 'said "hi"'],
			["Lee", "two\nlines"],
		]);
	});
	test("tabs, blank lines and a last line with no newline", () => {
		expect(parseDelimited("a\tb\n\n1\t2", "\t")).toEqual([["a", "b"], ["1", "2"]]);
	});
});

describe("readTable", () => {
	test("finds the number columns", () => {
		const t = readTable("step,loss,acc,run\n1,0.9,12%,a\n2,0.5,40%,b\n3,,100%,c", "runs.csv", false);
		expect(t.columns).toEqual(["step", "loss", "acc", "run"]);
		expect(t.numeric).toEqual([0, 1, 2]);
		expect(t.truncated).toBe(false);
	});
	test("TSV by name, and cut past the row limit", () => {
		const rows = Array.from({ length: TABLE_MAX_ROWS + 5 }, (_, i) => `${i}\t${i * 2}`).join("\n");
		const t = readTable(`x\ty\n${rows}`, "big.tsv", false);
		expect(t.rows.length).toBe(TABLE_MAX_ROWS);
		expect(t.truncated).toBe(true);
	});
	test("cellNumber", () => {
		expect(["1", "-2.5", "1,234", "12%", "1e3", "", "abc", "3 ms"].map(cellNumber)).toEqual([1, -2.5, 1234, 12, 1000, null, null, null]);
	});
});

describe("tableChart", () => {
	test("x is the first column that is not a number", () => {
		const c = tableChart(readTable("run,loss,acc\na,0.9,10\nb,0.5,40", "r.csv", false));
		expect(c?.x).toEqual(["a", "b"]);
		expect(c?.series.map((s) => [s.label, s.values])).toEqual([["loss", [0.9, 0.5]], ["acc", [10, 40]]]);
	});
	test("all numbers: the first column is x", () => {
		const c = tableChart(readTable("step,loss\n1,0.9\n2,0.5", "r.csv", false));
		expect(c?.x).toEqual(["1", "2"]);
		expect(c?.series.map((s) => s.label)).toEqual(["loss"]);
	});
	test("no numbers: no chart", () => {
		expect(tableChart(readTable("a,b\nx,y", "r.csv", false))).toBeNull();
	});
});
