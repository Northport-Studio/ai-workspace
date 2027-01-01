<script lang="ts">
	import { normalizeView } from "@yard/shared/view";
	import { Icon, ViewRenderer, type ViewHost } from "@yard/shared/ui";
	import OrgHome from "#lib/org-home/OrgHome.svelte";
	import { hueOf } from "#lib/shell/shell.svelte.ts";
	import { DAYS } from "../views-demo.ts";
	import { ARCHIVED, EMPTY_HOME, HOME } from "./OrgHomeData.ts";

	/* The org home (O3) drawn from fixtures: nothing is fetched. "With a mod card" puts a mod's `home.card` view in its slot (O34). */
	let { state = "ready", phone = false, modCard = false }: { state?: string; phone?: boolean; modCard?: boolean } = $props();

	const noop = () => {};
	const home = $derived(state === "empty" ? EMPTY_HOME : state === "loading" || state === "error" ? null : state === "guest" ? { ...HOME, guest: true, shared: null, agents: [], machines: [], nextRuns: [] } : HOME);
	const host: ViewHost = { onaction: noop };
	const scope = { days: DAYS };
	/* A mod's `home.card` view ("Weekly" mod): two numbers and the week, as a mod would declare it. */
	const WEEKLY = normalizeView({
		title: "This week",
		slot: "home.card",
		body: [
			{ grid: { columns: 2, children: [{ stat: { label: "Opened", value: "sum(days, 'opened')", delta: "+4", good: "down" } }, { stat: { label: "Closed", value: "sum(days, 'closed')", delta: "+6" } }] } },
			{ chart: { chart: "bar", title: "Opened by day", rows: "days", x: "day", y: "opened", height: 120 } },
		],
	});
</script>

<div class={["frame", phone && "phone"]} data-org-home-story={state}>
	<OrgHome
		org="northport"
		{home}
		loading={state === "loading"}
		error={state === "error" ? "The server did not answer." : null}
		hue={hueOf}
		{phone}
		archived={ARCHIVED}
		archivedLoaded
		onretry={noop}
		onmove={noop}
		onnew={noop}
		ondropfiles={noop}
		onarchive={noop}
		onduplicate={noop}
		onarchivedopen={noop}
		onrecover={noop}
	>
		{#snippet cards()}
			{#if modCard}
				<section class="p-card" aria-label="This week" data-slot="home.card" data-slot-mod="weekly">
					<div class="p-card-head"><Icon name="puzzle" class="p-i" />This week<span class="p-c3 p-sm">Weekly</span></div>
					<div class="p-card-body"><ViewRenderer view={WEEKLY} {scope} {host} /></div>
				</section>
			{/if}
		{/snippet}
	</OrgHome>
</div>

<style>
	.frame {
		display: flex;
		flex-direction: column;
		width: 100%;
		min-width: 0;
		min-height: 100%;
		background: var(--bg);
	}
	.frame.phone {
		max-width: 390px;
	}
</style>
