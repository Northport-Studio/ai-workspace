<script lang="ts">
	/*
	 * Under a sign-in's panel: the sign-in's own CLI, for when the automatic answers get stuck. Typing in it takes over
	 * from Yard. Shown only while the attempt runs, for the CLIs that sign in on a terminal.
	 */
	import { Button, Icon } from "@yard/shared/ui";
	import type { AgentAccountsState } from "#lib/state/agent-accounts.svelte.ts";
	import Terminal from "#lib/terminal/Terminal.svelte";

	interface Props {
		agents: AgentAccountsState;
	}

	let { agents }: Props = $props();
</script>

{#if agents.canOpenTerminal}
	<div class="mt-[14px] flex flex-col gap-[10px] border-t border-line pt-[12px]" data-login-terminal={agents.terminalOpen ? "open" : "closed"}>
		<div class="flex flex-wrap items-center justify-between gap-[8px]">
			<span class="min-w-0 flex-1 text-(length:--text-sm)/(--lh) text-(--text-2)">
				{agents.terminalOpen ? "Type here to answer it yourself. Yard then stops answering it for you." : "Stuck? Open the sign-in's terminal and answer it yourself."}
			</span>
			{#if agents.terminalOpen}
				<Button variant="ghost" size="sm" onclick={() => agents.setTerminalOpen(false)}>Hide terminal</Button>
			{:else}
				<Button variant="secondary" size="sm" onclick={() => agents.setTerminalOpen(true)}><Icon name="square-terminal" size={16} />Open terminal</Button>
			{/if}
		</div>
		{#if agents.terminalOpen}
			<div class="flex h-[320px] min-h-0 flex-col overflow-hidden rounded-(--r-3) border border-line max-sm:h-[260px]">
				<Terminal workspaceId="ws_agentlogin" container={null} terminalId={agents.loginTerminal} active relayOnly agent />
			</div>
		{/if}
	</div>
{/if}
