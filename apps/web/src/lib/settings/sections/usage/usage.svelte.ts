/**
 * Org → Usage (plan O26): run minutes this month and before (`RunMinutesState`), then what every project's containers
 * use right now (`OrgUsageState`, the org-settings Usage section). The section's system.
 */
import { OrgUsageState } from "#lib/settings/org-usage.svelte.ts";
import type { OrgState } from "#lib/state/orgs.svelte.ts";
import type { SectionContext } from "../../registry.ts";
import { RunMinutesState } from "../billing/billing.svelte.ts";

export class UsageSystem {
	readonly usage: OrgUsageState;
	readonly minutes: RunMinutesState;

	constructor(readonly orgState: OrgState) {
		this.usage = new OrgUsageState(() => orgState.org?.id);
		this.minutes = new RunMinutesState(() => orgState.org?.id ?? "");
	}

	mount = () => {
		if (this.orgState.isAdmin) void this.minutes.load();
	};
}

export const create = (ctx: SectionContext) => new UsageSystem(ctx.orgState);
