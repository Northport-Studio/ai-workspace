<script lang="ts">
	/* The `settings.section` slot (O25): each mod's own settings view for a project, drawn by the view runtime. Stateless. */
	import { goto } from "$app/navigation";
	import type { ViewRegistry } from "#lib/views/registry.svelte.ts";
	import ViewSlot from "#lib/views/ViewSlot.svelte";

	interface Props {
		registry: ViewRegistry;
		workspaceId: string;
	}

	let { registry, workspaceId }: Props = $props();

	const open = (ref: unknown) => {
		if (typeof ref === "object" && ref && "href" in ref && typeof ref.href === "string") void goto(ref.href);
	};
</script>

<div class="p-vstack" data-mod-sections>
	<ViewSlot {registry} {workspaceId} slot="settings.section" {open} />
</div>
