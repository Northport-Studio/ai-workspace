<script lang="ts">
	import { Button, CodeInput, Divider, EmptyState, Field, Select, SettingRow, Tag, Toggle } from "@yard/shared/ui";

	let {
		kind = "Select",
		value = "90",
		size = "md",
		label = "",
		hideLabel = false,
		placeholder = "Select…",
		full = false,
		disabled = false,
		length = 6,
		error = "",
		hint = "",
		inner = "Select",
		title = "",
		text = "",
		page = false,
		withAction = false,
		description = "",
		chip = "",
		tone = "default",
		control = "none",
	}: {
		kind?: string;
		value?: string;
		size?: string;
		label?: string;
		hideLabel?: boolean;
		placeholder?: string;
		full?: boolean;
		disabled?: boolean;
		length?: number;
		error?: string;
		hint?: string;
		inner?: string;
		title?: string;
		text?: string;
		page?: boolean;
		withAction?: boolean;
		description?: string;
		chip?: string;
		tone?: string;
		control?: string;
	} = $props();

	let current = $state("");
	let on = $state(true);
	let completed = $state("");
	$effect(() => {
		current = value;
		completed = "";
	});

	const RETENTION = [
		{ value: "30", label: "30 days" },
		{ value: "90", label: "90 days" },
		{ value: "365", label: "1 year" },
		{ value: "0", label: "Forever" },
	];
	const RUNNERS = [
		{ value: "northport-gpu-01", label: "northport-gpu-01, organization, RTX 4090", hint: "Online" },
		{ value: "yard-standard", label: "yard-standard, official", hint: "Online" },
		{ value: "yard-server-01", label: "yard-server-01, organization", hint: "Offline", disabled: true },
	];
	const MODELS = [
		{ value: "opus", label: "Claude Opus, high effort" },
		{ value: "sonnet", label: "Claude Sonnet" },
		{ value: "gpt", label: "OpenAI GPT" },
	];
	const options = $derived(value === "northport-gpu-01" || value === "yard-standard" || value === "yard-server-01" ? RUNNERS : RETENTION);
</script>

{#if kind === "Select"}
	<div class="flex min-h-[220px] max-w-[420px] flex-col gap-3">
		<Select {options} value={current} size={size as "sm"} label={label || undefined} {hideLabel} {placeholder} {full} {disabled} onchange={(v) => (current = v)} />
	</div>
{:else if kind === "Field"}
	<div class="max-w-[420px]">
		<Field label={label || "Default model for agents"} hint={hint || undefined} error={error || null}>
			{#if inner === "Tags"}
				<div class="flex flex-wrap gap-[8px]"><Tag>R2</Tag><Tag>S3</Tag><Tag>GCS</Tag></div>
			{:else if inner === "Code"}
				<CodeInput value="48" oninput={() => {}} />
			{:else}
				<Select full value={current || "opus"} options={MODELS} onchange={(v) => (current = v)} />
			{/if}
		</Field>
	</div>
{:else if kind === "CodeInput"}
	<div class="flex flex-col gap-[8px]">
		<CodeInput value={current} {length} error={error || null} {disabled} oninput={(v) => ((current = v), (completed = ""))} oncomplete={(v) => (completed = v)} />
		<span class="font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{completed ? `oncomplete("${completed}")` : `value "${current}"`}</span>
	</div>
{:else if kind === "Divider"}
	<div class="flex max-w-[380px] flex-col gap-[18px]">
		<Button variant="primary" full>Continue with GitHub</Button>
		<Divider label={label || undefined} />
		<Button variant="primary" full>Email me a sign-in link</Button>
	</div>
{:else if kind === "EmptyState"}
	<div class={page ? "w-[340px]" : "w-[280px]"}>
		<EmptyState title={title || undefined} size={page ? "page" : "sm"}>
			{text}
			{#snippet action()}{#if withAction}<Button variant="secondary" size="sm">Register computer</Button>{/if}{/snippet}
		</EmptyState>
	</div>
{:else}
	<div class="max-w-[560px]">
		<SettingRow {label} description={description || undefined} value={chip || undefined} tone={tone as "default"}>
			{#if control === "button"}
				<Button variant={tone === "danger" ? "danger" : "secondary"} size="sm">{tone === "danger" ? "Archive" : "Remove"}</Button>
			{:else if control === "toggle"}
				<Toggle checked={on} {label} onchange={(v) => (on = v)} />
			{:else if control === "select"}
				<Select value={current || "90"} options={RETENTION} onchange={(v) => (current = v)} />
			{/if}
		</SettingRow>
	</div>
{/if}
