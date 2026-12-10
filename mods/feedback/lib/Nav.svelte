<script lang="ts">
	/* What the Feedback row says: how many inbox entries are new. Read again on every move between places. */
	import { api } from "@yard/web/lib/api.ts";
	import type { NavHookProps } from "@yard/web/lib/workspace/mod-nav.ts";

	let { mod, place, set }: NavHookProps = $props();

	$effect(() => {
		void place;
		const ws = mod.workspaceId;
		let stale = false;
		api.GET("/v1/workspaces/{ws}/feedback", { params: { path: { ws }, query: { archived: "false" } } })
			.then((res) => {
				if (stale || !res.data) return;
				const fresh = res.data.entries.filter((entry) => entry.status === "new").length;
				set("feedback", fresh ? { count: fresh, tone: "info" } : null);
			})
			.catch(() => {});
		return () => (stale = true);
	});
</script>
