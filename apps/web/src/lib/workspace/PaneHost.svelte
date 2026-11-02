<script lang="ts">
	/*
	 * A part of the window that things open in: its content, and the stack of what was opened over it. A reference clicked
	 * in it opens here; what is under it stays mounted, with its scroll and what was typed.
	 */
	import type { Snippet } from "svelte";
	import { tick } from "svelte";
	import { ConfirmDialog, PaneOverlay } from "@yard/shared/ui";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import PaneContent from "./PaneContent.svelte";
	import { paneMessage, type PaneStack } from "./pane.svelte.ts";

	interface Props {
		pane: PaneStack;
		session: WorkspaceSession;
		base: string;
		children: Snippet;
		/** The host's own layout: a column that fills what it is in. */
		class?: string;
	}

	let { pane, session, base, children, class: klass = "" }: Props = $props();
	let host = $state<HTMLElement | null>(null);
	const crumbs = $derived(pane.entries.map((entry) => ({ key: entry.key, label: entry.title })));

	// What was opened has the focus: Esc and Tab are for it.
	$effect(() => {
		if (!pane.top) return;
		void tick().then(() => host?.querySelector<HTMLElement>(":scope > [data-pane-overlay]")?.focus());
	});

	function message(event: MessageEvent) {
		const said = paneMessage(event);
		if (!said || !host) return;
		const mine = [...host.querySelectorAll("iframe")].some((frame) => frame.contentWindow === event.source);
		if (!mine) return;
		if (said.yardPane === "back") pane.back();
		else if (said.href && !pane.openHref(said.href, said.title)) void pane.show({ kind: "url", id: said.href }, said.href);
	}
</script>

<svelte:window onkeydown={pane.keydown} onmessage={message} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div bind:this={host} class={["relative flex min-h-0 min-w-0 flex-1 flex-col", klass]} onclickcapture={pane.click} data-pane-host>
	<div class="contents" inert={pane.open}>{@render children()}</div>
	{#if pane.open}
		<PaneOverlay {crumbs} onback={pane.back} onclose={pane.close} onexpand={pane.expand} onjump={pane.jump}>
			{#each pane.entries as entry (entry.key)}
				<div class={["min-h-0 min-w-0 flex-1 flex-col", entry === pane.top ? "flex" : "hidden"]} data-pane-entry={entry.view}>
					<PaneContent {entry} {session} {base} ondirty={(dirty) => pane.setDirty(entry.key, dirty)} />
				</div>
			{/each}
		</PaneOverlay>
	{/if}
</div>

{#if pane.leaving}
	<ConfirmDialog title="Discard unsaved changes?" body="The open file has changes that are not saved. Leaving drops them." confirmLabel="Discard changes" tone="danger" onconfirm={() => pane.confirmLeave()} oncancel={() => (pane.leaving = null)} />
{/if}
