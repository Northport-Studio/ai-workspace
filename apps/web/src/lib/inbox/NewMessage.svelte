<script lang="ts">
	import { AgentMark, agentMarkFor, Avatar, BottomSheet, Button, Checkbox, Modal, Segmented, type AgentAccountChoice } from "@yard/shared/ui";
	import Composer from "#lib/composer/Composer.svelte";
	import { composerProps } from "#lib/composer/composer.svelte.ts";
	import type { InboxSystem, NewMessageTo } from "./inbox.svelte.ts";

	/**
	 * New message (W32): to an agent (its DM in Chat) or to people on the team (a DM with them), written in the shared
	 * composer (files, the agent to ask). Sending opens the conversation in Chat. A dialog on a desktop, a sheet on a
	 * phone.
	 */
	interface Props {
		inbox: InboxSystem;
		phone?: boolean;
		onclose: () => void;
	}

	let { inbox, phone = false, onclose }: Props = $props();

	// ui-state: who the draft goes to and its text, until it is sent or dropped
	let to = $state<"agent" | "people">("agent");
	// ui-state: the agent picked
	let agent = $state<string | null>(null);
	// ui-state: the people picked
	let people = $state<Set<string>>(new Set());

	const me = $derived(inbox.deps.me()?.id);
	const team = $derived(inbox.deps.people().filter((p) => p.id !== me));
	const chosenAgent = $derived(agent ?? inbox.agents[0]?.accountId ?? null);
	const target = $derived<NewMessageTo | null>(to === "agent" ? (chosenAgent ? { kind: "agent", accountId: chosenAgent } : null) : people.size ? { kind: "people", ids: [...people] } : null);

	async function send() {
		if (!target) return;
		if (await inbox.sendDraft(target)) onclose();
	}

	const accounts = $derived(inbox.agents.map((a): AgentAccountChoice & { id: string } => ({ id: a.accountId, agent: a.provider, account: a.label })));
	const model = $derived.by(() => {
		const value = accounts.find((a) => a.id === chosenAgent);
		if (to !== "agent" || !value) return null;
		return { value, accounts, showAccount: accounts.length > 1, onchange: (v: AgentAccountChoice) => (agent = accounts.find((a) => a.agent === v.agent && a.account === v.account)?.id ?? agent) };
	});

	function toggle(id: string) {
		const next = new Set(people);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		people = next;
	}
</script>

{#snippet body()}
	<div class="body" data-new-message>
		<Segmented size="sm" items={[{ value: "agent", label: "An agent", icon: "bot" }, { value: "people", label: "The team", icon: "users" }]} value={to} onchange={(v) => (to = v as "agent" | "people")} label="To" />
		<div class="who" role="group" aria-label="To">
			{#if to === "agent"}
				{#each inbox.agents as a (a.accountId)}
					<button type="button" class={["p-row", { "is-selected": chosenAgent === a.accountId }]} aria-pressed={chosenAgent === a.accountId} onclick={() => (agent = a.accountId)} data-agent={a.accountId}>
						<AgentMark {...agentMarkFor(a.provider)} size="sm" /><span class="p-row-title">{a.label}</span>
					</button>
				{:else}
					<p class="p-c3 p-sm">No agent is connected yet. Connect one in Settings → Agents.</p>
				{/each}
			{:else}
				{#each team as p (p.id)}
					<label class="p-row person">
						<Checkbox checked={people.has(p.id)} label={p.name} onchange={() => toggle(p.id)} />
						<Avatar name={p.name} seed={p.id} size={20} /><span class="p-row-title">{p.name}</span>
					</label>
				{:else}
					<p class="p-c3 p-sm">Nobody else is in the org yet.</p>
				{/each}
			{/if}
		</div>
		<Composer
			{...composerProps(inbox.draft)}
			onSubmit={() => void send()}
			sources={inbox.workspaceOf(null) ? ["upload"] : []}
			{model}
			busy={inbox.draft.sending || inbox.busy}
			ready={!!target && inbox.draft.canSend}
			placeholder={to === "agent" ? "What should it do?" : "Write a message"}
			label="Message"
			submitLabel="Send"
			autofocus
		/>
		<div class="foot">
			<Button variant="ghost" onclick={onclose}>Cancel</Button>
		</div>
	</div>
{/snippet}

{#if phone}
	<BottomSheet label="New message" title="New message" {onclose}>{@render body()}</BottomSheet>
{:else}
	<Modal label="New message" width={480} {onclose}>
		<h2 class="p-h3 title">New message</h2>
		{@render body()}
	</Modal>
{/if}

<style>
	.title {
		margin: 0;
		padding: 16px 16px 0;
	}
	.body {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 16px;
	}
	.who {
		display: flex;
		flex-direction: column;
		max-height: 220px;
		overflow: auto;
	}
	.who button {
		border: 0;
		background: none;
		font: inherit;
		color: inherit;
		text-align: left;
		cursor: pointer;
		min-height: 44px;
	}
	.person {
		min-height: 44px;
		cursor: pointer;
	}
	.foot {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
	}
</style>
