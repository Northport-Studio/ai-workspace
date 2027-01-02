<script lang="ts" module>
	import type { Snippet } from "svelte";
	import type { IconName } from "../icons.ts";
	import type { ObjectType } from "../objects/types.ts";

	export interface ThreadField {
		label: string;
		value: string;
		icon?: IconName;
		/** A chip instead of text (About: the item). */
		chip?: { type: ObjectType; id?: string; title?: string; href?: string } | null;
	}
	export interface ThreadLink {
		ref: string;
		type: ObjectType;
		id?: string;
		title: string;
		href?: string;
	}
	/** An offer the thread carries: Approve, an answer to pick, Retry, Confirm. */
	export interface ThreadOffer {
		id: string;
		label: string;
		kind: "approve_diff" | "answer" | "confirm_proposal" | "retry" | "open";
		options?: readonly string[];
		/** Taken: who and what ("Approved by Ada"). */
		done?: string | null;
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import Select from "../controls/Select.svelte";
	import ObjectChip from "../objects/ObjectChip.svelte";
	import DropTarget from "../dnd/DropTarget.svelte";
	import type { DragItem } from "../dnd/item.ts";
	import type { DropState } from "../dnd/zones.ts";

	/**
	 * What a thread is and what to do about it (Pane's `.p-iteminfo` in `inbox.html`): where it came from, its shared
	 * status, its fields (About, Reply due, Owner), the linked bar (chips with unlink, Link object), the offers that can
	 * be taken inline, and the thread's own actions.
	 */
	interface Props {
		source: { label: string; icon: IconName };
		/** After the source: "via fjord@example.com · filed in Fjord Bikes". */
		via?: string | null;
		status: string;
		statuses: readonly { value: string; label: string }[];
		fields?: readonly ThreadField[];
		links?: readonly ThreadLink[];
		offers?: readonly ThreadOffer[];
		/** An offer is being taken. */
		busy?: boolean;
		onstatus?: (value: string) => void;
		onunlink?: (ref: string) => void;
		onlink?: () => void;
		/** Given, the linked bar is a drop zone (`.p-drop`): things dropped on it are linked. */
		ondroplink?: (items: DragItem[]) => void;
		/** The drop zone's look while something is dragged. */
		dropState?: DropState;
		/** `answer` passes the choice. */
		ontake?: (id: string, answer?: string) => void;
		/** More buttons in the actions row, before Done. */
		actions?: Snippet;
		ondone?: () => void;
		/** Only what to do about it: its offers and actions, without the status, the fields and the linked bar. */
		brief?: boolean;
	}

	let { brief = false, source, via = null, status, statuses, fields = [], links = [], offers = [], busy = false, onstatus, onunlink, onlink, ondroplink, dropState = "idle", ontake, actions, ondone }: Props = $props();
	const OFFER_ICON: Record<ThreadOffer["kind"], IconName> = { approve_diff: "check", answer: "message-circle", confirm_proposal: "check", retry: "rotate-ccw", open: "external-link" };
</script>

<div class="p-iteminfo" data-thread-info>
	<div class="p-iteminfo-head">
		<span class="p-src"><Icon name={source.icon} class="p-i" />{source.label}</span>
		{#if via}<span class="p-ell">{via}</span>{/if}
		{#if !brief}<span class="p-ml-auto"><Select size="sm" value={status} options={statuses.map((s) => ({ ...s }))} label="Status" hideLabel onchange={(v) => onstatus?.(v)} /></span>{/if}
	</div>
	{#if fields.length && !brief}
		<div class="p-iteminfo-fields">
			{#each fields as f (f.label)}
				<div class="p-iteminfo-field">
					<span class="p-label">{f.label}</span>
					<span class="v">
						{#if f.chip}<ObjectChip type={f.chip.type} id={f.chip.id} title={f.chip.title} href={f.chip.href} />{:else}{#if f.icon}<Icon name={f.icon} class="p-i p-c3" />{/if}{f.value}{/if}
					</span>
				</div>
			{/each}
		</div>
	{/if}
	{#if offers.length}
		<div class="offers" data-offers>
			{#each offers as o (o.id)}
				{#if o.done}
					<span class="p-c3 p-sm" data-offer={o.id} data-done><Icon name="circle-check" class="p-i sm" /> {o.done}</span>
				{:else if o.kind === "answer" && o.options?.length}
					<span class="p-sm">{o.label}</span>
					{#each o.options as choice (choice)}
						<Button size="sm" disabled={busy} data-offer={o.id} data-answer={choice} onclick={() => ontake?.(o.id, choice)}>{choice}</Button>
					{/each}
				{:else}
					<Button size="sm" variant={o.kind === "approve_diff" || o.kind === "confirm_proposal" ? "primary" : "secondary"} icon={OFFER_ICON[o.kind]} disabled={busy} data-offer={o.id} onclick={() => ontake?.(o.id)}>{o.label}</Button>
				{/if}
			{/each}
		</div>
	{/if}
	{#snippet linkbar()}
		<span class="p-label p-hstack"><Icon name="link" class="p-i sm" /> Linked</span>
		<span class="p-chips">
			{#each links as l (l.ref)}
				<ObjectChip type={l.type} id={l.id} title={l.title} href={l.href} data-ref={l.ref} onremove={onunlink ? () => onunlink(l.ref) : undefined} />
			{:else}
				<span class="p-c3 p-sm">Nothing yet</span>
			{/each}
		</span>
		{#if onlink}<Button size="sm" variant="ghost" icon="plus" class="p-linkbar-add" onclick={onlink}>Link object</Button>{/if}
	{/snippet}
	{#if brief}
		<!-- The linked bar is in the details. -->
	{:else if ondroplink}
		<DropTarget label="the thread" hint="Drop to link" hintIcon="link" state={dropState} onDrop={ondroplink} class="p-linkbar" data-linkbar>{@render linkbar()}</DropTarget>
	{:else}
		<div class="p-linkbar" data-linkbar>{@render linkbar()}</div>
	{/if}
	{#if actions || ondone}
		<div class="p-iteminfo-actions">
			{@render actions?.()}
			{#if ondone}<Button size="sm" variant="ghost" icon="circle-check" class="p-ml-auto" onclick={ondone}>Done</Button>{/if}
		</div>
	{/if}
</div>

<style>
	.offers {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		padding: 8px 12px;
		border-top: 1px solid var(--line);
	}
</style>
