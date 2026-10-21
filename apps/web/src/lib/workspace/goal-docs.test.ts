// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { goalDocIds, withoutGoalDocs } from "./goal-docs.ts";

const docs = [
	{ id: "d1", title: "Notes" },
	{ id: "g1", title: "Launch: goal" },
	{ id: "g2", title: "Renamed by someone" },
	{ id: "d2", title: "Other: goal" },
];

describe("goal docs", () => {
	test("are known by the goals' docId", () => {
		expect([...goalDocIds([{ docId: "g1" }, { docId: null }, { docId: "g2" }])]).toEqual(["g1", "g2"]);
	});

	test("are left out of a doc list, renamed or not", () => {
		expect(withoutGoalDocs(docs, [{ docId: "g1" }, { docId: "g2" }]).map((doc) => doc.id)).toEqual(["d1", "d2"]);
	});

	test("a doc titled like a goal's is kept when no goal points at it", () => {
		expect(withoutGoalDocs(docs, []).map((doc) => doc.id)).toEqual(["d1", "g1", "g2", "d2"]);
		expect(withoutGoalDocs(docs, undefined)).toHaveLength(4);
	});
});
