<script lang="ts">
	import type { ComponentProps } from "svelte";
	import { StatusBar, StatusItem } from "@yard/shared/ui";
	import type { StatusbarItem } from "./panel/slots.svelte.ts";
	import { SYNC_LABEL, type SyncState } from "./panel/status.svelte.ts";
	import RunLocation from "./RunLocation.svelte";

	/**
	 * The shell's status bar (plan F41, Pane's `.p-statusbar`): the scope, whether the app is in sync, where runs go,
	 * the computers online, the branch (when the page has one) and what is running; on the right the
	 * `statusbar.item` slot, Send feedback (about Yard), the shortcuts, and the sidebar's toggle when it is not docked.
	 */
	interface Props {
		scope: string;
		sync: SyncState;
		onsync?: () => void;
		runLocation: ComponentProps<typeof RunLocation>;
		computers: { online: number; total: number; loaded: boolean };
		oncomputers: () => void;
		running: number;
		/** Opens the runs going now (Runs, Running). */
		onrunning?: () => void;
		branch?: string | null;
		slotItems?: readonly StatusbarItem[];
		helpKeys?: string;
		onhelp: () => void;
		/** Opens Send feedback: about Yard itself, to the people who make it. */
		onfeedback: () => void;
		sidebarDocked: boolean;
		ontogglesidebar: () => void;
		/** The sidebar mod is on (`featuresOff` has no `sidebar`): off, there is no sidebar to toggle. */
		sidebar?: boolean;
	}

	let { scope, sync, onsync, runLocation, computers, oncomputers, running, onrunning, branch = null, slotItems = [], helpKeys, onhelp, onfeedback, sidebarDocked, ontogglesidebar, sidebar = true }: Props = $props();

	const syncShown = $derived(SYNC_LABEL[sync]);
</script>

<StatusBar data-mount="status">
	<StatusItem icon="layout-dashboard" label={scope} />
	<StatusItem icon={syncShown.icon} label={syncShown.label} tone={syncShown.tone} data-sync={sync} onpress={sync === "synced" ? undefined : onsync} />
	<RunLocation {...runLocation} />
	{#if computers.loaded}
		<StatusItem icon="server" label={computers.total ? `${computers.online}/${computers.total} computers` : "No computers"} tone={computers.total && !computers.online ? "warn" : undefined} onpress={oncomputers} />
	{/if}
	{#if branch}<StatusItem icon="git-branch" label={branch} />{/if}
	{#if running}<StatusItem icon="loader-circle" label="{running} agent {running === 1 ? 'run' : 'runs'}" onpress={onrunning} />{/if}
	{#snippet right()}
		{#each slotItems as item (item.key)}
			<StatusItem icon={item.icon} label={item.label} tone={item.tone} onpress={item.onpress} />
		{/each}
		<StatusItem icon="megaphone" label="Send feedback" title="Tell the people who make Yard what is broken or missing" onpress={onfeedback} data-status="feedback" />
		<StatusItem icon="circle-help" label={helpKeys ? `Shortcuts ${helpKeys}` : "Shortcuts"} onpress={onhelp} />
		{#if sidebar && !sidebarDocked}<StatusItem icon="panel-left" label="Sidebar" onpress={ontogglesidebar} />{/if}
	{/snippet}
</StatusBar>
