<script lang="ts">
	/*
	 * The shell's bottom panel (F43) on Pane's BottomPanel: Terminal, Output and Problems. Ctrl+` toggles it
	 * (`bottom.toggle`, provided while it is on the page). Open and height are the shell frame's. The terminal is the
	 * caller's (it needs a workspace session); without one the tab says where a terminal can be opened.
	 */
	import { untrack, type Snippet } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { BottomPanel, Icon, type BottomPanelTab, type IconName } from "@yard/shared/ui";
	import type { CommandRegistry } from "#lib/commands/registry.svelte.ts";
	import { BOTTOM, clampBottom } from "#lib/shell/frame.svelte.ts";
	import { BOTTOM_TABS, bottomTabOf, type BottomView, type BottomFrame, type OutputLog, type ProblemList, type ProblemSeverity, withoutBottomParams } from "./bottom.svelte.ts";

	interface Props {
		frame: BottomFrame;
		view: BottomView;
		output: OutputLog;
		problems: ProblemList;
		/** The terminal, when the page has one to give. */
		terminal?: Snippet;
		/** The main area's height, to keep room above the panel. */
		mainHeight?: number;
		/** Where to provide the `bottom.*` commands; without one they are not provided. */
		registry?: CommandRegistry;
	}

	let { frame, view, output, problems, terminal, mainHeight = 0, registry }: Props = $props();

	const tabs: BottomPanelTab[] = $derived(BOTTOM_TABS.map((t) => (t.id === "problems" ? { ...t, count: problems.count || undefined } : t)));
	const SEVERITY: Record<ProblemSeverity, { icon: IconName; tone: string }> = {
		error: { icon: "circle-x", tone: "p-t-danger" },
		warning: { icon: "triangle-alert", tone: "p-t-warning" },
		info: { icon: "info", tone: "p-t-info" },
	};
	const time = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour12: false });

	// An address that asks for a tab (`?terminal`, where the old `/w/<ws>/terminal` lands): open on it, then take the
	// param out, so closing the panel stays closed.
	$effect(() => {
		const tab = bottomTabOf(page.url.searchParams);
		if (!tab) return;
		untrack(() => {
			view.open(frame, tab);
			void goto(withoutBottomParams(page.url), { replace: true, reset: false });
		});
	});

	$effect(() => {
		if (!registry) return;
		const offs = [
			registry.provide("bottom.toggle", () => view.toggle(frame)),
			registry.provide("bottom.terminal", () => view.show(frame, "terminal")),
			registry.provide("bottom.output", () => view.show(frame, "output")),
			registry.provide("bottom.problems", () => view.show(frame, "problems")),
		];
		return () => offs.forEach((off) => off());
	});
</script>

{#if frame.bottomOpen}
	<BottomPanel
		open
		{tabs}
		active={view.active}
		height={frame.bottomHeight}
		maximized={view.maximized}
		min={BOTTOM.min}
		max={mainHeight > 0 ? clampBottom(10_000, mainHeight) : 800}
		onSelect={(id) => (view.active = id as typeof view.active)}
		onResize={(px) => frame.setBottom({ height: px }, mainHeight)}
		onMaximize={() => (view.maximized = !view.maximized)}
		onclose={() => view.toggle(frame)}
	>
		{#snippet actions()}
			{#if view.active === "output" && output.channels.length}
				<select class="p-select sm" aria-label="Output channel" value={output.shown?.id} onchange={(e) => (output.current = e.currentTarget.value)}>
					{#each output.channels as c (c.id)}<option value={c.id}>{c.label}</option>{/each}
				</select>
				<button type="button" class="p-ib sm" aria-label="Clear output" title="Clear output" onclick={() => output.clear()}><Icon name="ban" size={14} class="p-i" /></button>
			{/if}
		{/snippet}
		{#snippet panel(id)}
			{#if id === "terminal"}
				{#if terminal}
					{@render terminal()}
				{:else}
					<div class="p-empty h-full">
						<div class="p-empty-icon"><Icon name="terminal" class="p-i" /></div>
						<div class="p-empty-title">No terminal here</div>
						<div class="p-empty-text">A terminal runs in a project's workspace. Open a project to start one.</div>
					</div>
				{/if}
			{:else if id === "output"}
				{@const shown = output.shown}
				{#if shown?.lines.length}
					<div class="p-mono flex flex-col px-3 py-2 text-(length:--text-sm)/(--lh)" role="log" aria-label="{shown.label} output">
						{#each shown.lines as line, i (i)}
							<div class="flex gap-3" class:p-t-danger={line.level === "error"} class:p-t-warning={line.level === "warn"}>
								<span class="flex-none text-(--text-3)">{time(line.at)}</span>
								<span class="min-w-0 break-words whitespace-pre-wrap">{line.text}</span>
							</div>
						{/each}
					</div>
				{:else}
					<div class="p-empty h-full"><div class="p-empty-text">Nothing has written output yet.</div></div>
				{/if}
			{:else if problems.count}
				<ul class="m-0 list-none p-0" aria-label="Problems">
					{#each problems.all as p, i (i)}
						<li class="flex items-center gap-2 px-3 py-1 hover:bg-(--hover)">
							<Icon name={SEVERITY[p.severity].icon} size={14} class="p-i flex-none {SEVERITY[p.severity].tone}" />
							{#if p.href}<a class="p-link min-w-0 truncate" href={p.href}>{p.message}</a>{:else}<span class="min-w-0 truncate">{p.message}</span>{/if}
							{#if p.file}<span class="p-mono flex-none text-(--text-3)">{p.file}{p.line ? `:${p.line}` : ""}</span>{/if}
							<span class="ml-auto flex-none text-(--text-3)">{p.source}</span>
						</li>
					{/each}
				</ul>
			{:else}
				<div class="p-empty h-full"><div class="p-empty-text">No problems found.</div></div>
			{/if}
		{/snippet}
	</BottomPanel>
{/if}
