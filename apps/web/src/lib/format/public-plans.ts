import { isFree, money, seatsText } from "@yard/shared";
import type { PlanList } from "@yard/shared/contract";
import type { PlanTableRow } from "@yard/shared/ui";

const DATE = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** The rows of the plan table: who each plan is for, and its price per seat. */
export function planRows(list: PlanList | null): PlanTableRow[] {
	return (list?.plans ?? []).map((p) => ({
		id: p.id,
		name: p.name,
		// What the limits allow, always from the limits (so a change in Admin → Plans shows), then the plan's own words.
		summary: [isFree(p) ? "Join any organization, read everything, and edit what you create." : `${seatsText(p.limits)}.`, p.summary].filter(Boolean).join(" "),
		monthly: money(p.monthlyCents, p.currency),
		yearly: money(p.yearlyCents, p.currency),
		free: isFree(p),
	}));
}

/** "Prices updated 13 Oct 2026", or null when the list has no date. */
export const updatedText = (list: PlanList | null): string | null => (list?.updatedAt ? `Prices updated ${DATE.format(new Date(list.updatedAt))}` : null);
