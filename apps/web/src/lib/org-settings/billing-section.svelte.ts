import { page } from "$app/state";
import type { PlanInterval } from "@yard/shared";
import { longDate } from "#lib/format/billing.ts";
import type { OrgState } from "#lib/state/orgs.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

/** Organization settings, Billing: the interval shown, the reload after checkout, cancelling Enterprise. Create while the section starts. */
export class BillingSectionView {
	interval = $state<PlanInterval>("month");

	constructor(private readonly orgState: () => OrgState) {
		$effect(() => {
			const enterprise = this.orgState().billing.billing?.enterprise?.interval;
			if (enterprise) this.interval = enterprise;
		});

		// Back from Stripe's checkout: the webhook makes the license within seconds.
		$effect(() => {
			const org = this.orgState().org;
			if (page.url.searchParams.get("checkout") !== "done" || !org) return;
			const id = org.id;
			const timer = setTimeout(() => void this.orgState().billing.load(id), 2500);
			return () => clearTimeout(timer);
		});
	}

	cancelEnterprise = async () => {
		const org = this.orgState().org;
		const bill = this.orgState().billing;
		if (!org || !(await bill.cancelEnterprise(org.id))) return;
		const ends = bill.billing?.enterprise?.endsAt;
		toasts.show(ends ? `Enterprise ends on ${longDate(ends)}` : "Enterprise is cancelled");
	};
}
