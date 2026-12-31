<script lang="ts">
	import { ModelPicker, StartWork, type AgentAccountChoice } from "@yard/shared/ui";

	interface Props {
		/** Which one to show: the composer's picker or the item's start button. */
		kind: "picker" | "start";
		showAccount: boolean;
		primary: boolean;
	}

	let { kind, showAccount, primary }: Props = $props();

	const accounts: AgentAccountChoice[] = [
		{ agent: "claude", account: "Work", owner: "Hannah Lee" },
		{ agent: "codex", account: "Work", owner: "Hannah Lee" },
		{ agent: "claude", account: "Personal" },
		{ agent: "cursor", account: "Personal" },
		{ agent: "codex", account: "Old key", expired: true },
	];
	// ui-state: the story's chosen agent and account.
	let value = $state<AgentAccountChoice>(accounts[0]!);
</script>

{#if kind === "start"}
	<StartWork agent={value.agent} account={value.account} {accounts} {primary} onpick={(c) => (value = c)} onconnect={() => {}} ondefault={() => {}} />
{:else}
	<ModelPicker {value} {accounts} {showAccount} onchange={(c) => (value = c)} onconnect={() => {}} ondefault={() => {}} />
{/if}
