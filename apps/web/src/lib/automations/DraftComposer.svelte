<script lang="ts">
	/*
	 * The draft composer under the automations list (A60): a sentence for an agent, which writes the flow to the
	 * project's `.yard/automations/` folder. "Draft the flow" starts it; nothing runs until someone turns it on.
	 * Stateless: `draft.svelte.ts`.
	 */
	import { Button, Icon } from "@yard/shared/ui";

	interface Props {
		value: string;
		/** Where the flow is written: "shed/.yard/automations/". */
		folder: string;
		busy?: boolean;
		/** The item of the last draft ("SHED-61"), with its page. */
		last?: { key: string; href: string } | null;
		oninput: (text: string) => void;
		ondraft: () => void;
	}

	let { value, folder, busy = false, last = null, oninput, ondraft }: Props = $props();
	const empty = $derived(!value.trim());
</script>

<div class="p-card composer" data-automation-draft>
	<div class="head p-c2"><Icon name="bot" size="sm" />Describe an automation and Claude drafts it. It writes to <code class="p-mono">{folder}</code></div>
	<textarea
		class="p-input input"
		rows="2"
		placeholder="Every morning at 9, check the site is up and post in #shed if it is not"
		aria-label="Describe the automation"
		{value}
		oninput={(e) => oninput(e.currentTarget.value)}
		onkeydown={(e) => {
			if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !empty) {
				e.preventDefault();
				ondraft();
			}
		}}
	></textarea>
	<div class="p-hstack gap-2 foot">
		<span class="p-c3 hint">Nothing runs until you turn it on</span>
		{#if last}<a class="p-chip" data-type="issue" href={last.href}><span class="p-chip-id">{last.key}</span></a>{/if}
		<span class="grow"></span>
		<Button variant="primary" size="sm" icon="bot" disabled={empty || busy} loading={busy} onclick={ondraft} data-automation-draft-send>Draft the flow</Button>
	</div>
</div>

<style>
	.composer {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 12px;
	}
	.head {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: var(--text-sm);
	}
	.input {
		resize: vertical;
		min-height: 56px;
		height: auto;
		padding: 8px 10px;
		font: inherit;
	}
	.foot {
		align-items: center;
	}
	.hint {
		font-size: var(--text-sm);
	}
	.grow {
		flex: 1;
	}
</style>
