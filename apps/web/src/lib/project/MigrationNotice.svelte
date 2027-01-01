<script lang="ts">
	/*
	 * The project's notice while its folder moves to the new layout after an upgrade (plan D, DM24): a spinner and what
	 * is happening, or that a failed move was put back. Shows nothing while the project is live. Stateless: the system
	 * is `MigrationWatch` (`./migration-watch.svelte.ts`), which the project shell makes and starts.
	 */
	import { Spinner, Status } from "@yard/shared/ui";
	import type { MigrationWatch } from "./migration-watch.svelte.ts";

	interface Props {
		watch: MigrationWatch;
	}

	let { watch }: Props = $props();

	const text = $derived(watch.text);
</script>

{#if text.tone}
	<div class={["p-banner", text.tone === "danger" && "danger"]} role="status" aria-live="polite" data-migration-notice data-state={watch.current.state}>
		{#if text.tone === "busy"}<Spinner size={14} />{:else}<Status tone="danger" label="Move failed" />{/if}
		<div class="p-banner-text"><b>{text.title}</b> <span class="p-c3">{text.detail}</span></div>
	</div>
{/if}
