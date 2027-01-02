import { AUTOMATIONS_FEATURE } from "@yard/shared/protocol";
import { writeFlowBundles } from "../automations/bundles.ts";
import { AutomationEngine } from "../automations/engine.ts";
import { readFlows } from "../automations/loader.ts";
import { log } from "../log.ts";
import { originOf } from "../objects/origin.ts";
import type { Runner } from "../runner.ts";

/** What this runner can do with `.flow` bundles, reported in `features` (`automations@1`: it runs them). */
export const AUTOMATION_FEATURES = [AUTOMATIONS_FEATURE] as const;

/**
 * `automations.writeBundles`: the `.flow` bundles of indexed automations (DM20), written once, never overwritten.
 * `automations.run` / `.stop` / `.list` (A55): the engine (`automations/engine.ts`), steps in the project's box.
 */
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
	const runner = this;
	const engine = new AutomationEngine({
		// Read when used: the runner may swap its driver (tests, a restart of the box backend).
		get driver() {
			return runner.driver;
		},
		box: async (workspaceId) => {
			const account = this.account(workspaceId);
			return { home: account.home, spec: await this.boxes.ensure(this.boxes.spec(account, null)) };
		},
		// Sealed secrets are opened here, in this process, just before the run that needs them (decision 22).
		open: (sealed) => this.vault.openAll(sealed),
	});
	this.registry.method("automations.run", async (p) => {
		const out = await engine.run(p);
		const account = this.account(p.workspaceId);
		if (out.source === "bundle" && !p.test) this.sync.schedule(account);
		return out;
	});
	this.registry.method("automations.stop", async (p) => {
		this.account(p.workspaceId);
		return { stopped: engine.stop(p.runId) };
	});
	this.registry.method("automations.list", async (p) => {
		const { home } = this.account(p.workspaceId);
		this.landBundles(p.workspaceId, ["flow"], p.keep);
		const { flows, truncated } = readFlows(home);
		return { bundles: flows.map((f) => ({ slug: f.slug, path: f.path, ok: !!f.flow, problems: f.problems, flow: (f.flow as Record<string, unknown> | null) ?? null, from: originOf(home, f.path)?.slug ?? null })), truncated };
	});
}
