import { describe, expect, test } from "bun:test";
import { parseSprintSheet } from "./plan.ts";

describe("a pasted sprint sheet", () => {
	test("TSV: goals by area (an empty area cell keeps the one above), people, scores and key dates", () => {
		const sheet = ["Area\tGoal\tDriver\tContributors\tInformed\tEffort\tImpact\tCode freeze", "Frontend\tNew Inbox\tMia Chen\tSam Ruiz, Alex Kim\t\t3\t5\t2026-12-17", "\tSearch page\tSam Ruiz\t\tAlex Kim\t2\t9\t"].join("\n");
		expect(parseSprintSheet(sheet)).toEqual({
			goals: [
				{ area: "Frontend", title: "New Inbox", driver: "Mia Chen", contributors: ["Sam Ruiz", "Alex Kim"], informed: [], effort: 3, impact: 5 },
				{ area: "Frontend", title: "Search page", driver: "Sam Ruiz", contributors: [], informed: ["Alex Kim"], effort: 2, impact: null },
			],
			points: [{ id: "s1", kind: "point", name: "Code freeze", from: "2026-12-17" }],
		});
	});

	test("CSV with quoted fields", () => {
		const { goals } = parseSprintSheet('team,title,owner\nBackend,"Plan API, tasks and cycles",Alex Kim');
		expect(goals.map((goal) => [goal.area, goal.title, goal.driver])).toEqual([["Backend", "Plan API, tasks and cycles", "Alex Kim"]]);
	});
});
