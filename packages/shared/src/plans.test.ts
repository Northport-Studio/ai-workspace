import { describe, expect, test } from "bun:test";
import { euros, PLANS, planById, planFits, planLabel, smallestPlanFor } from "./plans.ts";

describe("plans", () => {
	test("five plans, Solo first, yearly ten times monthly", () => {
		expect(PLANS.map((p) => [p.id, p.name, p.seats, p.monthlyCents, p.yearlyCents])).toEqual([
			["free", "Solo", 1, 0, 0],
			["team2", "Team 2", 2, 999, 9990],
			["team5", "Team 5", 5, 1999, 19990],
			["team10", "Team 10", 10, 2999, 29990],
			["business", "Business", null, 4999, 49990],
		]);
	});

	test("the smallest plan that fits a number of editors", () => {
		expect(smallestPlanFor(1).id).toBe("free");
		expect(smallestPlanFor(2).id).toBe("team2");
		expect(smallestPlanFor(3).id).toBe("team5");
		expect(smallestPlanFor(5).id).toBe("team5");
		expect(smallestPlanFor(6).id).toBe("team10");
		expect(smallestPlanFor(10).id).toBe("team10");
		expect(smallestPlanFor(11).id).toBe("business");
		expect(smallestPlanFor(500).id).toBe("business");
		expect(planFits("business", 10_000)).toBe(true);
		expect(planFits("team5", 6)).toBe(false);
	});

	test("only team plans have viewers: one on Solo needs Team 2", () => {
		expect(PLANS.filter((p) => !p.viewers).map((p) => p.id)).toEqual(["free"]);
		expect(planFits("free", 1)).toBe(true);
		expect(planFits("free", 1, 1)).toBe(false);
		expect(smallestPlanFor(1, 1).id).toBe("team2");
		expect(planFits("team2", 2, 40)).toBe(true);
		expect(smallestPlanFor(4, 12).id).toBe("team5");
	});

	test("labels and prices", () => {
		expect(planLabel("team2")).toBe("Team 2 (€9.99/month)");
		expect(planLabel("team5")).toBe("Team 5 (€19.99/month)");
		expect(planLabel("team10", "year")).toBe("Team 10 (€299.90/year)");
		expect(planLabel("free")).toBe("Solo (free)");
		expect(euros(4999)).toBe("€49.99");
		expect(planById("enterprise").id).toBe("free");
	});
});
