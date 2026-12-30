<script lang="ts">
	/* Org → Usage (O26): run minutes, then the containers' live use. Stateless: the system is `./usage.svelte.ts`. */
	import { onMount } from "svelte";
	import { Alert } from "@yard/shared/ui";
	import ContainersUsage from "#lib/org-settings/UsageSection.svelte";
	import RunMinutesMeter from "../billing/RunMinutesMeter.svelte";
	import type { UsageSystem } from "./usage.svelte.ts";

	interface Props {
		system: UsageSystem;
	}

	let { system }: Props = $props();

	onMount(system.mount);
</script>

<div class="p-settings" data-org-section="usage">
	{#if system.orgState.isAdmin}
		<section class="p-setgroup" aria-labelledby="us-minutes">
			<div class="p-setgroup-head"><h2 id="us-minutes">Run minutes</h2><span class="p-c3">Commands and automations run on another machine</span></div>
			{#if system.minutes.error}
				<Alert tone="danger" title="Run minutes did not load">{system.minutes.error}</Alert>
			{:else if system.minutes.loaded}
				<RunMinutesMeter periods={system.minutes.periods} />
			{/if}
		</section>
	{/if}
	<ContainersUsage orgState={system.orgState} usage={system.usage} />
</div>
