<script lang="ts">
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import MigrationNotice from "#lib/project/MigrationNotice.svelte";
	import { MigrationWatch } from "#lib/project/migration-watch.svelte.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";

	let { children } = $props();

	// The shell (made by the org layout) follows the address's scope, and remembers it for the org-wide apps.
	const shell = getShellState();
	$effect(() => {
		shell?.setScope(page.params.scope ?? null);
	});

	// While the project's folder moves to the new layout (DM24) it is read-only: the notice says so above every page.
	const projectId = $derived(shell?.project?.id ?? null);
	const migration = $derived(projectId ? untrack(() => new MigrationWatch(projectId, () => shell?.project?.migrationState ?? "live")) : null);
	$effect(() => migration?.start());
</script>

{#if migration}<MigrationNotice watch={migration} />{/if}
{@render children()}
