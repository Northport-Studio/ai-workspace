<script lang="ts">
	import type { Snippet } from "svelte";
	import IconButton from "../IconButton.svelte";
	import StatusDot from "../StatusDot.svelte";

	interface Props {
		orgName: string;
		orgHref: string;
		workspaceName: string;
		runnerName: string;
		runnerOnline: boolean;
		/** Title of the open container, shown as "/ title" after the runner pill. */
		containerTitle?: string;
		leftOpen: boolean;
		rightOpen: boolean;
		ontoggleleft: () => void;
		ontoggleright: () => void;
		onshare: () => void;
		onsettings: () => void;
		/** Centered content: the stage tracker. */
		center?: Snippet;
		presence?: Snippet;
		/** Extra controls before Share (notifications…). */
		actions?: Snippet;
	}

	let {
		orgName,
		orgHref,
		workspaceName,
		runnerName,
		runnerOnline,
		containerTitle,
		leftOpen,
		rightOpen,
		ontoggleleft,
		ontoggleright,
		onshare,
		onsettings,
		center,
		presence,
		actions,
	}: Props = $props();
</script>

<header class="flex h-[51px] flex-none items-center gap-[12px] whitespace-nowrap border-b border-line-faint bg-header px-[14px] text-fg">
	<IconButton label={leftOpen ? "Hide sidebar" : "Show sidebar"} onclick={ontoggleleft}>[</IconButton>
	<a href={orgHref} class="hidden flex-none font-mono text-[11.5px] text-fg-4 hover:text-fg-2 min-[700px]:inline">{orgName} /</a>
	<span class="min-w-[40px] truncate text-[14px] font-semibold" title={workspaceName}>{workspaceName}</span>
	<span class="hidden flex-none items-center gap-[6px] rounded-[5px] bg-hover px-[7px] py-[3px] font-mono text-[10.5px] font-medium text-fg-3 min-[700px]:inline-flex">
		runner · {runnerName}
		<StatusDot tone={runnerOnline ? "green" : "red"} size={6} label={runnerOnline ? "online" : "offline"} />
	</span>
	{#if containerTitle}
		<!-- On a phone the container toolbar below already names it; the header keeps room for its buttons. -->
		<span class="hidden flex-none text-fg-7 min-[560px]:inline">/</span>
		<span class="hidden max-w-[220px] min-w-[40px] truncate text-[13px] text-accent-text min-[560px]:inline" title={containerTitle}>{containerTitle}</span>
	{/if}
	<div class="flex min-w-0 flex-1 items-center justify-center gap-[6px] overflow-hidden">
		{@render center?.()}
	</div>
	{#if presence}<div class="flex flex-none">{@render presence()}</div>{/if}
	{@render actions?.()}
	<button
		type="button"
		onclick={onshare}
		class="flex-none rounded-[7px] border border-line-2 bg-transparent px-[10px] py-[6px] text-[12px] text-fg transition-colors duration-100 hover:bg-white/4"
	>
		Share
	</button>
	<IconButton label="Workspace settings" onclick={onsettings}><span class="font-sans text-[14px] leading-[16px]">⚙</span></IconButton>
	<IconButton label={rightOpen ? "Hide chat" : "Show chat"} onclick={ontoggleright}>]</IconButton>
</header>
