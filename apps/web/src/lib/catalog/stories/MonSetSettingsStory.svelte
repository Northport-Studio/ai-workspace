<script lang="ts">
	import { encode } from "uqr";
	import { SIZES } from "@yard/shared";
	import { demoPlanCatalog } from "../billing-demo.ts";
	import { planRows } from "#lib/state/public-plans.svelte.ts";
	import {
		ApiKeySecret,
		Button,
		ChipListField,
		ContainerUsageTable,
		DialogFooter,
		LimitField,
		Meter,
		OverSeatsStrip,
		PlanPicker,
		PlanTable,
		ProcessTable,
		QrCode,
		RecoveryCodes,
		SettingsDialogShell,
		SettingsHeading,
		SettingsLayout,
		SettingsListRow,
		SettingsPanel,
		SettingsSection,
		SizingTable,
		Sparkline,
		StackedBar,
		StatTile,
		Status,
		DeltaBadge,
		TrendChart,
		ColumnChart,
		ChartLegend,
		TabRail,
		UsageRow,
		type ContainerUsageRow,
		type ProcessRow,
		type StackedSegment,
	} from "@yard/shared/ui";

	// One wrapper for the settings section: `kind` picks the component, the other args are its props.
	let { kind = "TabRail", ...a }: { kind?: string; [key: string]: any } = $props();
	const noop = () => {};
	/** Two weeks of agent turns, for the chart stories. */
	const DAYS = Array.from({ length: 14 }, (_, i) => `${i + 9} Oct`);
	const NOW = [520, 480, 300, 290, 560, 610, 640, 590, 330, 340, 650, 700, 620, 680];
	const BEFORE = [450, 430, 280, 260, 480, 500, 530, 500, 300, 290, 520, 560, 540, 550];

	// TabRail
	let tab = $state<string | null>(null);
	const TABS = [
		{ value: "general", label: "General" },
		{ value: "runner", label: "Runner" },
		{ value: "resources", label: "Resources" },
		{ value: "processes", label: "Processes" },
		{ value: "projects", label: "Projects", count: 3 },
		{ value: "access", label: "Access" },
	];
	const curTab = $derived(tab ?? a.value);

	// SettingsDialogShell: `open` comes from the controls panel's action, the dialog's Close hides it again.
	let shown = $state(false);
	$effect(() => {
		shown = !!a.open;
	});
	let shellTab = $state("general");
	const SHELL_TABS = [
		{ value: "general", label: "General" },
		{ value: "members", label: "Members" },
		{ value: "billing", label: "Billing" },
	];

	// SettingsLayout
	let section = $state<string | null>(null);
	const curSection = $derived(section ?? a.section);
	const ACCOUNT = $derived(
		[
			{ id: "profile", label: "Profile" },
			{ id: "security", label: "Security" },
			{ id: "agents", label: "Agents" },
			{ id: "github", label: "GitHub" },
		].map((item) => ({ ...item, href: "#SettingsLayout", active: item.id === curSection })),
	);

	// ChipListField
	let domains = $state(["northport.dev", "northport.io"]);
	let domainDraft = $state("");
	let domainError = $state<string | null>(null);
	function addDomain(value: string) {
		const domain = value.toLowerCase().replace(/^@/, "");
		if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain)) return void (domainError = "Enter a domain like example.com, without the name in front of the @.");
		domains = [...domains, domain];
		domainDraft = "";
	}

	const QR = encode("otpauth://totp/Yard:alex%40northport.dev?secret=JBSWY3DPEHPK3PXP&issuer=Yard", { ecc: "M", border: 0 }).data;
	const CODES = ["7f3k-9qpa", "m2xd-4hrc", "b8ze-ltw6", "q5nj-e1vs", "c9ry-0dkp", "u4ga-h7mx", "w6tb-3nfe", "k1ps-z8qy"];

	const USAGE: ContainerUsageRow[] = [
		{ key: "a:", workspace: "Asset library", href: "#ContainerUsageTable", project: null, runner: "northport-gpu-01", runnerOnline: true, state: "running", cpu: 0.21, cpuText: "0.8 of 4", memory: 0.3, memoryText: "1.2 GB of 4 GB", diskText: "6.1 GB" },
		{ key: "a:bulk", workspace: "Asset library", href: "#ContainerUsageTable", project: "bulk-select-for-assets", runner: "northport-gpu-01", runnerOnline: true, state: "running", cpu: 0.93, cpuText: "3.7 of 4", memory: 0.78, memoryText: "3.1 GB of 4 GB", diskText: "2.6 GB" },
		{ key: "a:thumbs", workspace: "Asset library", href: "#ContainerUsageTable", project: "thumbnail-cache", runner: "northport-gpu-01", runnerOnline: true, state: "stopped", cpu: null, cpuText: "None", memory: null, memoryText: "None", diskText: "820 MB" },
		{ key: "b:", workspace: "Marketing site", href: "#ContainerUsageTable", project: null, runner: "yard-server-01", runnerOnline: true, state: "unmeasured", note: "CPU and memory are not measured on this runner (direct mode)", cpu: null, cpuText: "None", memory: null, memoryText: "None", diskText: "940 MB" },
		{ key: "c:", workspace: "Billing", href: "#ContainerUsageTable", project: null, runner: "northport-mac-02", runnerOnline: false, state: "offline", note: "Its runner is offline, so nothing can be measured.", cpu: null, cpuText: "None", memory: null, memoryText: "None", diskText: "" },
	];

	const CPU = [0.4, 0.5, 0.4, 0.9, 1.6, 2.2, 2.1, 1.8, 2.4, 3.1, 2.8, 2.2, 1.4, 1.1, 1.3, 2.1];
	const MEMORY = [1.1, 1.1, 1.2, 1.2, 1.4, 1.7, 1.9, 2.0, 2.0, 2.1, 2.4, 2.4, 2.3, 2.3, 2.4, 2.4];
	const STORAGE: StackedSegment[] = [
		{ id: "workspace", label: "Workspace files", value: 1.9, text: "1.9 GB", tone: "darkest" },
		{ id: "repos", label: "Repositories", value: 4.2, text: "4.2 GB", tone: "dark" },
		{ id: "p1", label: "Bulk select for assets", value: 2.6, text: "2.6 GB", tone: "mid" },
		{ id: "p2", label: "Thumbnail cache", value: 0.8, text: "820 MB", tone: "mid" },
		{ id: "p3", label: "Importer for the old asset format with a long name", value: 0.05, text: "48 MB", tone: "mid" },
		{ id: "archived", label: "Closed projects", value: 1.3, text: "1.3 GB", tone: "muted" },
	];
	const segments = $derived(a.segments === "none" ? [] : a.segments === "three" ? STORAGE.slice(0, 3) : STORAGE);

	let processes = $state<ProcessRow[]>([
		{ pid: 1, user: "yard", elapsed: "2-03:14:09", memory: "4 MB", command: "tini -- sleep infinity" },
		{ pid: 412, user: "yard", elapsed: "41:07", memory: "612 MB", command: "node /usr/local/bin/claude --output-format stream-json --model opus" },
		{ pid: 498, user: "yard", elapsed: "12:31", memory: "1.4 GB", command: "bun run dev --host 0.0.0.0 --port 5173" },
		{ pid: 733, user: "root", elapsed: "00:02", memory: "9 MB", command: "ps -eo pid,user,etime,rss,args" },
	]);
	let killing = $state<number | null>(null);
	function kill(process: ProcessRow) {
		killing = process.pid;
		setTimeout(() => {
			processes = processes.filter((row) => row.pid !== process.pid);
			killing = null;
		}, 700);
	}

	// LimitField keeps its own value; `a.value` seeds it.
	let limit = $state<number | null | undefined>(undefined);
	const limitValue = $derived(limit === undefined ? (a.value === "" ? null : Number(a.value)) : limit);
	const limitPresets = $derived([{ value: null, label: a.offLabel }, ...String(a.presets).split(",").filter(Boolean).map((n) => ({ value: Number(n), label: a.unit === "GB" ? `${n} GB` : n }))]);

	const PLAN_ROWS = planRows({ plans: demoPlanCatalog, updatedAt: "2026-10-01T09:00:00.000Z" });
	const PLAN_CHOICES = [
		{ id: "free", name: "Free", description: "Join any organization and read; edit what you own or create.", price: "$0", per: "", current: true },
		{ id: "license", name: "License", description: "Yours in every organization you are in.", price: "$199.90", per: "/ year", perMonth: "$16.65 a month" },
		{ id: "enterprise", name: "Enterprise", description: "Every member of the organization, from 10 seats.", price: "$149.90", per: "/ seat a year", perMonth: "$12.49 a month", unavailable: "Payments are not set up yet" },
	];
	let planChoice = $state<string | null>(null);
	const SIZE_ROWS = SIZES.map((s) => ({ id: s.id, label: `${s.label}, ${s.agentsAtOnce} ${s.agentsAtOnce === 1 ? "agent" : "agents"}`, cpus: s.cpus, memoryGb: s.memoryGb, diskGb: s.diskGb, strong: s.id === "solo" }));

	const meterValue = $derived(a.value === "" ? null : Number(a.value));
	const trend = $derived(a.series === "memory" ? MEMORY : a.series === "single" ? [0.4] : CPU);
	const tone = (t: string) => t as "ok" | "danger" | "warn" | "neutral" | "info";
