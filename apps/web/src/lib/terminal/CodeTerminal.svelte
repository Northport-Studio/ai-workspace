<script lang="ts">
	/*
	 * The Code app's terminal tab (plan A22): the shells of the worktree's project, on that project's machine, in its
	 * box. A row of its shells (with +) over the shown one; the title says where it runs. Stateless: the list is passed
	 * in (`TerminalList`), each shell is a `Terminal`.
	 */
	import { Icon, IconButton, Segmented } from "@yard/shared/ui";
	import Terminal from "./Terminal.svelte";
	import type { TerminalList } from "./list.svelte.ts";

	interface Props {
		list: TerminalList;
		/** `studio-mac ~/launch/app (launch)`. */
		title: string;
		/** The bottom panel's Terminal tab is shown. */
		active: boolean;
		onadd: () => void;
		onselect: (key: string) => void;
		/** Text to type into the shell shown (Run tests). A new object types it again. */
		send?: { text: string } | null;
	}

	let { list, title, active, onadd, onselect, send = null }: Props = $props();
</script>

<div class="cterm" data-code-terminal>
	<div class="bar p-sm">
		<Icon name="terminal" size={14} class="p-i" />
		<span class="p-mono where" {title}>{title}</span>
		<span class="grow"></span>
		{#if list.tabs.length > 1}
			<Segmented items={list.tabs.map((tab) => ({ value: tab.key, label: tab.title }))} value={list.current?.key ?? ""} size="sm" label="Terminals" onchange={onselect} />
		{/if}
		<IconButton label="New terminal" size={24} disabled={list.adding} onclick={onadd}><Icon name="plus" size={14} /></IconButton>
	</div>
	<div class="body">
		{#each list.tabs as tab (tab.key)}
			<div class="shell" hidden={tab.key !== list.current?.key}>
				<Terminal workspaceId={list.workspaceId} container={list.container} terminalId={() => list.idFor(tab.key)} active={active && tab.key === list.current?.key} takeFocus={false} agent={!!tab.agent} send={tab.key === list.current?.key ? send : null} />
			</div>
		{/each}
	</div>
</div>

<style>
	.cterm {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
	}
	.bar {
		display: flex;
		align-items: center;
		gap: var(--s2);
		padding: var(--s1) var(--s3);
		border-bottom: 1px solid var(--line);
	}
	.where {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.grow {
		flex: 1;
	}
	.body {
		display: flex;
		flex: 1;
		min-height: 0;
	}
	.shell {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
	}
	.shell[hidden] {
		display: none;
	}
</style>
