<script lang="ts">
	import type { Snippet } from "svelte";
	import IconButton from "../IconButton.svelte";
	import Logo from "../Logo.svelte";
	import StatusDot from "../StatusDot.svelte";

	interface Props {
		/** Where the logo at the far left goes: the signed-in home (the organization's workspaces). Omit for no logo. */
		homeHref?: string;
		orgName: string;
		orgHref: string;
		workspaceName: string;
		/** The organization crumb as a menu button (a `NavSwitcher`), instead of the plain link. */
		orgSwitcher?: Snippet;
		/** The workspace name as a menu button (a `NavSwitcher`), instead of plain text. */
		workspaceSwitcher?: Snippet;
		runnerName: string;
		runnerOnline: boolean;
		/** Title of the open project, shown as "/ title" after the runner pill. */
		containerTitle?: string;
		onshare: () => void;
		onsettings: () => void;
		/** Centered content: the stage tracker. */
		center?: Snippet;
		presence?: Snippet;
		/** Extra controls before Share (notifications…). */
		actions?: Snippet;
	}

	let {
		homeHref,
		orgName,
		orgHref,
		workspaceName,
		orgSwitcher,
		workspaceSwitcher,
		runnerName,
		runnerOnline,
		containerTitle,
		onshare,
		onsettings,
		center,
		presence,
		actions,
	}: Props = $props();
</script>

<header class="flex h-[51px] flex-none items-center gap-[8px] whitespace-nowrap border-b border-line bg-bg px-[10px] text-fg min-[700px]:gap-[12px] min-[700px]:px-[14px]">
	{#if homeHref}<Logo href={homeHref} markOnly size={20} label="Yard home" />{/if}
	<!-- Organization / workspace. On a phone both stay, with their names cut short. -->
	<nav aria-label="Workspace" class="flex min-w-[64px] items-center gap-[8px]">
		{#if orgSwitcher}
			{@render orgSwitcher()}
		{:else}
			<a href={orgHref} class="hidden flex-none font-mono text-small text-fg-muted hover:text-fg min-[700px]:inline">{orgName}</a>
		{/if}
		<span class={["flex-none font-mono text-small text-fg-muted", !orgSwitcher && "hidden min-[700px]:inline"]} aria-hidden="true">/</span>
		{#if workspaceSwitcher}
			{@render workspaceSwitcher()}
		{:else}
			<span class="min-w-[40px] truncate text-small font-semibold" title={workspaceName}>{workspaceName}</span>
		{/if}
	</nav>
	<span class="hidden flex-none items-center gap-[6px] rounded-control bg-surface-hover px-[7px] py-[3px] font-mono text-small font-medium text-fg-muted min-[700px]:inline-flex">
		runner · {runnerName}
		<StatusDot tone={runnerOnline ? "green" : "red"} size={6} label={runnerOnline ? "online" : "offline"} />
	</span>
	{#if containerTitle}
		<!-- On a phone the project toolbar below already names it; the header keeps room for its buttons. -->
		<span class="hidden flex-none text-fg-muted min-[560px]:inline">/</span>
		<span class="hidden max-w-[220px] min-w-[40px] truncate text-small text-accent-text min-[560px]:inline" title={containerTitle}>{containerTitle}</span>
	{/if}
	<div class="flex min-w-0 flex-1 items-center justify-center gap-[6px] overflow-hidden">
		{@render center?.()}
	</div>
	{#if presence}<div class="flex flex-none">{@render presence()}</div>{/if}
	{@render actions?.()}
	<button
		type="button"
		onclick={onshare}
		class="flex-none rounded-control border border-line-strong bg-transparent px-[10px] py-[6px] text-small text-fg transition-colors duration-100 hover:bg-surface-hover"
	>
		Share
	</button>
	<IconButton label="Workspace settings" onclick={onsettings}><span class="font-sans text-small">⚙</span></IconButton>
</header>
