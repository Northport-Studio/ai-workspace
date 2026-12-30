<script lang="ts">
	import { Card, SettingRow, Icon, IconButton, RadioCard, Segmented, Status, Tag } from "@yard/shared/ui";
	import type { IconName } from "@yard/shared/ui";

	let {
		kind = "OptionCard",
		picked = "",
		disabled = false,
		variant = "inset",
		current = 2,
		total = 3,
		heading = "",
		icon = "",
		sample = false,
		mono = false,
		leading = "radio",
		count = "",
		link = false,
		trailingClose = true,
		hints = false,
		radio = false,
		size = "md",
		compact = false,
		icons = false,
		tab = "overview",
		phone = false,
	}: {
		kind?: string;
		picked?: string;
		disabled?: boolean;
		variant?: string;
		current?: number;
		total?: number;
		heading?: string;
		icon?: string;
		sample?: boolean;
		mono?: boolean;
		leading?: string;
		count?: string;
		link?: boolean;
		trailingClose?: boolean;
		hints?: boolean;
		radio?: boolean;
		size?: "sm" | "md" | "lg";
		compact?: boolean;
		icons?: boolean;
		tab?: string;
		phone?: boolean;
	} = $props();

	let sel = $state("");
	let cur = $state(0);
	$effect(() => {
		sel = picked;
	});
	$effect(() => {
		cur = current;
	});

	const STORAGE = [
		{ id: "r2", title: "Cloudflare R2", description: "Continuous backup, no egress fees" },
		{ id: "s3", title: "Amazon S3", description: "Your AWS account" },
		{ id: "yard", title: "Yard managed", description: "We host it for you" },
	];
	const MODEL_ROWS = [
		{ id: "opus", title: "Claude Opus", note: "Deepest reasoning" },
		{ id: "sonnet", title: "Claude Sonnet", note: "Fast, balanced" },
		{ id: "gpt", title: "OpenAI GPT", note: "Bring your key" },
	];
	const RUNNERS = [
		{ name: "yard-standard", kinds: ["Official"], spec: "4 vCPU, 16 GB, included in plan", online: true },
		{ name: "yard-gpu", kinds: ["Official", "Pro"], spec: "16 vCPU, 64 GB, A10G GPU, metered", online: true },
		{ name: "yard-server-01", kinds: ["Organization"], spec: "Linux, 16 CPU, 64 GB", online: false },
	];
	const STEPS = ["Organization", "GitHub", "Storage & history", "Models & integrations", "Invite team"];
	const STAGES = ["Explore", "Draft", "Working", "Done"];
	const CONTEXT = [
		{ value: "workspace", icon: "frame", label: "The whole workspace", description: "Every block on its boards and every repository connected to it." },
		{ value: "selected", icon: "mouse-pointer-2", label: "Only what I select", description: "Nothing but your message until you select blocks, docs or repositories." },
		{ value: "none", icon: "", label: "Without an icon", description: "A choice without a picture." },
	];
	const FONTS = [
		{ value: "geist", label: "Default", description: "Geist, Yard's interface font.", cls: "font-default" },
		{ value: "atkinson", label: "Atkinson Hyperlegible", description: "Made for legibility.", cls: "font-atkinson" },
		{ value: "opendyslexic", label: "Dyslexia-friendly", description: "OpenDyslexic: heavier letter bottoms keep letters from turning.", cls: "font-dyslexic" },
	];
	const NAV = [
		["ws", "Workspaces", "4"],
		["runners", "Computers", "4"],
		["settings", "Settings", ""],
	] as const;
</script>

{#if kind === "OptionCard"}
	<div role="radiogroup" aria-label="Storage provider" class="grid max-w-[640px] grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-[10px]">
		{#each STORAGE as option (option.id)}
			<Card title={option.title} description={option.description} selected={sel === option.id} {disabled} onselect={() => (sel = option.id)} />
		{/each}
		<Card title="Google Cloud Storage" description="Not available on this plan" selected={false} disabled onselect={() => {}} />
	</div>
{:else if kind === "RadioCard"}
	<fieldset class="m-0 flex max-w-[560px] flex-col gap-2 border-none p-0">
		<legend class="p-0 pb-2"><span class="block text-(length:--text-md)/(--lh) font-semibold text-fg">{sample ? "Font" : "On a workspace board"}</span></legend>
		{#if sample}
			{#each FONTS as f (f.value)}
				<RadioCard name="ctlnav-font" value={f.value} label={f.label} description={f.description} sample="Bulk select in the asset library" sampleClass={f.cls} checked={sel === f.value} {disabled} onselect={() => (sel = f.value)} />
			{/each}
		{:else}
			{#each CONTEXT as c (c.value)}
				<RadioCard name="ctlnav-context" value={c.value} icon={(icon === "none" ? undefined : c.icon || undefined) as IconName | undefined} label={c.label} description={c.description} checked={sel === c.value} {disabled} onselect={() => (sel = c.value)} />
			{/each}
		{/if}
	</fieldset>
{:else if kind === "OptionRow"}
	{#if leading === "runner"}
		<div role="radiogroup" aria-label="Which computer?" class="flex max-w-[560px] flex-col gap-[6px]">
			{#each RUNNERS as r (r.name)}
				<SettingRow variant="radio" {mono} label={r.name} description={r.spec} selected={sel === r.name} disabled={disabled || !r.online} onselect={() => (sel = r.name)}>
					{#snippet lead()}<Status variant="icon" label={r.online ? "Online" : "Offline"} tone={r.online ? "ok" : "danger"} />{/snippet}
					{#snippet actions()}<span class="flex gap-1">{#each r.kinds as k (k)}<Tag>{k}</Tag>{/each}</span>{/snippet}
				</SettingRow>
			{/each}
		</div>
	{:else if leading === "none"}
		<div class="max-w-[560px]"><SettingRow variant="radio" dot={false} label="Create a new repository" description="northport/new-repo on GitHub" selected={false} {disabled} onselect={() => {}} /></div>
	{:else}
		<div role="radiogroup" aria-label="Default model" class="flex max-w-[560px] flex-col gap-[6px]">
			{#each MODEL_ROWS as m (m.id)}
				<SettingRow variant="radio" {mono} label={m.title} selected={sel === m.id} {disabled} onselect={() => (sel = m.id)}>
					{#snippet actions()}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{m.note}</span>{/snippet}
				</SettingRow>
			{/each}
		</div>
	{/if}
{:else if kind === "Segmented"}
	<Segmented
		label="Segmented"
		role={radio ? "radio" : "tabs"}
		size={size}
		{compact}
		variant={variant as "inset"}
		items={variant === "raised"
			? [
					{ value: "select", label: "Select", hint: hints ? "V" : undefined, icon: icons ? "pointer" : undefined },
					{ value: "hand", label: "Hand", hint: hints ? "H" : undefined, icon: icons ? "hand" : undefined },
				]
			: [
					{ value: "spec", label: "Canvas + spec" },
					{ value: "files", label: "Files" },
					{ value: "git", label: "Git" },
				]}
		value={sel || (variant === "raised" ? "select" : "spec")}
		onchange={(v) => (sel = v)}
	/>
{/if}
