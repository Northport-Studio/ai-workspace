<script lang="ts">
	/*
	 * Studio: the project's videos, clips and posts about what it makes (lib/studio). `?tab=` opens a tab. Drawn under a
	 * project (the catch-all route starts the project's session with the page), so it waits for the session's project.
	 */
	import { page } from "$app/state";
	import { Spinner } from "@yard/shared/ui";
	import StudioRoot from "../lib/StudioRoot.svelte";
	import { maybeProject } from "@yard/web/lib/project/project-context.svelte.ts";
	import type { ModuleProps } from "@yard/web/lib/mods/modules.ts";

	// `mod` is the mod this page is drawn for: its id names the kinds, actions and settings (a renamed copy has its own).
	let { mod }: ModuleProps = $props();
	const current = maybeProject();
	const session = $derived(current());
	const base = $derived(`/${page.params.org}/${page.params.scope}`);
</script>

{#if session?.project}
	{#key session}<StudioRoot {session} {mod} {base} />{/key}
{:else}
	<div class="loading p-muted" data-studio-loading><Spinner /> Opening Studio…</div>
{/if}

<style>
	.loading {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		min-height: 100%;
		padding: 24px;
	}
</style>
