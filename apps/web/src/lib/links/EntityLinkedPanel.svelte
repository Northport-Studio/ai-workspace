<script lang="ts">
	/*
	 * The Linked panel of a task, a cycle or a calendar entry: what it links to, what links to it, what is attached
	 * (by a drop or the picker, and detached again), and its comment threads with a field to start one.
	 */
	import { Button, CommentThread, LinkedPanel, type AttachItem, type LinkedRow } from "@yard/shared/ui";
	import { newThreadProps, threadProps } from "#lib/comments/thread-items.ts";
	import type { EntityLinked } from "./entity-linked.svelte.ts";
	import LinkedAttach from "./LinkedAttach.svelte";

	interface Props {
		state: EntityLinked;
		/** What the thing is called, for the picker's title. */
		title: string;
		canEdit: boolean;
		/** The reader, who may delete their own comments. */
		me: string;
		/** The place's own things, offered first in the picker. */
		own?: readonly AttachItem[];
		onopen?: (row: LinkedRow) => void;
		class?: string;
	}

	let { state, title, canEdit, me, own = [], onopen, class: klass = "" }: Props = $props();

	const linked = $derived(state.linked);
	const opts = $derived({ members: state.people.or([]), me });
</script>

<div class={klass} data-entity-linked={state.key}>
	<LinkedPanel
		outgoing={linked.outgoing}
		incoming={linked.incoming}
		attached={linked.attached}
		loading={linked.loading}
		{canEdit}
		dropping={linked.dropping}
		{onopen}
		ondetach={(row) => void linked.detach(row)}
		onattach={() => linked.pick()}
		subscribed={linked.subscription ? linked.subscription.subscribed : undefined}
		subscribedWhy={linked.subscribedWhy}
		onsubscribe={(on) => void linked.setSubscribed(on)}
		{...canEdit ? linked.drop : {}}
	>
		{#snippet comments()}
			{#each state.threads as thread (thread.id)}
				<CommentThread {...threadProps(state.comments, thread, { ...opts, canWrite: canEdit })} />
			{/each}
			{#if state.comments.error}<p class="text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{state.comments.error}</p>{/if}
			{#if canEdit}
				{#if state.commenting}
					<CommentThread {...newThreadProps(state.comments, `new:${state.key}`, () => state.anchor(), { ...opts, onstarted: () => (state.commenting = false) })} />
				{:else}
					<div class="flex gap-2">
						<Button variant="ghost" size="sm" onclick={() => (state.commenting = true)} data-entity-comment>Comment</Button>
					</div>
				{/if}
			{:else if !state.threads.length}
				<p class="text-(length:--text-sm)/(--lh) text-fg-subtle">No comments.</p>
			{/if}
		{/snippet}
	</LinkedPanel>
	<LinkedAttach {linked} target={title} {own} />
</div>
