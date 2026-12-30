<script lang="ts">
	/* The one prompt a member with no account bound here sees: an account of theirs to bind, or where to sign one in. */
	import { Banner, Button, Icon, IconButton, Select } from "@yard/shared/ui";
	import type { AgentChoiceState } from "#lib/chat/agent-choice.svelte.ts";
	import { bindPromptClosed, closeBindPrompt } from "./bind-prompt.ts";
	import type { CrewState } from "./crew.svelte.ts";

	interface Props {
		workspaceId: string;
		/** The workspace's crew, made by the page: whether an account of mine is bound here. */
		crew: CrewState;
		agent: AgentChoiceState;
		toast: (text: string, tone?: "default" | "error") => void;
	}

	let { workspaceId, crew, agent, toast }: Props = $props();
	$effect(() => void crew.load());
	// svelte-ignore state_referenced_locally
	let closed = $state(bindPromptClosed(workspaceId)); // ui-state: "Not now" pressed, here or before in this browser
	const options = $derived(agent.accounts.accounts.filter((account) => account.status === "active").map((account) => ({ value: account.id, label: account.label })));
	let picked = $state(""); // ui-state: the choice picked, before it is bound
	const shown = $derived(!closed && crew.loaded && agent.accounts.loaded && crew.accounts.length === 0);
	function close() {
		closed = true;
		closeBindPrompt(workspaceId);
	}
</script>

{#if shown}
	<Banner tone="info" data-bind-prompt="">
		<span class="flex flex-wrap items-center gap-x-3 gap-y-2">
			<span class="min-w-[min(100%,240px)] flex-1">Agents here run on your own account. Bind one to this workspace.</span>
			{#if options.length}
				<!-- Bind stays beside its account: on a phone the select gives up width, it never drops Bind to a row of its own. -->
				<span class="flex min-w-0 max-w-full items-center gap-2 max-sm:w-full">
					<span class="w-[220px] min-w-0 max-sm:flex-1"><Select label="Your account" hideLabel full value={picked} placeholder="Your account" options={options} disabled={crew.busy} onchange={(value) => (picked = value)} /></span>
					<Button size="sm" disabled={!picked || crew.busy} onclick={() => void crew.bindOne(picked).then((ok) => ok && toast("Bound to this workspace"))}><span data-bind-prompt-bind>Bind</span></Button>
				</span>
			{:else}
				<a class="text-(length:--text-sm)/(--lh) font-medium text-current underline" href="/account#agents">Sign an account in</a>
			{/if}
		</span>
		{#snippet action()}<IconButton label="Not now" onclick={close}><Icon name="x" size={16} /></IconButton>{/snippet}
	</Banner>
{/if}