</script>

{#if kind === "TabRail"}
	{#if a.layout === "strip"}
		<div class="w-full max-w-[360px] overflow-hidden rounded-panel border border-line">
			<TabRail items={TABS} value={curTab} label="Settings (strip)" layout="strip" idPrefix="story-strip" onchange={(value) => (tab = value)} />
			<div class="p-[16px] text-small text-fg-muted">The "{curTab}" tab.</div>
		</div>
	{:else}
		<div class="flex h-[232px] w-full max-w-[520px] overflow-hidden rounded-panel border border-line">
			<TabRail items={TABS} value={curTab} label="Settings (rail)" layout="rail" idPrefix="story-rail" onchange={(value) => (tab = value)} />
			<div class="flex-1 p-[16px] text-small text-fg-muted">The "{curTab}" tab.</div>
		</div>
	{/if}
{:else if kind === "SettingsDialogShell"}
	<Button variant="secondary" size="sm" onclick={() => (shown = true)}>Organization settings</Button>
	{#if shown}
		<SettingsDialogShell title={a.title} subtitle={a.subtitle} items={SHELL_TABS} value={shellTab} idPrefix="story-shell" closeLabel="Close organization settings" onchange={(value) => (shellTab = value)} onclose={() => (shown = false)} data-dialog="story-settings-shell">
			<SettingsHeading first title={SHELL_TABS.find((t) => t.value === shellTab)?.label ?? ""} description="The open tab scrolls here, between the header and the foot." />
			<SettingsPanel><p class="m-0 text-small text-fg-muted">The rows of the "{shellTab}" tab.</p></SettingsPanel>
			{#snippet footer()}
				<DialogFooter justify="between">
					<span class="min-w-0 truncate text-small text-fg-muted">Each section saves its own changes</span>
					<Button variant="secondary" size="sm" onclick={() => (shown = false)}>Done</Button>
				</DialogFooter>
			{/snippet}
		</SettingsDialogShell>
	{/if}
{:else if kind === "SettingsSection"}
	<div class="w-full max-w-[560px]">
		<SettingsSection title={a.title} description={a.description}>
			{#snippet aside()}{#if a.aside}<span class="text-small">{a.aside}</span>{/if}{/snippet}
			<div class="rounded-panel bg-bg px-[12px] py-[10px] text-small text-fg-muted">The rows of the section.</div>
		</SettingsSection>
	</div>
{:else if kind === "StatTile"}
	<div class="w-[240px]">
		<StatTile label={a.label} value={a.value} detail={a.detail} stale={a.stale}>
			{#snippet trend()}{#if a.trend}<Sparkline points={CPU} label="{a.label} over the last two minutes" format={(v) => `${v}`} width={54} stale={a.stale} />{/if}{/snippet}
			{#if a.meter}<Meter label={a.label} value={0.38} />{/if}
			{#if a.action}<button type="button" class="cursor-pointer self-start border-0 bg-transparent p-0 font-mono text-small text-fg-muted underline underline-offset-2 hover:text-fg">{a.action}</button>{/if}
		</StatTile>
	</div>
{:else if kind === "DeltaBadge"}
	<DeltaBadge current={a.current} previous={a.previous} kind={a.deltaKind} good={a.good} />
{:else if kind === "TrendChart"}
	<div class="w-full">
		<TrendChart
			label="Agent turns per day"
			labels={DAYS}
			area={a.area}
			series={a.two
				? [
						{ name: "opus, before", values: BEFORE.map((v) => v / 3), tone: "previous", dashed: true },
						{ name: "sonnet", values: NOW.map((v) => v / 2.4), tone: "accent" },
						{ name: "opus", values: NOW.map((v) => v / 2.8), tone: "darkest" },
					]
				: [
						{ name: "14 days before", values: BEFORE, tone: "previous", dashed: true },
						{ name: "Last 14 days", values: NOW, tone: "darkest" },
					]}
		/>
	</div>
{:else if kind === "ColumnChart"}
	<div class="w-full">
		{#if a.mode === "grouped"}
			<ColumnChart mode="grouped" label="New accounts per week" labels={DAYS} series={[{ name: "Before", values: BEFORE.map((v) => Math.round(v / 50)), tone: "light" }, { name: "Now", values: NOW.map((v) => Math.round(v / 50)), tone: "darkest" }]} />
		{:else}
			<ColumnChart
				label="Cost per day, by model"
				labels={DAYS}
				format={(v) => `$${v.toFixed(0)}`}
				series={[
					{ name: "opus", values: NOW.map((v) => v / 20), tone: "darkest" },
					{ name: "sonnet", values: NOW.map((v) => v / 40), tone: "dark" },
					{ name: "haiku", values: NOW.map((v) => v / 120), tone: "mid" },
				]}
				line={a.line ? { name: "14 days before", values: BEFORE.map((v) => v / 12) } : undefined}
			/>
		{/if}
	</div>
{:else if kind === "ChartLegend"}
	<ChartLegend items={[{ label: "claude-opus-5-5", tone: "darkest" }, { label: "claude-sonnet-5-5", tone: "dark" }, { label: "Last 30 days", tone: "darkest", mark: "line" }, { label: "30 days before", tone: "previous", mark: "dashed" }]} />
{:else if kind === "Sparkline"}
	<Sparkline points={trend} label={a.label} format={(v) => `${v} ${a.unit}`} max={a.max || undefined} width={a.width} height={a.height} stale={a.stale} />
{:else if kind === "Meter"}
	<div class="w-full max-w-[360px]"><Meter label={a.label} showLabel value={meterValue} text={a.text} stale={a.stale} /></div>
{:else if kind === "UsageRow"}
	<div class="w-full max-w-[620px]">
		<UsageRow name={a.name} kind={a.rowKind} running={a.running} cpu={a.running ? Number(a.cpu) : null} cpuText={a.running ? a.cpuText : "None"} memory={a.running ? Number(a.memory) : null} memoryText={a.running ? a.memoryText : "None"} network={a.running ? a.network : undefined} processes={a.running ? a.processes : undefined} peak={a.peak || undefined} kills={a.kills || undefined} stale={a.stale} />
	</div>
{:else if kind === "StackedBar"}
	<div class="w-full max-w-[620px]"><StackedBar label={a.label} {segments} stale={a.stale} /></div>
{:else if kind === "LimitField"}
	<div class="w-full max-w-[620px]">
		<LimitField label={a.label} unit={a.unit} step={a.step} min={a.min} max={a.max} value={limitValue} presets={limitPresets} hint={a.hint || undefined} disabled={a.disabled} onchange={(value) => (limit = value)} />
	</div>
{:else if kind === "ProcessTable"}
	<div class="w-full max-w-[680px]">
		{#if a.readonly}
			<ProcessTable processes={processes.slice(0, 2)} />
		{:else}
			<ProcessTable {processes} busy={killing} onkill={kill} />
		{/if}
	</div>
{:else if kind === "SettingsListRow"}
	<div class="w-full max-w-[620px]">
		<SettingsListRow title={a.title} meta={a.meta || undefined} value={a.value || undefined} busy={a.busy}>
			{#snippet leading()}{#if a.leading}<Status label={a.leading} tone="info" />{/if}{/snippet}
			{#snippet actions()}
				{#if a.actions}<Button variant="secondary" size="sm" disabled={a.busy}>{a.actions}</Button>{/if}
			{/snippet}
		</SettingsListRow>
	</div>
{:else if kind === "SettingsPanel"}
	<div class="w-full max-w-[620px]">
		{#if a.variant === "list"}
			<SettingsPanel variant="list" as="ul">
				<li class="py-[10px] text-small">ada@northport.dev</li>
				<li class="border-t border-line py-[10px] text-small">grace@northport.dev</li>
			</SettingsPanel>
		{:else}
			<SettingsPanel>
				<span class="text-small font-medium">Allowed email domains</span>
				<span class="text-small text-fg-muted">Anyone you invite can join, whatever their address.</span>
			</SettingsPanel>
		{/if}
	</div>
{:else if kind === "SettingsLayout"}
	<div class="w-full max-w-[760px] rounded-panel border border-line p-[16px]">
		<SettingsLayout items={ACCOUNT} label="Account (story)">
			<p class="m-0 text-small text-fg-muted">The "{curSection}" section.</p>
			<div class="flex gap-[6px]">
				{#each ACCOUNT as item (item.id)}<Button variant="ghost" size="sm" onclick={() => (section = item.id)}>{item.label}</Button>{/each}
			</div>
		</SettingsLayout>
	</div>
{:else if kind === "SettingsHeading"}
	<div class="flex w-full max-w-[620px] flex-col gap-[12px]">
		<SettingsHeading first={a.first} title={a.title} description={a.description}>
			{#snippet aside()}{#if a.aside}<Button variant="secondary" size="sm">{a.aside}</Button>{/if}{/snippet}
		</SettingsHeading>
	</div>
{:else if kind === "ChipListField"}
	<div class="w-full max-w-[560px]">
		{#if a.items === "empty"}
			<ChipListField label={a.label} items={[]} prefix="@" placeholder="example.com" empty="Anyone you invite can join." value="" disabled={a.disabled} oninput={noop} onadd={noop} onremove={noop} />
		{:else}
			<ChipListField
				name="story-domains"
				label={a.label}
				items={domains}
				prefix="@"
				placeholder="northport.dev"
				addLabel="Add domain"
				value={domainDraft}
				error={domainError}
				disabled={a.disabled}
				oninput={(v) => ((domainDraft = v), (domainError = null))}
				onadd={addDomain}
				onremove={(d) => (domains = domains.filter((x) => x !== d))}
			/>
		{/if}
	</div>
{:else if kind === "QrCode"}
	<QrCode modules={QR} label="QR code to add Yard to an authenticator app" size={a.size} />
{:else if kind === "ApiKeySecret"}
	<div class="w-full max-w-[560px]">
		<ApiKeySecret name={a.name} secret="yard_pk_3f9a1c0be17d5e6a8f2c4b90d1e3a7c5f6b8d9e0a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4" graceUntil={a.graceUntil || undefined} oncopy={noop} ondone={noop} />
	</div>
{:else if kind === "RecoveryCodes"}
	<div class="w-full max-w-[560px]"><RecoveryCodes codes={CODES.slice(0, a.count)} oncopy={noop} ondownload={noop} ondone={noop} /></div>
{:else if kind === "ContainerUsageTable"}
	<ContainerUsageTable rows={a.rows === "two" ? USAGE.slice(0, 2) : USAGE} label="Containers in Northport" stale={a.stale} />
{:else if kind === "OverSeatsStrip"}
	{#if a.owner}
		<OverSeatsStrip headline={a.headline} detail="Editing needs a license, which is yours in every organization you're in; workspaces you create are yours to edit without one. Monitors keep running." planHref="#" />
	{:else}
		<OverSeatsStrip headline={a.headline} detail="Ask an owner of Northport to pay for your license." />
	{/if}
{:else if kind === "PlanTable"}
	{#if a.loading}
		<PlanTable plans={[]} empty="Loading the plans…" />
	{:else}
		<PlanTable plans={a.freeOnly ? PLAN_ROWS.slice(0, 1) : PLAN_ROWS} updated="Prices updated 1 Oct 2026" note={a.note || undefined} />
	{/if}
{:else if kind === "PlanPicker"}
	<div class="w-full max-w-[640px]"><PlanPicker plans={PLAN_CHOICES} value={planChoice ?? a.value} onchange={(id) => (planChoice = id)} /></div>
{:else if kind === "SizingTable"}
	<div class="w-full max-w-[560px]"><SizingTable rows={SIZE_ROWS} /></div>
{/if}
