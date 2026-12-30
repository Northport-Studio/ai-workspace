<script lang="ts" module>
	/** A value the agent found in the repository: shown, not asked for. */
	export interface KnownValue {
		name: string;
		/** Null for a secret that is set. */
		value: string | null;
		/** Where it came from: "deploy/production.env.example". */
		from?: string;
	}

	/** A value a person has to give. */
	export interface MissingValue {
		name: string;
		/** Stored sealed and never shown again: a password field. */
		secret: boolean;
		/** Whether it is a secret is already decided (the variable exists); otherwise the person says. */
		fixed?: boolean;
		placeholder?: string;
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import Checkbox from "../Checkbox.svelte";
	import Status from "../Status.svelte";

	interface Props {
		missing: MissingValue[];
		known?: KnownValue[];
		/** What is typed so far, by name. Secrets are in here only until they are saved. */
		values: Record<string, string>;
		oninput: (name: string, value: string) => void;
		/** The person said a value is (not) a secret. */
		onsecret?: (name: string, secret: boolean) => void;
		/** "Save and run once" for a flow; "Save" for an environment. */
		actionLabel?: string;
		/** Under the button: what happens next. */
		after?: string;
		busy?: boolean;
		error?: string | null;
		/** The person may not change it: the fields are left out and it says who can. */
		readonly?: boolean;
		onsave: () => void;
	}

	let { missing, known = [], values, oninput, onsecret, actionLabel = "Save and run once", after, busy = false, error = null, readonly = false, onsave }: Props = $props();
	const uid = $props.id();

	const filled = $derived(missing.every((field) => (values[field.name] ?? "").trim() !== ""));
	const anySecret = $derived(missing.some((field) => field.secret));
	const FIELD = "h-11 w-full min-w-0 rounded-(--r-2) border border-(--line-strong) bg-(--panel) px-3 text-(length:--text-md)/(--lh) text-fg placeholder:text-(--text-2) disabled:opacity-60";
</script>

<!-- "Needs you": the values a draft monitor could not get from the repository, one field each. A secret is typed into a password field and never shown again. -->
<section class="flex min-w-0 flex-col gap-4 rounded-(--r-3) border border-line bg-(--panel) p-4" aria-labelledby="{uid}-title" data-needs-you={missing.length}>
	<header class="flex flex-col gap-1">
		<h2 id="{uid}-title" class="m-0 text-(length:--text-md)/(--lh) font-semibold">{missing.length ? `Needs you: ${missing.length} ${missing.length === 1 ? "value" : "values"}` : "Nothing is missing"}</h2>
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{missing.length ? "The agent filled in what the repository says. These it could not find." : "Every value this draft uses is set. It can be turned on."}</p>
	</header>
	{#each known as item (item.name)}
		<div class="flex min-w-0 flex-col gap-1 border-b border-line pb-3" data-known-value={item.name}>
			<span class="font-mono text-(length:--text-sm)/(--lh) font-semibold text-fg">{item.name}</span>
			<span class="min-w-0 break-all font-mono text-(length:--text-sm)/(--lh) text-fg">{item.value ?? "Secret, set"}</span>
			{#if item.from}<span class="min-w-0 break-all text-(length:--text-sm)/(--lh) text-(--text-2)">From <span class="font-mono">{item.from}</span></span>{/if}
		</div>
	{/each}
	{#each missing as field (field.name)}
		<div class="flex min-w-0 flex-col gap-2" data-missing-value={field.name}>
			<div class="flex min-w-0 flex-wrap items-center gap-2">
				<label for="{uid}-{field.name}" class="min-w-0 break-all font-mono text-(length:--text-sm)/(--lh) font-semibold text-fg">{field.name}</label>
				<Status label="Missing" tone="warn" variant="plain" />
				{#if !field.fixed && !readonly}
					<span class="ml-auto flex flex-none items-center gap-1.5 text-(length:--text-sm)/(--lh) text-fg"><Checkbox checked={field.secret} label="{field.name} is a secret" onchange={(on) => onsecret?.(field.name, on)} />Secret</span>
				{/if}
			</div>
			{#if !readonly}
				<input
					id="{uid}-{field.name}"
					class={[FIELD, !field.secret && "font-mono"]}
					type={field.secret ? "password" : "text"}
					autocomplete={field.secret ? "new-password" : "off"}
					spellcheck="false"
					placeholder={field.placeholder ?? (field.secret ? "Secret" : "Value")}
					value={values[field.name] ?? ""}
					disabled={busy}
					oninput={(event) => oninput(field.name, event.currentTarget.value)}
					onkeydown={(event) => event.key === "Enter" && filled && !busy && onsave()}
				/>
			{/if}
		</div>
	{/each}
	{#if anySecret && !readonly}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">A secret is stored sealed. The agent never reads it, and it is not shown again.</p>{/if}
	{#if error}<p class="m-0 text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{error}</p>{/if}
	{#if readonly}
		{#if missing.length}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Someone who may edit this workspace gives these values.</p>{/if}
	{:else if missing.length}
		<Button variant="primary" full loading={busy} disabled={busy || !filled} onclick={() => onsave()}>{actionLabel}</Button>
		{#if after}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{after}</p>{/if}
	{/if}
</section>
