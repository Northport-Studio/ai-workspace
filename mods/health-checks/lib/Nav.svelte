<script lang="ts">
	/*
	 * What the Monitors row says: "N failing", else "healthy" when a live monitor has passed and nothing waits for a
	 * person, else "unconfigured". While the lists are read again it keeps what it said, so the row does not blink.
	 */
	import { untrack } from "svelte";
	import { flowStatus } from "@yard/web/lib/monitors/format.ts";
	import { monitorsOf } from "@yard/web/lib/monitors/store.svelte.ts";
	import type { NavHookProps } from "@yard/web/lib/workspace/mod-nav.ts";

	let { mod, set }: NavHookProps = $props();

	const store = $derived(monitorsOf(mod.workspaceId));
	$effect(() => store.use(["waiting", "flows", "cron"]));
	const failing = $derived(store.flows.filter((flow) => !!flow.liveAt && flow.active && flow.health === "failing").length + store.cron.filter((monitor) => !!monitor.liveAt && (monitor.status === "failed" || monitor.status === "late" || monitor.status === "stuck")).length);
	// Only a monitor that is on and has reported a good result counts as healthy: paused flows and cron monitors still
	// waiting for a first ping say nothing about health.
	const passing = $derived(store.flows.filter((flow) => !!flow.liveAt && flowStatus(flow).tone === "ok").length + store.cron.filter((monitor) => !!monitor.liveAt && monitor.active && monitor.status === "healthy").length);
	const loaded = $derived(store.loaded.has("flows") && store.loaded.has("cron") && store.loaded.has("waiting"));
	$effect(() => {
		const waiting = store.waiting?.count ?? 0;
		const failed = failing;
		const live = passing;
		const ready = loaded;
		untrack(() => {
			if (!ready) return;
			if (failed > 0) set("monitors", { note: `${failed} failing`, tone: "danger" });
			else if (live > 0 && waiting === 0) set("monitors", { note: "healthy", tone: "ok" });
			else set("monitors", { note: "unconfigured", tone: "warn" });
		});
	});
</script>
