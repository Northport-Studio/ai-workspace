<script lang="ts">
	/* Project → General (O25): name, key, colour and logo. Stateless: the system is `./project-general.svelte.ts`. */
	import { onMount } from "svelte";
	import { Alert, Select, Skeleton, TextField } from "@yard/shared/ui";
	import ProjectLogo from "#lib/settings/ProjectLogo.svelte";
	import type { ProjectColour } from "@yard/shared/contract";
	import type { SectionContext } from "../../registry.ts";
	import { COLOUR_OPTIONS, type ProjectGeneralSystem } from "./project-general.svelte.ts";

	interface Props {
		system: ProjectGeneralSystem;
		ctx: SectionContext;
	}

	let { system, ctx }: Props = $props();

	onMount(system.mount);
	$effect(() => system.useProject(ctx.project));

	const form = $derived(system.form);
	const hue = $derived(COLOUR_OPTIONS.find((c) => c.value === form.draft.colour)?.hue ?? 6);
</script>

<div class="p-settings" data-project-section="general">
	{#if system.error}
		<Alert tone="danger" title="The project did not load">{system.error}</Alert>
	{:else if !system.loaded}
		<section class="p-setgroup" aria-busy="true"><div class="p-setgroup-body"><div class="p-setting wide"><Skeleton width={260} /></div></div></section>
	{:else}
		<section class="p-setgroup" aria-labelledby="pg-project">
			<div class="p-setgroup-head"><h2 id="pg-project">Project</h2><span class="p-c3">{system.canEdit ? "Seen by everyone in it" : "Only editors change these"}</span></div>
			<div class="p-setgroup-body">
				<div class={["p-setting", !system.canEdit && "is-disabled"]}>
					<div class="p-setting-text"><span class="p-setting-label">Name</span></div>
					<div class="p-setting-ctl pg-field"><TextField ariaLabel="Name" value={form.draft.name} error={form.errors.name} disabled={!system.canEdit} oninput={(v) => system.set("name", v)} /></div>
				</div>
				<div class={["p-setting", !system.canEdit && "is-disabled"]}>
					<div class="p-setting-text"><span class="p-setting-label">Key</span><div class="p-setting-desc">Items are numbered with it ({form.draft.key || "KEY"}-12); a new key changes the project's addresses</div></div>
					<div class="p-setting-ctl pg-key"><TextField ariaLabel="Key" mono value={form.draft.key} error={form.errors.key} disabled={!system.canEdit} oninput={(v) => system.set("key", v.toUpperCase())} /></div>
				</div>
				<div class={["p-setting", !system.canEdit && "is-disabled"]}>
					<div class="p-setting-text"><span class="p-setting-label">Colour</span><div class="p-setting-desc">In the rail, the switcher and its tags</div></div>
					<div class="p-setting-ctl">
						<span class={["p-pdot", `p-hue${hue}`]} aria-hidden="true"></span>
						<Select size="sm" label="Colour" hideLabel value={form.draft.colour} options={COLOUR_OPTIONS} disabled={!system.canEdit} onchange={(v) => system.set("colour", v as ProjectColour)} />
					</div>
				</div>
				{#if ctx.project}{#key ctx.project.id}<ProjectLogo projectId={ctx.project.id} canEdit={system.canEdit} />{/key}{/if}
			</div>
		</section>
	{/if}
</div>

<style>
	.pg-field {
		width: 280px;
	}
	.pg-key {
		width: 120px;
	}
</style>
