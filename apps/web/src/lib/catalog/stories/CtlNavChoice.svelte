<script lang="ts">
	import { Icon, IconButton, LinkTabs, NavRow, OptionCard, OptionRow, RadioCard, SegmentBar, Segmented, StageTracker, Status, StepList, TabBar, Tag } from "@yard/shared/ui";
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
		{ value: "workspace", icon: "board", label: "The whole workspace", description: "Every block on its boards and every repository connected to it." },
		{ value: "selected", icon: "pointer", label: "Only what I select", description: "Nothing but your message until you select blocks, docs or repositories." },
		{ value: "none", icon: "", label: "Without an icon", description: "A choice without a picture." },
	];
	const FONTS = [
		{ value: "default", label: "Default", description: "Atkinson Hyperlegible, made for legibility.", cls: "font-default" },
		{ value: "dyslexic", label: "Dyslexia-friendly", description: "OpenDyslexic: heavier letter bottoms keep letters from turning.", cls: "font-dyslexic" },
	];
	const NAV = [
		["ws", "Workspaces", "4"],
		["runners", "Runners", "4"],
		["settings", "Settings", ""],
	] as const;
</script>

{#if kind === "OptionCard"}
	<div role="radiogroup" aria-label="Storage provider" class="grid max-w-[640px] grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-[10px]">
		{#each STORAGE as option (option.id)}
			<OptionCard title={option.title} description={option.description} selected={sel === option.id} {disabled} onselect={() => (sel = option.id)} />
		{/each}
		<OptionCard title="Google Cloud Storage" description="Not available on this plan" selected={false} disabled onselect={() => {}} />
	</div>
{:else if kind === "RadioCard"}
	<fieldset class="m-0 flex max-w-[560px] flex-col gap-2 border-none p-0">
		<legend class="p-0 pb-2"><span class="block text-body font-semibold text-fg">{sample ? "Font" : "On a workspace board"}</span></legend>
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
		<div role="radiogroup" aria-label="Which runner?" class="flex max-w-[560px] flex-col gap-[6px]">
			{#each RUNNERS as r (r.name)}
				<OptionRow {mono} title={r.name} description={r.spec} selected={sel === r.name} disabled={disabled || !r.online} onselect={() => (sel = r.name)}>
					{#snippet lead()}<Status variant="icon" label={r.online ? "Online" : "Offline"} tone={r.online ? "ok" : "danger"} />{/snippet}
					{#snippet trailing()}<span class="flex gap-1">{#each r.kinds as k (k)}<Tag>{k}</Tag>{/each}</span>{/snippet}
				</OptionRow>
			{/each}
		</div>
	{:else if leading === "none"}
		<div class="max-w-[560px]"><OptionRow leading="none" title="Create a new repository" description="northport/new-repo on GitHub" selected={false} {disabled} onselect={() => {}} /></div>
	{:else}
		<div role="radiogroup" aria-label="Default model" class="flex max-w-[560px] flex-col gap-[6px]">
			{#each MODEL_ROWS as m (m.id)}
				<OptionRow {mono} title={m.title} selected={sel === m.id} {disabled} onselect={() => (sel = m.id)}>
					{#snippet trailing()}<span class="text-small text-fg-muted">{m.note}</span>{/snippet}
				</OptionRow>
			{/each}
		</div>
	{/if}
{:else if kind === "NavRow"}
	<div class="flex w-[220px] flex-col gap-[4px]">
		{#each NAV as [id, label, n] (id)}
			<NavRow {label} count={count === "none" ? undefined : n ? Number(n) : undefined} active={sel === id} onselect={() => (sel = id)} />
		{/each}
		{#if link}<NavRow label="Link row" href="#NavRow" active={false} />{/if}
	</div>
{:else if kind === "Segmented"}
	<Segmented
		label="Segmented"
		variant={variant as "inset"}
		items={variant === "raised"
			? [
					{ value: "select", label: "Select", hint: hints ? "V" : undefined },
					{ value: "hand", label: "Hand", hint: hints ? "H" : undefined },
				]
			: [
					{ value: "spec", label: "Canvas + spec" },
					{ value: "files", label: "Files" },
					{ value: "git", label: "Git" },
				]}
		value={sel || (variant === "raised" ? "select" : "spec")}
		onchange={(v) => (sel = v)}
	/>
{:else if kind === "TabBar"}
	<div class="w-[460px] max-w-full">
		<TabBar
			label="Terminals"
			items={[
				{ value: "workspace", label: "workspace" },
				{ value: "c1", label: "bulk-select-asset-grid" },
				{ value: "c2", label: "billing-banner-copy" },
			]}
			value={sel || "workspace"}
			onchange={(v) => (sel = v)}
		>
			{#snippet trailing()}
				{#if trailingClose}<IconButton label="Close panel" size={24}><Icon name="close" size={16} /></IconButton>{/if}
			{/snippet}
		</TabBar>
	</div>
{:else if kind === "StepList"}
	<div class="w-[240px]">
		<StepList heading={heading || undefined} steps={STEPS} current={cur} onselect={(i) => (cur = i)} />
	</div>
{:else if kind === "StageTracker"}
	<div class="w-full max-w-[640px]">
		<StageTracker variant={variant as "dots"} stages={variant === "bars" ? ["Spec", "Work", "Review", "Merged"] : STAGES} current={cur} />
	</div>
{:else if kind === "LinkTabs"}
	<div class={phone ? "w-[390px] max-w-full" : "w-[720px] max-w-full"}>
		<LinkTabs
			label="Project"
			name="project"
			current={tab}
			{phone}
			tabs={[
				{ id: "overview", label: "Overview", href: "#overview" },
				{ id: "plan", label: "Plan", href: "#plan", count: { text: "3 of 5" } },
				{ id: "changes", label: "Changes", href: "#changes", count: { text: "12 files", warn: "2 open" } },
				{ id: "files", label: "Files", href: "#files", count: { text: "31" } },
				{ id: "apps", label: "Apps", href: "#apps" },
				{ id: "context", label: "Context", href: "#context" },
			]}
		/>
	</div>
{:else}
	<div class="flex w-[226px] items-center gap-[10px]">
		<div class="flex-1"><SegmentBar {total} current={cur} /></div>
		<span class="w-20 text-small text-fg-muted">{["Creating", "Draft", "Working", "Done", "All done"][cur] ?? ""}</span>
	</div>
{/if}
