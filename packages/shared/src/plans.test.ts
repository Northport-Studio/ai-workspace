import { describe, expect, test } from "bun:test";
import { euros, PLANS, planById, planFits, planLabel, smallestPlanFor } from "./plans.ts";

describe("plans", () => {
	test("four plans, Solo first, yearly ten times monthly", () => {
		expect(PLANS.map((p) => [p.id, p.name, p.seats, p.monthlyCents, p.yearlyCents])).toEqual([
			["free", "Solo", 1, 0, 0],
			["team5", "Team 5", 5, 999, 9990],
			["team10", "Team 10", 10, 2499, 24990],
			["business", "Business", null, 4999, 49990],
		]);
	});

	test("the smallest plan that fits a number of editors", () => {
		expect(smallestPlanFor(1).id).toBe("free");
		expect(smallestPlanFor(2).id).toBe("team5");
		expect(smallestPlanFor(5).id).toBe("team5");
		expect(smallestPlanFor(6).id).toBe("team10");
		expect(smallestPlanFor(10).id).toBe("team10");
		expect(smallestPlanFor(11).id).toBe("business");
		expect(smallestPlanFor(500).id).toBe("business");
		expect(planFits("business", 10_000)).toBe(true);
		expect(planFits("team5", 6)).toBe(false);
	});

	test("labels and prices", () => {
		expect(planLabel("team5")).toBe("Team 5 (€9.99/month)");
		expect(planLabel("team10", "year")).toBe("Team 10 (€249.90/year)");
		expect(planLabel("free")).toBe("Solo (free)");
		expect(euros(4999)).toBe("€49.99");
		expect(planById("enterprise").id).toBe("free");
	});
});
