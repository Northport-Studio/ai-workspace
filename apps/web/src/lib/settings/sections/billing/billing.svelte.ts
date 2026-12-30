/**
 * Org → Billing (plan O26–O27): the plan, run minutes, the Yard Cloud backup add-on and invoices. On a server with no
 * billing provider (`configured: false`, decision Q31) the plans still show and every action is off. The section's
 * system: its component is stateless. Org → Usage reuses `RunMinutesState` for its meter.
 */
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import type { OrgState } from "#lib/state/orgs.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import type { SectionContext } from "../../registry.ts";

export type OrgBilling = components["schemas"]["OrgBilling"];
export type Pricing = components["schemas"]["Pricing"];
export type PricingPlan = components["schemas"]["PricingPlan"];
export type RunMinutes = components["schemas"]["RunMinutes"];

const eur = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
export const money = (cents: number | null) => (cents === null ? "Free" : eur.format(cents / 100));

/** "1,240 of 3,000 minutes", and how full, for a run-minutes meter. */
export function minutesMeter(m: RunMinutes): { text: string; value: number | null } {
	const n = (x: number) => x.toLocaleString("en-US");
	if (m.included === null) return { text: `${n(m.minutes)} minutes`, value: null };
	return { text: `${n(m.minutes)} of ${n(m.included)} minutes`, value: m.included ? Math.min(1, m.minutes / m.included) : 1 };
}

/** "December 2026" from `2026-12`. */
export function periodName(period: string): string {
	const [y, mo] = period.split("-").map(Number);
	return new Date(Date.UTC(y!, (mo ?? 1) - 1, 1)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** The org's run minutes: this month and the months before. */
export class RunMinutesState {
	periods = $state.raw<RunMinutes[]>([]);
	error = $state<string | null>(null);
	loaded = $state(false);

	constructor(readonly orgId: () => string) {}

	get current(): RunMinutes | null {
		return this.periods[0] ?? null;
	}

	async load() {
		const org = this.orgId();
		if (!org) return;
		try {
			this.periods = (await unwrap(api.GET("/v1/orgs/{org}/usage/run-minutes", { params: { path: { org } } }))).periods;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}
}

export class BillingSystem {
	billing = $state<OrgBilling | null>(null);
	pricing = $state<Pricing | null>(null);
	error = $state<string | null>(null);
	busy = $state<string | null>(null);
	interval = $state<"month" | "year">("month"); // ui-state: which prices the plan cards show
	readonly minutes: RunMinutesState;

	constructor(readonly orgState: OrgState) {
		this.minutes = new RunMinutesState(() => this.orgId);
	}

	get orgId(): string {
		return this.orgState.org?.id ?? "";
	}
	get isAdmin(): boolean {
		return this.orgState.isAdmin;
	}
	get configured(): boolean {
		return !!this.billing?.configured;
	}

	mount = () => {
		void this.load();
	};

	async load() {
		try {
			this.pricing = await unwrap(api.GET("/v1/pricing", {}));
			if (this.orgId && this.isAdmin) {
				this.billing = await unwrap(api.GET("/v1/orgs/{org}/billing", { params: { path: { org: this.orgId } } }));
				await this.minutes.load();
			}
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		}
	}

	async #redirect(busy: string, work: () => Promise<{ url: string }>) {
		this.busy = busy;
		try {
			const { url } = await work();
			window.location.assign(url);
		} catch (err) {
			toasts.show(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}

	choose = (plan: PricingPlan["id"]) => void this.#redirect(`plan:${plan}`, () => unwrap(api.POST("/v1/orgs/{org}/billing/checkout", { params: { path: { org: this.orgId } }, body: { plan, interval: this.interval } })));
	portal = () => void this.#redirect("portal", () => unwrap(api.POST("/v1/orgs/{org}/billing/portal", { params: { path: { org: this.orgId } } })));

	setBackup = async (on: boolean) => {
		this.busy = "backup";
		try {
			await unwrap(api.PUT("/v1/orgs/{org}/backup", { params: { path: { org: this.orgId } }, body: { on } }));
			await this.load();
		} catch (err) {
			toasts.show(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	};
}

export const create = (ctx: SectionContext) => new BillingSystem(ctx.orgState);
