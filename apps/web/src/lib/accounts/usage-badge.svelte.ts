/**
 * The sidebar's "AI accounts 62%": the fullest plan-limit window of the person's accounts, per workspace. Read once
 * when the sidebar first asks, and set again whenever the AI accounts page reads usage. Null: nothing reported yet.
 */
import { api, unwrap } from "#lib/api.ts";
import { highestPercent } from "./accounts.ts";

class UsageBadge {
	#percent = $state<Record<string, number | null>>({});
	#asked = new Set<string>();

	set(workspaceId: string, percent: number | null): void {
		this.#percent[workspaceId] = percent;
	}

	/** "62%", or undefined while unknown. Asks the API the first time a workspace is shown. */
	text(workspaceId: string | undefined): string | undefined {
		if (!workspaceId) return undefined;
		if (!this.#asked.has(workspaceId)) {
			this.#asked.add(workspaceId);
			void unwrap(api.GET("/v1/workspaces/{id}/agent-usage", { params: { path: { id: workspaceId } } }))
				.then((usage) => this.set(workspaceId, highestPercent(usage.accounts)))
				.catch(() => {});
		}
		const percent = this.#percent[workspaceId];
		return percent === null || percent === undefined ? undefined : `${percent}%`;
	}
}

export const usageBadge = new UsageBadge();
