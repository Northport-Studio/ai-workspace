<script lang="ts">
	/* The left sidebar: the workspace canvas row, then one row per container with its stage and what its agent is doing. */
	import { SidebarContainerRow, SidebarSectionLabel, SidebarWorkspaceRow } from "@horus/shared/ui";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		/** Width in px, or a CSS length when the sidebar lies over the canvas. */
		width: string;
		/** The workspace row was pressed: go to the workspace canvas. */
		onworkspace: () => void;
	}

	let { session, width, onworkspace }: Props = $props();

	const workspace = $derived(session.workspace!);
	const containers = $derived(session.containers);
</script>

<aside aria-label="Workspace and containers" class="box-border flex min-h-0 flex-none flex-col gap-[6px] overflow-auto bg-bg-deep px-[10px] py-[12px]" style="width:{width}" data-sidebar="left">
	<SidebarWorkspaceRow name={workspace.name} blockCount={session.blockCount} active={session.view === "canvas"} onselect={onworkspace} />
	<SidebarSectionLabel label={`CONTAINERS · ${containers.length}`} />
	{#each containers as container (container.id)}
		<div class="contents" data-container-row={container.slug} data-status={container.status} data-agent={container.agentState}>
			<SidebarContainerRow
				title={container.title}
				status={container.status}
				agentRunning={container.agentState === "running"}
				needsInput={container.agentState === "awaiting_input"}
				additions={container.additions}
				deletions={container.deletions}
				active={session.view === container.slug}
				onselect={() => session.openContainer(container.id, container.slug)}
			/>
		</div>
	{:else}
		<div class="mx-[6px] my-[4px] rounded-[8px] border border-dashed border-line-2 p-[11px] text-[12px] leading-[1.5] text-fg-4">Select blocks on the canvas, then "Create spec" to start a container for a task.</div>
	{/each}
</aside>
