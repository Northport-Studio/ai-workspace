<script lang="ts">
	import Button from "../Button.svelte";
	import TextField from "../TextField.svelte";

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
		/** "Sign in" on the other half. Omit to show the key half alone (an account's key is being replaced). */
		onsignin?: () => void;
		oncancel: () => void;
	}

	let { agentName, keyHint, apiKey, error = null, busy = false, oninput, onsubmit, onsignin, oncancel }: Props = $props();

	const CARD = "flex min-w-0 flex-col gap-[10px] rounded-[10px] border border-line bg-input p-[13px]";
	const TITLE = "text-[13.5px] font-semibold leading-[1.3] text-fg";
	const TEXT = "text-[12.5px] leading-[1.5] text-fg-3";
</script>

<div class="flex flex-col gap-[14px] text-fg" data-agent-add>
	<!-- Side by side where there is room for two; one above the other on a phone. -->
	<div class="grid grid-cols-[repeat(auto-fit,minmax(210px,1fr))] gap-[10px]">
		{#if onsignin}
			<div class={CARD} data-agent-add-way="login">
				<span class={TITLE}>Sign in with {agentName}</span>
				<span class="{TEXT} flex-1">Uses your {agentName} account. Its own sign-in runs on one of your runners; nothing is typed into Yard except a code.</span>
				<Button variant="soft" size="sm" class="self-start" disabled={busy} onclick={() => onsignin()}>Sign in</Button>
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
			<span class="{TEXT} flex-1 text-fg-4">Yard stores it encrypted and never shows it again.</span>
			<Button size="sm" class="self-start" loading={busy && !!apiKey} disabled={busy || !apiKey.trim()} onclick={() => onsubmit()}>{onsignin ? "Add key" : "Replace key"}</Button>
		</div>
	</div>
	<div class="flex items-center justify-end">
		<Button variant="ghost" size="sm" onclick={() => oncancel()}>Cancel</Button>
	</div>
</div>
