<script lang="ts" module>
	export interface LetterAttachment {
		name: string;
		/** "1.2 MB · linked to FJB-212". */
		meta?: string;
		href?: string;
	}
</script>

<script lang="ts">
	import Avatar from "../Avatar.svelte";
	import Icon from "../Icon.svelte";

	/**
	 * A message of a mail thread (Pane's `.p-letter` in `inbox.html`): from, to, when, the text and its attachments.
	 * Collapsed, one line with a snippet; a press opens it. An event (a run, an agent's step) is a quiet line.
	 */
	interface Props {
		from: string;
		/** "mo@example.com to Ada Lind". */
		to?: string | null;
		/** The copied: "cc ops@example.com". */
		cc?: string | null;
		time: string;
		body: string;
		attachments?: readonly LetterAttachment[];
		collapsed?: boolean;
		/** Ours (a reply sent from Yard). */
		outgoing?: boolean;
		/** Waiting to go at a time ("Sends at 09:00"). */
		scheduled?: string | null;
		ontoggle?: () => void;
		onreply?: () => void;
	}

	let { from, to = null, cc = null, time, body, attachments = [], collapsed = false, outgoing = false, scheduled = null, ontoggle, onreply }: Props = $props();
	const snippet = $derived(body.replace(/\s+/g, " ").slice(0, 140));
</script>

<div class={["p-letter", { collapsed, outgoing }]} data-letter>
	{#if collapsed}
		<button type="button" class="p-letter-head" onclick={ontoggle} aria-expanded="false">
			<Avatar name={from} size={20} />
			<span class="p-letter-from">{from}</span>
			<span class="p-letter-snip">{snippet}</span>
			<span class="p-letter-time">{time}</span>
		</button>
	{:else}
		<div class="p-letter-head">
			<Avatar name={from} size={24} />
			<span class="p-letter-from">{from}</span>
			{#if to}<span class="p-letter-to">{to}</span>{/if}
			{#if cc}<span class="p-letter-to">cc {cc}</span>{/if}
			<span class="p-letter-time">{scheduled ?? time}</span>
			{#if onreply}<button type="button" class="p-ib sm" aria-label="Reply" title="Reply" onclick={onreply}><Icon name="reply" class="p-i" /></button>{/if}
			{#if ontoggle}<button type="button" class="p-ib sm" aria-label="Collapse" title="Collapse" onclick={ontoggle}><Icon name="chevron-up" class="p-i" /></button>{/if}
		</div>
		<div class="p-letter-body">
			<p>{body}</p>
			{#each attachments as a (a.name)}
				<div class="p-letter-attach">
					<Icon name="paperclip" class="p-i" />
					<div class="p-row-main"><span>{a.name}</span>{#if a.meta}<span class="p-c3 p-sm">{a.meta}</span>{/if}</div>
					{#if a.href}<a class="p-ib sm" href={a.href} aria-label="Download {a.name}" download><Icon name="download" class="p-i" /></a>{/if}
				</div>
			{/each}
		</div>
	{/if}
</div>

<style>
	button.p-letter-head {
		width: 100%;
		border: 0;
		background: none;
		font: inherit;
		color: inherit;
		text-align: left;
		cursor: pointer;
	}
	.p-letter-body p {
		white-space: pre-wrap;
		margin: 0;
	}
</style>
