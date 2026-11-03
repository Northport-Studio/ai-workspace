import { describe, expect, test } from "bun:test";
import { isGitBranchName } from "./git-ref.ts";

describe("isGitBranchName", () => {
	test("accepts ordinary branch names", () => {
		for (const name of ["main", "staging", "feat/new-thing", "release-1.2", "ctr/feat_x", "a.b/c"]) expect(isGitBranchName(name)).toBe(true);
	});
	test("refuses what git check-ref-format --branch refuses, and a leading dash", () => {
		for (const name of ["", "-x", "--upload-pack=x", "a..b", "a b", "a~1", "a^", "a:b", "a?", "a*", "a[b", "a\\b", "/a", "a/", "a//b", "a.", ".a", "a/.b", "a.lock", "a/b.lock/c", "@", "a@{1}", "x\u0000", "x\n"]) expect(isGitBranchName(name)).toBe(false);
	});
	test("refuses names over 250 characters", () => {
		expect(isGitBranchName("a".repeat(251))).toBe(false);
	});
});
