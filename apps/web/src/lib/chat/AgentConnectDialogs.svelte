<script lang="ts">
	/*
	 * Connecting an agent without leaving the chat: the menu behind "Use an API key", and the same sign-in and
	 * add-key dialogs as under Account → Agents.
	 */
	import { AgentAddPanel, AgentLoginPanel, Button, DialogBody, DialogHeader, Icon, Menu, MenuItem, Modal } from "@yard/shared/ui";
	import { API_KEY_HINT } from "#lib/state/agent-accounts.svelte.ts";
	import Terminal from "#lib/terminal/Terminal.svelte";
	import { copyText } from "#lib/state/nav.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import type { ChatActionsState } from "./chat-actions.svelte.ts";

	interface Props {
		state: ChatActionsState;
		/** The organization's Runners page: a sign-in runs on one of its runners. */
		runnersHref: string;
	}

	let { state, runnersHref }: Props = $props();

	const agents = $derived(state.accounts);
	/** Agents that can run on a key (the scripted test agent cannot). */
	const keyed = $derived(state.agentChoices.filter((agent) => API_KEY_HINT[agent.provider]));

	async function signedIn() {
		const name = agents.loginAgentName;
		await agents.cancel();
		toasts.show(`Signed in to ${name}`);
	}

	async function submitKey() {
		const account = await agents.submitKey();
		if (account) toasts.show(`${agents.agentName(account.provider)} now has an API key`);
	}

	async function copyUserCode(text: string) {
		if (await copyText(text)) toasts.show("Code copied");
		else toasts.show("Copy failed. Select the code and copy it by hand.", "error");
	}
</script>

{#if state.keyMenu}
	<Menu anchor={state.keyMenu} placement="bottom-end" width={220} label="Use an API key for" onclose={() => (state.keyMenu = null)}>
		{#each keyed as agent (agent.provider)}
			<MenuItem onselect={() => state.useKey(agent.provider)}>{agent.name}</MenuItem>
		{/each}
	</Menu>
{/if}

{#if agents.login}
	<Modal label="Sign in to {agents.loginAgentName}" width={agents.terminalOpen ? 720 : 480} onclose={() => agents.cancel()}>
		<DialogHeader title="Sign in to {agents.loginAgentName}" description="The agent's own sign-in runs on one of your runners. Nothing is typed into Yard except the code." />
		<DialogBody>
			<div class="pb-[8px] pt-[6px]">
				<AgentLoginPanel
					agentName={agents.loginAgentName}
					state={agents.login}
					code={agents.code}
					stale={agents.stale}
					busy={agents.busy}
					runnersHref={agents.needsRunner ? runnersHref : undefined}
					oncodechange={(value) => agents.setCode(value)}
					onsubmit={() => agents.submitCode()}
					onrestart={(runnerId) => agents.login && agents.signIn(agents.login.accountId, runnerId)}
					oncancel={() => agents.cancel()}
					ondone={signedIn}
					oncopy={copyUserCode}
				/>
				<!-- The sign-in's own CLI, for when the automatic answers get stuck: typing in it takes over from Yard. -->
				{#if agents.canOpenTerminal}
					<div class="mt-[14px] flex flex-col gap-[10px] border-t border-line pt-[12px]" data-login-terminal={agents.terminalOpen ? "open" : "closed"}>
						<div class="flex flex-wrap items-center justify-between gap-[8px]">
							<span class="min-w-0 flex-1 text-small text-fg-muted">
								{agents.terminalOpen ? "Type here to answer it yourself. Yard then stops answering it for you." : "Stuck? Open the sign-in's terminal and answer it yourself."}
							</span>
							{#if agents.terminalOpen}
								<Button variant="ghost" size="sm" onclick={() => agents.setTerminalOpen(false)}>Hide terminal</Button>
							{:else}
								<Button variant="secondary" size="sm" onclick={() => agents.setTerminalOpen(true)}><Icon name="terminal" size={16} />Open terminal</Button>
							{/if}
						</div>
						{#if agents.terminalOpen}
							<div class="flex h-[320px] min-h-0 flex-col overflow-hidden rounded-panel border border-line max-sm:h-[260px]">
								<Terminal workspaceId="ws_agentlogin" container={null} terminalId={agents.loginTerminal} active relayOnly />
							</div>
						{/if}
					</div>
				{/if}
			</div>
		</DialogBody>
	</Modal>
{/if}

{#if agents.adding}
	{@const adding = agents.adding}
	{@const agentName = agents.agentName(adding.provider)}
	<Modal label="Add {agentName}" width={580} onclose={() => agents.cancelAdd()}>
		<DialogHeader title="Add {agentName}" description="Sign in with your account, or let it run on an API key." />
		<DialogBody>
			<div class="pb-[8px] pt-[6px]">
				<AgentAddPanel
					{agentName}
					keyHint={API_KEY_HINT[adding.provider] ?? ""}
					apiKey={agents.apiKey}
					error={agents.keyError}
					busy={agents.busy}
					oninput={(value) => agents.setApiKey(value)}
					onsubmit={submitKey}
					onsignin={() => agents.signInInstead()}
					oncancel={() => agents.cancelAdd()}
				/>
			</div>
		</DialogBody>
	</Modal>
{/if}
