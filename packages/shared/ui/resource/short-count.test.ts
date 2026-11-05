import { describe, expect, test } from "bun:test";
import { shortCount } from "./short-count.ts";

describe("a tab's short count", () => {
	test("is the number under 1000, then k and M with one decimal under 10", () => {
		expect([0, 34, 999].map(shortCount)).toEqual(["0", "34", "999"]);
		expect([1000, 1240, 9960, 34_400, 999_400].map(shortCount)).toEqual(["1k", "1.2k", "10k", "34k", "999k"]);
		expect([999_999, 1_500_000, 12_345_678].map(shortCount)).toEqual(["1M", "1.5M", "12M"]);
	});
});
