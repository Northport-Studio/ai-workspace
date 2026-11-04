<script lang="ts">
	/* The one prompt a member with no account bound here sees: an account of theirs to bind, or where to sign one in. */
	import { Button, Icon, IconButton, Select } from "@yard/shared/ui";
	import type { AgentChoiceState } from "#lib/chat/agent-choice.svelte.ts";
	import { CrewState } from "./crew.svelte.ts";

	interface Props {
		workspaceId: string;
		agent: AgentChoiceState;
		toast: (text: string, tone?: "default" | "error") => void;
	}

	let { workspaceId, agent, toast }: Props = $props();
	// svelte-ignore state_referenced_locally
	const crew = new CrewState({ workspaceId, toast });
	$effect(() => void crew.load());
	const KEY = "yard:bind-prompt-closed";
	const read = () => {
		try {
			return !!localStorage.getItem(`${KEY}:${workspaceId}`);
		} catch {
			return false;
		}
	};
	let closed = $state(read());
	const options = $derived(agent.accounts.accounts.filter((account) => account.status === "active").map((account) => ({ value: account.id, label: account.label })));
	let picked = $state("");
	const shown = $derived(!closed && crew.loaded && agent.accounts.loaded && crew.accounts.length === 0);
	function close() {
		closed = true;
		try {
			localStorage.setItem(`${KEY}:${workspaceId}`, "1");
		} catch {
			// It asks again in this browser.
		}
	}
</script>

{#if shown}
	<div class="flex flex-wrap items-center gap-2 rounded-panel border border-line bg-surface px-3 py-2" data-bind-prompt>
		<Icon name="user" size={16} class="flex-none text-fg-muted" />
		<span class="min-w-[min(100%-24px,240px)] flex-1 text-small text-fg">Agents here run on your own account. Bind one to this workspace.</span>
		{#if options.length}
			<span class="w-[220px] max-w-full flex-none"><Select label="Your account" hideLabel full value={picked} placeholder="Your account" options={options} disabled={crew.busy} onchange={(value) => (picked = value)} /></span>
			<Button size="sm" disabled={!picked || crew.busy} onclick={() => void crew.bindOne(picked).then((ok) => ok && toast("Bound to this workspace"))}><span data-bind-prompt-bind>Bind</span></Button>
		{:else}
			<a class="text-small font-medium text-fg underline" href="/account#agents">Sign an account in</a>
		{/if}
		<IconButton label="Not now" size={28} onclick={close}><Icon name="close" size={14} /></IconButton>
	</div>
{/if}
