import { api, unwrap } from "@yard/web/lib/api.ts";
import { currentCycle, today } from "@yard/web/lib/plan/plan.svelte.ts";

/** The quiet notes beside Calendar ("2 today") and Plan (the current cycle's name), loaded once per workspace. */
export class PlacesNotes {
	todayCount = $state<number | null>(null);
	cycleName = $state<string | null>(null);

	constructor(readonly workspaceId: string) {}

	async load(): Promise<void> {
		const ws = this.workspaceId;
		const day = today();
		const [calendar, cycles] = await Promise.allSettled([
			unwrap(api.GET("/v1/workspaces/{ws}/calendar", { params: { path: { ws }, query: { from: day, to: day } } })),
			unwrap(api.GET("/v1/workspaces/{ws}/cycles", { params: { path: { ws } } })),
		]);
		if (calendar.status === "fulfilled") this.todayCount = calendar.value.entries.length;
		if (cycles.status === "fulfilled") this.cycleName = currentCycle(cycles.value.cycles)?.name ?? null;
	}
}
