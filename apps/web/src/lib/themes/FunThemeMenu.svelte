<script lang="ts">
	import { Menu, MenuDivider, MenuItem } from "@yard/shared/ui";
	import type { Placement } from "@yard/shared/ui/anchor.ts";
	import { THEMES } from "./registry.ts";

	interface Props {
		anchor: HTMLElement | null;
		placement?: Placement;
		/** The "Just for fun" theme shown now, or null for none. */
		current: string | null;
		/** A theme's id, or null to go back to the ordinary System theme. */
		onchoose: (id: string | null) => void;
		onclose: () => void;
	}

	let { anchor, placement = "top-end", current, onchoose, onclose }: Props = $props();
</script>

<!-- The "Just for fun" themes as a menu: the workspace footer and the public pages' footer open it. -->
<Menu {anchor} {placement} width={280} label="Just for fun themes" {onclose}>
	<div class="flex max-h-[360px] flex-col overflow-y-auto" data-fun-theme-menu>
		<MenuItem checked={current === null} onselect={() => onchoose(null)}>None</MenuItem>
		<MenuDivider />
		{#each THEMES as theme (theme.id)}
			<MenuItem checked={current === theme.id} onselect={() => onchoose(theme.id)}>
				{#snippet leading()}
					<span class="flex flex-none overflow-hidden rounded-control border border-line-strong" aria-hidden="true">
						{#each theme.swatch as colour, i (i)}<span class="size-3" style:background={colour}></span>{/each}
					</span>
				{/snippet}
				<span data-fun-theme={theme.id}>{theme.label}</span>
			</MenuItem>
		{/each}
	</div>
</Menu>
