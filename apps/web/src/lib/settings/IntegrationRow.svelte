<script lang="ts">
	/*
	 * One outside service on Account → Integrations or Settings → Integrations:
	 * what it is for, whether a key is connected (shown only by its end), and
	 * the field to connect one.
	 */
	import { Button, Card, Status, Tag, TextField } from "@yard/shared/ui";

	interface Props {
		name: string;
		description: string;
		/** What Yard uses it for, e.g. `dictation`. */
		uses: string[];
		connected: boolean;
		/** The end of the stored key, e.g. `…a1b2`. */
		hint?: string | null;
		/** When it was connected, already worded (`3 days ago`). */
		connectedLabel?: string | null;
		/** A key is stored but cannot be read any more: connect it again. */
		unreadable?: boolean;
		/** The key field's value. */
		draft: string;
		/** Where to get a key, and what kind of key it is. */
		keyUrl: string;
		keyHint: string;
		/** Connecting or disconnecting is in flight. */
		busy?: boolean;
		/** Why the last connect failed. */
		problem?: string | null;
		/** Left out: the card is read-only (with `readOnlyText` saying why). */
		editable?: boolean;
		readOnlyText?: string;
		oninput: (value: string) => void;
		onconnect: () => void;
		ondisconnect: () => void;
	}

	let { name, description, uses, connected, hint = null, connectedLabel = null, unreadable = false, draft, keyUrl, keyHint, busy = false, problem = null, editable = true, readOnlyText, oninput, onconnect, ondisconnect }: Props = $props();

	let replacing = $state(false); // ui-state: the field to replace the key is open
	const showField = $derived(editable && (!connected || replacing || unreadable));
	// A new key was saved (or it was disconnected): the field closes.
	$effect(() => {
		void hint;
		void connected;
		replacing = false;
	});
</script>

<Card layout="item" title={name} {description} data={{ "data-integration": name.toLowerCase(), "data-connected": connected ? "true" : "false" }}>
	{#snippet leading()}<span class="grid h-[34px] w-[34px] flex-none place-items-center rounded-(--r-3) bg-(--hover) text-(length:--text-md)/(--lh) font-semibold text-fg" aria-hidden="true">{name.slice(0, 1)}</span>{/snippet}
	{#snippet badges()}
		{#if unreadable}<Status tone="warn" label="Connect again" />{:else if connected}<Status tone="ok" label="Connected" />{/if}
		{#each uses as use (use)}<Tag>{use.charAt(0).toUpperCase() + use.slice(1)}</Tag>{/each}
	{/snippet}
	{#snippet details()}
		{#if connected && !unreadable}
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Key <span class="font-mono">{hint ?? ""}</span>{connectedLabel ? `, connected ${connectedLabel}` : ""}</span>
		{:else if unreadable}
			<span class="text-(length:--text-sm)/(--lh) text-warn-text">The stored key cannot be read any more (the server's master key changed). Connect it again.</span>
		{/if}
		{#if !editable && readOnlyText}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{readOnlyText}</span>{/if}
	{/snippet}
	{#snippet actions()}
		{#if editable && connected && !unreadable}
			{#if !replacing}<Button variant="secondary" size="sm" disabled={busy} onclick={() => (replacing = true)}>Replace key</Button>{/if}
			<Button variant="danger" size="sm" disabled={busy} onclick={ondisconnect}>Disconnect</Button>
		{/if}
	{/snippet}
	{#if showField}
		<div class="flex flex-wrap items-start gap-[8px]">
			<div class="min-w-[220px] flex-1">
				<TextField
					value={draft}
					type="password"
					mono
					inset
					size="sm"
					autocomplete="off"
					placeholder={keyHint}
					hint={problem ? undefined : `Get one at ${keyUrl.replace(/^https:\/\//, "")}. It is checked with ${name}, then sealed; Yard never shows it again.`}
					error={problem}
					{oninput}
					onenter={() => draft.trim() && onconnect()}
				/>
			</div>
			<Button variant="primary" size="sm" loading={busy} disabled={!draft.trim()} onclick={onconnect}>{connected ? "Save key" : "Connect"}</Button>
			{#if replacing}<Button variant="ghost" size="sm" disabled={busy} onclick={() => (replacing = false)}>Cancel</Button>{/if}
		</div>
	{/if}
</Card>
