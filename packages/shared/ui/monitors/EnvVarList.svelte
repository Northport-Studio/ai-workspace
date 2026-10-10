<script lang="ts" module>
	/** A variable as the list shows it: a secret's value is never sent to the browser. */
	export interface EnvVarItem {
		name: string;
		secret: boolean;
		/** Null for a secret. */
		value: string | null;
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import Button from "../Button.svelte";
	import Checkbox from "../Checkbox.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";

	interface Props {
		vars: EnvVarItem[];
		/** The person may change them. */
		editable?: boolean;
		/** Narrow (a canvas block): no secret switch per row, smaller add row. */
		compact?: boolean;
		/** A value was changed (`value: null` keeps a secret's stored value, to change only whether it is secret). */
		onset?: (name: string, value: string | null, secret: boolean) => void;
		ondelete?: (name: string) => void;
		/** Accessible name prefix: "production". */
		label?: string;
	}

	let { vars, editable = false, compact = false, onset, ondelete, label = "Environment" }: Props = $props();

	/** Secrets being replaced: the field shows instead of "Secret, set". */
	let replacing = $state<Record<string, boolean>>({});
	let name = $state("");
	let value = $state("");
	let secret = $state(false);
	let adding = $state(false);
	const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
	const nameError = $derived(name && !NAME.test(name) ? "Letters, digits and _ only, not starting with a digit." : vars.some((v) => v.name === name) ? "There is a variable with that name." : null);

	function add() {
		if (!name || nameError) return;
		onset?.(name, value, secret);
		name = "";
		value = "";
		secret = false;
		adding = !compact;
	}

	const INPUT = "h-9 w-full min-w-0 rounded-control border border-gray-9 bg-surface px-2.5 font-mono text-small text-fg placeholder:text-fg-muted disabled:opacity-60";
</script>

<div class="flex min-w-0 flex-col gap-1.5" data-env-vars>
	{#each vars as v (v.name)}
		<div class={cx("grid min-w-0 items-center gap-2", compact ? "grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)]" : editable ? "grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto_auto] max-sm:grid-cols-[minmax(0,1fr)_auto]" : "grid-cols-[minmax(0,12rem)_minmax(0,1fr)]")} data-env-var={v.name}>
			<span class="truncate font-mono text-small text-fg" title={v.name}>{v.name}</span>
			{#if v.secret && !replacing[v.name]}
				<span class="flex min-w-0 items-center gap-2">
					<span class="flex h-9 min-w-0 flex-1 items-center gap-1.5 rounded-control border border-line bg-bg-subtle px-2.5 text-small text-fg-muted" data-secret-state>
						<Icon name="lock" size={14} class="flex-none" /><span class="truncate">Secret, set</span>
					</span>
					{#if editable && compact}
						<IconButton label="Replace {v.name}" variant="bare" onclick={() => (replacing = { ...replacing, [v.name]: true })}><Icon name="pencil" size={16} /></IconButton>
					{:else if editable}
						<Button variant="ghost" size="sm" onclick={() => (replacing = { ...replacing, [v.name]: true })}>Replace</Button>
					{/if}
				</span>
			{:else}
				<!-- svelte-ignore a11y_autofocus -->
				<input
					class={cx(INPUT, compact && "max-sm:col-span-1")}
					value={v.value ?? ""}
					aria-label="{label}: {v.name}"
					placeholder={v.secret ? "New secret value" : "Empty"}
					type={v.secret ? "password" : "text"}
					autofocus={!!replacing[v.name]}
					disabled={!editable}
					spellcheck="false"
					data-nodrag
					onchange={(e) => {
						onset?.(v.name, e.currentTarget.value, v.secret);
						replacing = { ...replacing, [v.name]: false };
					}}
					onkeydown={(e) => e.key === "Enter" && e.currentTarget.blur()}
				/>
			{/if}
			{#if editable && !compact}
				<!-- A secret stays one: its value never comes back to be shown again. -->
				<span class="flex items-center gap-1 text-small text-fg-muted max-sm:hidden"><Checkbox checked={v.secret} label="Secret" disabled={v.secret} onchange={(on) => on && onset?.(v.name, v.value ?? "", true)} />Secret</span>
				<IconButton label="Remove {v.name}" variant="bare" onclick={() => ondelete?.(v.name)}><Icon name="trash" size={16} /></IconButton>
			{/if}
		</div>
	{:else}
		<p class="m-0 text-small text-fg-muted">No variables yet. A step names one as <code class="font-mono">{"{{env.HOST}}"}</code>.</p>
	{/each}

	{#if editable}
		{#if adding || !compact}
			<div class={cx("grid min-w-0 items-start gap-2 pt-1", compact ? "grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)]" : "grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto_auto] max-sm:grid-cols-2")} data-env-add>
				<input class={INPUT} bind:value={name} aria-label="New variable name" placeholder="NAME" spellcheck="false" data-nodrag onkeydown={(e) => e.key === "Enter" && add()} />
				<input class={INPUT} bind:value aria-label="New variable value" placeholder="Value" type={secret ? "password" : "text"} spellcheck="false" data-nodrag onkeydown={(e) => e.key === "Enter" && add()} />
				{#if !compact}<span class="flex h-9 items-center gap-1 text-small text-fg-muted"><Checkbox checked={secret} label="Secret" onchange={(on) => (secret = on)} />Secret</span>{/if}
				<Button variant="secondary" size="sm" disabled={!name || !!nameError} onclick={add}>Add</Button>
			</div>
			{#if nameError}<span class="text-small text-danger-text" role="alert">{nameError}</span>{/if}
		{:else}
			<button type="button" class="flex min-h-8 items-center gap-1.5 self-start rounded-control border-none bg-transparent px-1 text-small text-fg-muted hover:bg-surface-hover hover:text-fg" data-nodrag onclick={() => (adding = true)}>
				<Icon name="plus" size={16} />Add variable
			</button>
		{/if}
	{/if}
</div>
