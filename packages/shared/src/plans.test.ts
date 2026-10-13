import { describe, expect, test } from "bun:test";
import { euros, isUpgrade, limitChanges, limitsFit, mergeBetter, PlanLimits, planLabel, seatsText, smallestPlanFor } from "./plans.ts";

const plan = (name: string, editorSeats: number | null, viewers: boolean, monthlyCents: number) => ({ name, monthlyCents, yearlyCents: monthlyCents * 10, limits: { editorSeats, viewers } });
const SOLO = plan("Solo", 1, false, 0);
const TEAM2 = plan("Team 2", 2, true, 999);
const TEAM5 = plan("Team 5", 5, true, 1999);
const BUSINESS = plan("Business", null, true, 4999);
const ALL = [SOLO, TEAM2, TEAM5, BUSINESS];

describe("plans", () => {
	test("limits are a closed object: a key nothing enforces is refused", () => {
		expect(PlanLimits.safeParse({ editorSeats: 5, viewers: true }).success).toBe(true);
		expect(PlanLimits.safeParse({ editorSeats: 5, viewers: true, runners: 2 }).success).toBe(false);
		expect(PlanLimits.safeParse({ editorSeats: 0, viewers: true }).success).toBe(false);
	});

	test("the smallest plan that fits, viewers only where allowed", () => {
		expect(smallestPlanFor(ALL, 1)?.name).toBe("Solo");
		expect(smallestPlanFor(ALL, 1, 1)?.name).toBe("Team 2");
		expect(smallestPlanFor(ALL, 3, 12)?.name).toBe("Team 5");
		expect(smallestPlanFor(ALL, 500)?.name).toBe("Business");
		expect(smallestPlanFor([SOLO, TEAM2], 3)).toBeNull();
		expect(limitsFit(BUSINESS.limits, 10_000, 10_000)).toBe(true);
		expect(limitsFit(SOLO.limits, 1, 1)).toBe(false);
	});

	test("grandfathering keeps the better of each limit", () => {
		expect(mergeBetter({ editorSeats: 5, viewers: true }, { editorSeats: 3, viewers: true })).toEqual({ editorSeats: 5, viewers: true });
		expect(mergeBetter({ editorSeats: 5, viewers: true }, { editorSeats: 8, viewers: true })).toEqual({ editorSeats: 8, viewers: true });
		expect(mergeBetter({ editorSeats: 5, viewers: false }, { editorSeats: null, viewers: true })).toEqual({ editorSeats: null, viewers: true });
		expect(mergeBetter({ editorSeats: null, viewers: true }, { editorSeats: 50, viewers: false })).toEqual({ editorSeats: null, viewers: true });
		expect(limitChanges(TEAM5.limits, TEAM2.limits)).toEqual([{ key: "editorSeats", from: 5, to: 2, better: false }]);
	});

	test("an upgrade loses nothing and gains a limit or costs no less; anything else waits for the period's end", () => {
		expect(isUpgrade(TEAM2, "month", TEAM5, "month")).toBe(true);
		expect(isUpgrade(TEAM5, "month", TEAM2, "month")).toBe(false);
		expect(isUpgrade(TEAM5, "month", TEAM5, "year")).toBe(true);
		expect(isUpgrade(TEAM5, "year", TEAM5, "month")).toBe(false);
		expect(isUpgrade(TEAM5, "month", SOLO, "month")).toBe(false);
	});

	test("labels and prices", () => {
		expect(planLabel(TEAM2)).toBe("Team 2 (€9.99/month)");
		expect(planLabel(TEAM5, "year")).toBe("Team 5 (€199.90/year)");
		expect(planLabel(SOLO)).toBe("Solo (free)");
		expect(euros(4999)).toBe("€49.99");
		expect(seatsText(BUSINESS.limits)).toBe("Any number of people");
		expect(seatsText(SOLO.limits)).toBe("1 person");
	});
});
