import { writeFlowBundles } from "../automations/bundles.ts";
import { log } from "../log.ts";
import type { Runner } from "../runner.ts";

/** `automations.writeBundles`: the `.flow` bundles of indexed automations (DM20), written once, never overwritten. */
export function registerAutomationHandlers(this: Runner): void {
	this.registry.method("automations.writeBundles", (p) => {
		const account = this.account(p.workspaceId);
		const results = writeFlowBundles(account.home, p.bundles);
		if (results.some((r) => r.state === "written")) {
			this.accounts.chownTree(`${account.home}/.yard/automations`, account);
			this.sync.schedule(account);
		}
		const failed = results.filter((r) => r.state === "failed").length;
		if (failed) log.warn("flow_bundles_failed", { workspaceId: p.workspaceId, failed });
		return { results };
	});
}
