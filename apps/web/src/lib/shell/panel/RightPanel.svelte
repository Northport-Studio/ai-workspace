<script lang="ts">
	import { Button, EmptyState, Icon, Inspector, KeyValue, RightPanel } from "@yard/shared/ui";
	import ObjectCommentsView from "#lib/comments/ObjectCommentsView.svelte";
	import FilePicker from "#lib/files/FilePicker.svelte";
	import { RIGHT_PANEL } from "../frame.svelte.ts";
	import Ask from "./Ask.svelte";
	import type { AskSession } from "#lib/ask/ask-panel.svelte.ts";
	import type { PanelComments } from "./comments.svelte.ts";
	import type { PanelState } from "./panel.svelte.ts";
	import type { ChromeSlots } from "./slots.svelte.ts";

	/**
	 * The shell's right panel (plan F39, Pane's `RightPanel`): Ask, and for the page's object its Chat, Inspector,
	 * Activity and Comments, then the `panel.tab` slot's tabs. A column beside the main area (resizable, its width kept
	 * per app), or the body of a sheet under 900px (`sheet`: no resize, the full width).
	 */
	interface Props {
		panel: PanelState;
		ask: AskSession;
		comments: PanelComments;
		slots: ChromeSlots;
		userId: string | null;
		/** The org and project in view: Ask shows that project's chat. */
		place: string;
		sheet?: boolean;
		/** Esc in the panel: the keyboard back to the page. */
		onescape?: () => void;
	}

	let { panel: ps, ask, comments, slots, userId, place, sheet = false, onescape }: Props = $props();

	const object = $derived(ps.object);
	const when = (iso: string) => new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
</script>

<div class={["rp", { sheet }]} data-mount="right-panel">
	<RightPanel
		label="Right panel"
		tabs={ps.tabs}
		active={ps.tab}
		width={ps.width}
		min={RIGHT_PANEL.min}
		max={RIGHT_PANEL.max}
		onSelect={(id) => ps.select(id)}
		onToggle={() => ps.close()}
		onResize={sheet ? undefined : (px) => ps.setWidth(px)}
		onEscape={onescape}
	>
		{#snippet panel(id)}
			{#if id === "ask"}
				<Ask {ask} focus={ps.focusAsk} {place} />
			{:else if id === "chat"}
				{#if object?.chat}
					{@render object.chat()}
				{:else}
					<EmptyState title="No conversation yet" icon="message-square">
						Talk about {object?.title ?? "this"} with your team here. Until it has a thread, ask your agent.
						{#snippet action()}<Button size="sm" onclick={() => ps.select("ask")}>Ask instead</Button>{/snippet}
					</EmptyState>
				{/if}
			{:else if id === "inspector" && object}
				<Inspector sections={[{ id: "props", title: "Properties", open: true }, { id: "about", title: "About", open: true }]}>
					{#snippet section(sid)}
						{#if sid === "props"}
							{#if object.props?.length}<KeyValue rows={object.props} layout={ps.width < 340 ? "stack" : "grid"} />{:else}<p class="p-c3 note">No properties.</p>{/if}
						{:else}
							<KeyValue rows={[{ key: "Kind", value: object.kind }, { key: "Id", value: object.ref?.replace(/^[a-z-]+:/, "") ?? object.id, mono: true }]} />
						{/if}
					{/snippet}
				</Inspector>
			{:else if id === "activity" && object}
				{#if object.activity?.length}
					<div class="p-activity-list" data-panel="activity">
						{#each object.activity as entry (entry.id)}
							<div class="p-activity"><Icon name="history" class="p-i" /><span class="p-ell"><b>{entry.who}</b> {entry.text}</span><span>{when(entry.at)}</span></div>
						{/each}
					</div>
				{:else}
					<EmptyState title="No activity" icon="activity">What happens to {object.title} shows here.</EmptyState>
				{/if}
			{:else if id === "comments" && object}
				<div class="comments" data-panel="comments">
					<ObjectCommentsView comments={comments.system} title={object.title} members={comments.members} me={userId ?? undefined} canWrite={!!userId} onfromfiles={(key) => comments.fromFiles(key)} />
				</div>
				<FilePicker picker={comments.picker} />
			{:else}
				{@const slot = slots.tabs.find((t) => `slot:${t.key}` === id)}
				{#if slot}{@render slot.body()}{/if}
			{/if}
		{/snippet}
	</RightPanel>
</div>

<style>
	.rp {
		display: flex;
		flex: 1;
		min-height: 0;
		min-width: 0;
	}
	.rp > :global(div) {
		flex: 1;
		min-width: 0;
	}
	.rp :global(.p-rpanel) {
		width: auto;
		flex: 1;
		min-width: 0;
		border-left: 0;
	}
	/* Level with the tab strip beside it. */
	.rp:not(.sheet) :global(.p-rpanel > .p-tabs) {
		height: 44px;
	}
	.rp :global(.p-rpanel-body) {
		display: flex;
		flex-direction: column;
	}
	.sheet {
		height: 100%;
	}
	.comments {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
	.note {
		margin: 0;
		padding: 8px 12px;
	}
</style>
