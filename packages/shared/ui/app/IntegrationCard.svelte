<script lang="ts">
	/*
	 * One outside service on Account → Integrations or Settings → Integrations:
	 * what it is for, whether a key is connected (shown only by its end), and
	 * the field to connect one. `soon`: a service Yard cannot connect yet,
	 * shown dimmed with no field.
	 */
	import Button from "../Button.svelte";
	import Pill from "../Pill.svelte";
	import TextField from "../TextField.svelte";

	interface Props {
		/** The service's id: the card's anchor (`#luma`). */
		id?: string;
		name: string;
		description: string;
		/** What it can do in Yard, already worded, e.g. `dictation`, `images`. */
		capabilities: string[];
		/** Not connectable yet ("Coming soon"): no key field and no buttons. */
		soon?: boolean;
		/** The service's own documentation. */
		docsUrl?: string | null;
		connected?: boolean;
		/** The end of the stored key, e.g. `…a1b2`. */
		hint?: string | null;
		/** When it was connected, already worded (`3 days ago`). */
		connectedLabel?: string | null;
		/** A key is stored but cannot be read any more: connect it again. */
		unreadable?: boolean;
		/** The key field's value. */
		draft?: string;
		/** Where to get a key, and what kind of key it is. */
		keyUrl?: string;
		keyHint?: string;
		/** Connecting or disconnecting is in flight. */
		busy?: boolean;
		/** Why the last connect failed. */
		problem?: string | null;
		/** The service took the key but said something worth knowing (e.g. its balance is empty). */
		warning?: string | null;
		/** Left out: the card is read-only (with `readOnlyText` saying why). */
		editable?: boolean;
		readOnlyText?: string;
		oninput?: (value: string) => void;
		onconnect?: () => void;
		ondisconnect?: () => void;
	}

	let { id, name, description, capabilities, soon = false, docsUrl = null, connected = false, hint = null, connectedLabel = null, unreadable = false, draft = "", keyUrl = "", keyHint = "", busy = false, problem = null, warning = null, editable = true, readOnlyText, oninput, onconnect, ondisconnect }: Props = $props();

	let replacing = $state(false);
	const showField = $derived(!soon && editable && (!connected || replacing || unreadable));
	// A new key was saved (or it was disconnected): the field closes.
	$effect(() => {
		void hint;
		void connected;
		replacing = false;
	});
</script>

<div {id} class="flex scroll-mt-[16px] flex-col gap-[12px] rounded-[12px] border border-line px-[15px] py-[13px] {soon ? 'border-dashed bg-transparent' : 'bg-surface-2'}" data-integration={id ?? name.toLowerCase()} data-connected={connected ? "true" : "false"} data-soon={soon ? "true" : undefined}>
	<div class="flex flex-wrap items-start gap-x-[12px] gap-y-[8px]">
		<span class="grid h-[34px] w-[34px] flex-none place-items-center rounded-[9px] bg-hover-2 text-[15px] font-semibold {soon ? 'text-fg-4' : 'text-fg-2'}" aria-hidden="true">{name.slice(0, 1)}</span>
		<div class="flex min-w-[180px] flex-1 flex-col gap-[3px]">
			<div class="flex flex-wrap items-center gap-[8px]">
				<span class="text-[14px] font-medium {soon ? 'text-fg-3' : 'text-fg'}">{name}</span>
				{#if soon}<Pill>coming soon</Pill>{:else if unreadable}<Pill tone="amber">connect again</Pill>{:else if connected}<Pill tone="green">connected</Pill>{/if}
				{#each capabilities as capability (capability)}<Pill>{capability}</Pill>{/each}
			</div>
			<span class="text-[12.5px] leading-[1.5] {soon ? 'text-fg-4' : 'text-fg-3'}">{description}{#if docsUrl}{" "}<a class="text-fg-3 underline decoration-line underline-offset-2 hover:text-fg" href={docsUrl} target="_blank" rel="noreferrer">Docs</a>{/if}</span>
			{#if connected && !unreadable}
				<span class="font-mono text-[11.5px] text-fg-4">key {hint ?? ""}{connectedLabel ? ` · connected ${connectedLabel}` : ""}</span>
			{:else if unreadable}
				<span class="text-[12px] leading-[1.45] text-amber">The stored key cannot be read any more (the server's master key changed). Connect it again.</span>
			{/if}
			{#if warning && connected}<span class="text-[12px] leading-[1.45] text-amber">{warning}</span>{/if}
			{#if !soon && !editable && readOnlyText}<span class="text-[12px] leading-[1.45] text-fg-4">{readOnlyText}</span>{/if}
		</div>
		{#if !soon && editable && connected && !unreadable}
			<div class="flex flex-wrap items-center gap-[8px]">
				{#if !replacing}<Button variant="outline" size="sm" disabled={busy} onclick={() => (replacing = true)}>Replace key</Button>{/if}
				<Button variant="danger-outline" size="sm" disabled={busy} onclick={() => ondisconnect?.()}>Disconnect</Button>
			</div>
		{/if}
	</div>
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
					oninput={(value) => oninput?.(value)}
					onenter={() => draft.trim() && onconnect?.()}
				/>
			</div>
			<Button size="sm" loading={busy} disabled={!draft.trim()} onclick={() => onconnect?.()}>{connected ? "Save key" : "Connect"}</Button>
			{#if replacing}<Button variant="ghost" size="sm" disabled={busy} onclick={() => (replacing = false)}>Cancel</Button>{/if}
		</div>
	{/if}
</div>
