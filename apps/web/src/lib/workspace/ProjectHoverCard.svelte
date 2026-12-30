<script lang="ts">
	/*
	 * A project's state in a card under its name while the pointer rests on it (the Projects page): the same
	 * `ProjectStateCard` the sidebar shows beside a project's row, so both read alike. The pointer passes through it.
	 */
	import { portal, ProjectStateCard } from "@yard/shared/ui";
	import { floating } from "@yard/shared/ui/controls/floating.ts";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import { projectState } from "./project-card.ts";

	interface Props {
		container: ContainerDto;
		/** What the card hangs under: the project's name. */
		anchor: HTMLElement;
	}

	let { container, anchor }: Props = $props();
</script>

<div use:portal use:floating={{ anchor, placement: "bottom-start", gap: 6 }} role="tooltip" class="pointer-events-none z-[80] flex w-72 max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-(--r-2) border border-line-strong bg-(--panel) text-(length:--text-sm)/(--lh) text-fg shadow-overlay" data-project-card={container.slug}>
	<ProjectStateCard {...projectState(container)} />
</div>
