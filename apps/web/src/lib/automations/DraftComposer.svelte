<script lang="ts">
	/*
	 * The draft composer under the automations list (A60, round 3): the shared Composer with a sentence for an agent,
	 * which writes the flow to the project's `.yard/automations/` folder. "Draft the flow" (⌘↵) starts it; nothing
	 * runs until someone turns it on. Stateless: `draft.svelte.ts`.
	 */
	import Composer from "#lib/composer/Composer.svelte";

	interface Props {
		value: string;
		/** Where the flow is written: "shed/.yard/automations/". */
		folder: string;
		busy?: boolean;
		/** The last draft, to show it again. */
		last?: { title: string; onopen: () => void } | null;
		oninput: (text: string) => void;
		ondraft: () => void;
	}

	let { value, folder, busy = false, last = null, oninput, ondraft }: Props = $props();
	const ready = $derived(!!value.trim() && !busy);
</script>

<div class="draft" data-automation-draft>
	<Composer
		{value}
		placeholder="Describe an automation, e.g. every Friday collect playtest feedback into a doc"
		label="Describe the automation"
		sources={[]}
		model={null}
		submitLabel="Draft the flow"
		submitIcon="bot"
		sendOn="mod-enter"
		{busy}
		{ready}
		oninput={(v) => oninput(v)}
		onSubmit={() => ready && ondraft()}
	>
		{#snippet tools()}
			<span class="p-c3 p-sm p-ell where">writes to <span class="p-mono">{folder}</span></span>
			{#if last}<button type="button" class="p-chip last" data-type="automation" onclick={last.onopen} title="The last draft"><span class="p-ell">{last.title}</span></button>{/if}
		{/snippet}
	</Composer>
	<div class="p-c3 p-sm note">The draft shows in the list at once, with the agent's chat beside it. Nothing runs until you turn it on.</div>
</div>

<style>
	.draft {
		display: flex;
		flex-direction: column;
	}
	.draft :global(.p-composer) {
		margin: 0;
	}
	.where {
		min-width: 0;
	}
	.last {
		flex: 0 1 180px;
		min-width: 0;
	}
	.note {
		margin: 6px 2px 0;
	}
	/* On a phone the send is the view's one primary: a 44px touch target. */
	@media (max-width: 599px) {
		.draft :global([data-composer-send]) {
			min-height: 44px;
		}
	}
</style>
