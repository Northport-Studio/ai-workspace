import type { PlanList } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
export { planRows, updatedText } from "#lib/format/public-plans.ts";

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

const DATE = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
