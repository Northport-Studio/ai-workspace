import { euros, isFree, seatsText } from "@yard/shared";
import type { PlanList } from "@yard/shared/contract";
import type { PlanTableRow } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";

/**
 * The plans people can choose (`GET /v1/plans`, no sign-in), as the pricing page and the docs show them. Plans are
 * data, managed in Admin → Plans: nothing here knows a price, so a change there shows without a redeploy.
 */
export class PublicPlans {
	list = $state<PlanList | null>(null);
	failed = $state(false);

	constructor(initial: PlanList | null = null) {
		this.list = initial;
	}

	async load(): Promise<void> {
		try {
			this.list = (await unwrap(api.GET("/v1/plans", {}))) as PlanList;
			this.failed = false;
		} catch {
			// Keep what the page was built with; say so only when there is nothing to show.
			this.failed = true;
		}
	}
}

/** The rows of the plan table: who each plan is for, with how many people can edit. */
export function planRows(list: PlanList | null): PlanTableRow[] {
	return (list?.plans ?? []).map((p) => ({
		id: p.id,
		name: p.name,
		// The plan's own words, then whether viewers come free (the seats are in the summary an admin writes, or here when there is none).
		summary: p.summary ? `${p.summary} ${p.limits.viewers ? "Viewers free." : "No viewers."}` : `${seatsText(p.limits)}${p.limits.viewers ? ", viewers free" : ", no viewers"}.`,
		monthly: euros(p.monthlyCents),
		yearly: euros(p.yearlyCents),
		free: isFree(p),
	}));
}

const DATE = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** "Prices updated 13 Oct 2026", or null when the list has no date. */
export const updatedText = (list: PlanList | null): string | null => (list?.updatedAt ? `Prices updated ${DATE.format(new Date(list.updatedAt))}` : null);
