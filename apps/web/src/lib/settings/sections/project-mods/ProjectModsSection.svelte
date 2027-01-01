<script lang="ts">
	/* Project → Mods (O25): the Mods page, then the settings mods add here. Stateless: the system is `./project-mods.svelte.ts`. */
	import { Button } from "@yard/shared/ui";
	import ModSections from "./ModSections.svelte";
	import type { SectionContext } from "../../registry.ts";
	import type { ProjectModsSystem } from "./project-mods.svelte.ts";

	interface Props {
		system: ProjectModsSystem;
		ctx: SectionContext;
	}

	let { system, ctx }: Props = $props();

	$effect(() => system.useProject(ctx.project));
</script>

<div class="p-settings" data-project-section="mods">
	<section class="p-setgroup" aria-labelledby="pm-mods">
		<div class="p-setgroup-head"><h2 id="pm-mods">Mods</h2><span class="p-c3">Switched on and off, added and made on their own page</span></div>
		<div class="p-setgroup-body">
			<div class="p-setting">
				<div class="p-setting-text"><span class="p-setting-label">The project's mods</span><div class="p-setting-desc">{system.count ? `${system.count} add settings below` : "None adds settings of its own here yet"}</div></div>
				<div class="p-setting-ctl"><Button size="sm" icon="puzzle" href={system.modsHref}>Open Mods</Button></div>
			</div>
		</div>
	</section>
	{#if system.count && system.project}
		<ModSections registry={system.registry} workspaceId={system.project.id} />
	{/if}
</div>
