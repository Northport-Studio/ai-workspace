import { describe, expect, test } from "bun:test";
import { isUpgrade, limitChanges, mergeBetter, money, PlanLimits, planLabel, seatsText, sameLimits } from "./plans.ts";

const plan = (name: string, minSeats: number, coversOrg: boolean, monthlyCents: number, currency = "usd") => ({ name, monthlyCents, yearlyCents: monthlyCents * 10, currency, limits: { minSeats, coversOrg } });
const FREE = plan("Free", 1, false, 0);
const LICENSE = plan("License", 1, false, 1999);
const ENTERPRISE = plan("Enterprise", 10, true, 1499);

describe("plans", () => {
	test("limits are a closed object: a key nothing enforces is refused", () => {
		expect(PlanLimits.safeParse({ minSeats: 10, coversOrg: true }).success).toBe(true);
		expect(PlanLimits.safeParse({ minSeats: 10, coversOrg: true, runners: 2 }).success).toBe(false);
		expect(PlanLimits.safeParse({ minSeats: 0, coversOrg: true }).success).toBe(false);
	});

	test("grandfathering keeps the better of each limit", () => {
		expect(mergeBetter({ minSeats: 10, coversOrg: true }, { minSeats: 25, coversOrg: true })).toEqual({ minSeats: 10, coversOrg: true });
		expect(mergeBetter({ minSeats: 10, coversOrg: true }, { minSeats: 5, coversOrg: true })).toEqual({ minSeats: 5, coversOrg: true });
		expect(mergeBetter({ minSeats: 1, coversOrg: false }, { minSeats: 1, coversOrg: true })).toEqual({ minSeats: 1, coversOrg: true });
		expect(limitChanges(ENTERPRISE.limits, LICENSE.limits)).toEqual([
			{ key: "minSeats", from: 10, to: 1, better: true },
			{ key: "coversOrg", from: true, to: false, better: false },
		]);
		expect(sameLimits(FREE.limits, LICENSE.limits)).toBe(true);
	});

	test("an upgrade loses nothing and gains a limit or costs no less; anything else waits for the period's end", () => {
		expect(isUpgrade(LICENSE, "month", LICENSE, "year")).toBe(true);
		expect(isUpgrade(LICENSE, "year", LICENSE, "month")).toBe(false);
		expect(isUpgrade(LICENSE, "month", ENTERPRISE, "month")).toBe(false);
	});

	test("labels and prices", () => {
		expect(planLabel(LICENSE)).toBe("License ($19.99/month)");
		expect(planLabel(ENTERPRISE, "year")).toBe("Enterprise ($149.90/year)");
		expect(planLabel(FREE)).toBe("Free (free)");
		expect(money(1499)).toBe("$14.99");
		expect(money(9990, "eur")).toBe("€99.90");
		expect(seatsText(ENTERPRISE.limits)).toBe("Every member of the organization, from 10 seats");
		expect(seatsText(LICENSE.limits)).toBe("One person, any organization");
	});
});
