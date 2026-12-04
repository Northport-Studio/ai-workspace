<script lang="ts">
	/*
	 * Signing in to an agent and adding (or replacing) its API key: the same two dialogs from the chat ("Connect") and
	 * from Account → Agents.
	 */
	import { AgentAddPanel, AgentLoginPanel, DialogBody, DialogHeader, Modal } from "@yard/shared/ui";

	import type { AgentAccountsState } from "#lib/state/agent-accounts.svelte.ts";
	import AgentLoginTerminal from "./AgentLoginTerminal.svelte";

	interface Props {
		agents: AgentAccountsState;
		/** The organization's Runners page: a sign-in runs on one of its runners. */
		runnersHref: string;
		/** The sign-in finished. */
		onsignedin: () => void;
		/** "Add key" was pressed. */
		onsubmitkey: () => void;
		oncopy: (text: string) => void;
	}

	let { agents, runnersHref, onsignedin, onsubmitkey, oncopy }: Props = $props();
</script>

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
					ondone={onsignedin}
					{oncopy}
				/>
				<AgentLoginTerminal {agents} />
			</div>
		</DialogBody>
	</Modal>
{/if}

{#if agents.adding}
	{@const adding = agents.adding}
	{@const agentName = agents.agentName(adding.provider)}
	{@const title = adding.replace ? `Replace the key of ${adding.replace.label}` : `Add ${agentName}`}
	<Modal label={title} width={adding.replace ? 440 : 580} onclose={() => agents.cancelAdd()}>
		<DialogHeader {title} description={adding.replace ? "The new key takes the old one's place. The old key is deleted from Yard." : agents.canSignIn(adding.provider) ? "Sign in with your account, or let it run on an API key." : "It runs on an API key."} />
		<DialogBody>
			<div class="pb-[8px] pt-[6px]">
				<AgentAddPanel
					{agentName}
					keyHint={agents.keyHint(adding.provider)}
					apiKey={agents.apiKey}
					error={agents.keyError}
					busy={agents.busy}
					oninput={(value) => agents.setApiKey(value)}
					onsubmit={onsubmitkey}
					replace={!!adding.replace}
					onsignin={adding.replace || !agents.canSignIn(adding.provider) ? undefined : () => agents.signInInstead()}
					oncancel={() => agents.cancelAdd()}
				/>
			</div>
		</DialogBody>
	</Modal>
{/if}
