<script lang="ts">
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import TextField from "../TextField.svelte";
	import AgentEndpointFields from "./AgentEndpointFields.svelte";

	interface Props {
		/** The agent being added, e.g. `Claude Code`. */
		agentName: string;
		/** One line about the key this agent takes, e.g. whose key it is and who is billed. */
		keyHint: string;
		/** The key typed so far. Shown as dots; the panel never prints it. */
		apiKey: string;
		/** Why the key was not taken. Replaces the hint under the field. */
		error?: string | null;
		/** A request is in flight: the buttons lock and the one that was pressed spins. */
		busy?: boolean;
		oninput: (value: string) => void;
		/** "Add key" (or Enter in the field). */
		onsubmit: () => void;
		/**
		 * "Sign in" on the other half. Omit to show the key half alone (an account's key is being replaced, or the agent
		 * runs on a key only).
		 */
		onsignin?: () => void;
		/** The key button. Default: "Add key" beside a sign-in, "Replace key" alone. */
		submitLabel?: string;
		oncancel: () => void;
		/**
		 * Another provider or a self-hosted model: a base URL and a model under the key, behind a disclosure. Omit for an
		 * agent that only talks to its own provider (Cursor).
		 */
		endpoint?: { baseUrl: string; model: string; error?: string | null; hint?: string; onbaseurl: (value: string) => void; onmodel: (value: string) => void };
	}

	let { agentName, keyHint, apiKey, error = null, busy = false, oninput, onsubmit, onsignin, submitLabel, oncancel, endpoint }: Props = $props();

	const CARD = "flex min-w-0 flex-col gap-[10px] rounded-panel border border-line bg-surface p-3.5";
	const TITLE = "text-body font-semibold text-fg";
	const TEXT = "text-body text-fg-muted";
</script>

<div class="flex flex-col gap-[14px] text-fg" data-agent-add>
	<!-- Side by side where there is room for two; one above the other on a phone. -->
	<div class="grid grid-cols-[repeat(auto-fit,minmax(210px,1fr))] gap-[10px]">
		{#if onsignin}
			<div class={CARD} data-agent-add-way="login">
				<span class={TITLE}>Sign in with {agentName}</span>
				<span class="{TEXT} flex-1">Uses your {agentName} account. Its own sign-in runs on one of your runners; nothing is typed into Yard except a code.</span>
				<Button variant="secondary" size="sm" class="self-start" disabled={busy} onclick={() => onsignin()}>Sign in</Button>
			</div>
		{/if}
		<div class={CARD} data-agent-add-way="key">
			<span class={TITLE}>Use an API key</span>
			<!-- A password field: the key is dots on screen, pasting works, and the browser does not offer to remember it. -->
			<TextField
				type="password"
				name="agent-api-key"
				autocomplete="off"
				size="sm"
				mono
				inset={false}
				placeholder="Paste the key"
				value={apiKey}
				hint={keyHint}
				{error}
				disabled={busy}
				{oninput}
				onenter={() => apiKey.trim() && onsubmit()}
			/>
			<span class="{TEXT} flex-1">Yard stores it encrypted and never shows it again.</span>
			{#if endpoint}
				<!-- Open by itself when a value is there already (a key replaced on an account that has one). -->
				<details class="group min-w-0" open={!!(endpoint.baseUrl || endpoint.model)} data-agent-add-endpoint>
					<summary class="flex min-h-6 w-fit cursor-pointer list-none items-center gap-1 rounded-control text-small text-fg-muted hover:text-fg [&::-webkit-details-marker]:hidden">
						<Icon name="chevron-right" size={14} class="transition-transform duration-150 group-open:rotate-90" />
						Other provider or self-hosted
					</summary>
					<div class="pt-2">
						<AgentEndpointFields baseUrl={endpoint.baseUrl} model={endpoint.model} error={endpoint.error} hint={endpoint.hint} disabled={busy} onbaseurl={endpoint.onbaseurl} onmodel={endpoint.onmodel} onenter={() => apiKey.trim() && onsubmit()} />
					</div>
				</details>
			{/if}
			<Button variant="primary" size="sm" class="self-start" loading={busy && !!apiKey} disabled={busy || !apiKey.trim()} onclick={() => onsubmit()}>{submitLabel ?? (onsignin ? "Add key" : "Replace key")}</Button>
		</div>
	</div>
	<div class="flex items-center justify-end">
		<Button variant="ghost" size="sm" onclick={() => oncancel()}>Cancel</Button>
	</div>
</div>
