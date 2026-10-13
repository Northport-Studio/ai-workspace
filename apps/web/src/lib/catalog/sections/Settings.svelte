<script lang="ts">
	import { encode } from "uqr";
	import {
		Button,
		DialogFooter,
		OverSeatsStrip,
		PlanPicker,
		PlanTable,
		SizingTable,
		ApiKeySecret,
		ChipListField,
		ContainerUsageTable,
		LimitField,
		Meter,
		Status,
		ProcessTable,
		QrCode,
		RecoveryCodes,
		SettingsDialogShell,
		SettingsHeading,
		SettingsLayout,
		SettingsListRow,
		SettingsPanel,
		SettingsSection,
		Sparkline,
		StackedBar,
		StatTile,
		TabRail,
		UsageRow,
		type ContainerUsageRow,
		type ProcessRow,
		type StackedSegment,
	} from "@yard/shared/ui";
	import Demo from "../Demo.svelte";

	let shellOpen = $state(false);
	let shellTab = $state("general");
	const SHELL_TABS = [
		{ value: "general", label: "General" },
		{ value: "members", label: "Members" },
		{ value: "billing", label: "Billing" },
	];

	let section = $state("security");
	const ACCOUNT = $derived(
		[
			{ id: "profile", label: "Profile" },
			{ id: "security", label: "Security" },
			{ id: "agents", label: "Agents" },
			{ id: "github", label: "GitHub" },
		].map((item) => ({ ...item, href: `#SettingsLayout`, active: item.id === section })),
	);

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

	let tab = $state("resources");
	const TABS = [
		{ value: "general", label: "General" },
		{ value: "runner", label: "Runner" },
		{ value: "resources", label: "Resources" },
		{ value: "processes", label: "Processes" },
		{ value: "projects", label: "Projects", count: 3 },
		{ value: "access", label: "Access" },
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

	let cpus = $state<number | null>(2);
	let memory = $state<number | null>(null);
	// Billing: what the pricing page, Settings → Billing and the over-seats strip are made of.
	import { SIZES } from "@yard/shared";
	import { demoPlanCatalog } from "../billing-demo.ts";
	import { planRows } from "#lib/state/public-plans.svelte.ts";
	const PLAN_ROWS = planRows({ plans: demoPlanCatalog, updatedAt: "2026-10-01T09:00:00.000Z" });
	const PLAN_CHOICES = [
		{ id: "free", name: "Solo", description: "1 person, no viewers: remove 3 people first.", price: "€0", per: "", current: true, tooSmall: "1 person, no viewers: remove 3 people first." },
		{ id: "team2", name: "Team 2", description: "Up to 2 people: remove 1 or make them a viewer first.", price: "€99.90", per: "/ year", perMonth: "€8.32 a month", tooSmall: "Up to 2 people: remove 1 or make them a viewer first." },
		{ id: "team5", name: "Team 5", description: "Up to 5 people. Fits your 3.", price: "€199.90", per: "/ year", perMonth: "€16.65 a month" },
		{ id: "team10", name: "Team 10", description: "Up to 10 people.", price: "€299.90", per: "/ year", perMonth: "€24.99 a month" },
		{ id: "business", name: "Business", description: "Any number of people.", price: "€499.90", per: "/ year", perMonth: "€41.65 a month", unavailable: "Payments are not set up yet" },
	];
	let planChoice = $state("team5");
	const SIZE_ROWS = SIZES.map((s) => ({ id: s.id, label: `${s.label}, ${s.agentsAtOnce} ${s.agentsAtOnce === 1 ? "agent" : "agents"}`, cpus: s.cpus, memoryGb: s.memoryGb, diskGb: s.diskGb, strong: s.id === "solo" }));
</script>

<Demo name="TabRail" note="the rail of a wide dialog; the strip a phone gets" column>
	<div class="flex h-[232px] w-full max-w-[520px] overflow-hidden rounded-panel border border-line">
		<TabRail items={TABS} value={tab} label="Settings (rail)" layout="rail" idPrefix="demo-rail" onchange={(value) => (tab = value)} />
		<div class="flex-1 p-[16px] text-small text-fg-muted">The "{tab}" tab.</div>
	</div>
	<div class="w-full max-w-[360px] overflow-hidden rounded-panel border border-line">
		<TabRail items={TABS} value={tab} label="Settings (strip)" layout="strip" idPrefix="demo-strip" onchange={(value) => (tab = value)} />
		<div class="p-[16px] text-small text-fg-muted">The "{tab}" tab.</div>
	</div>
</Demo>

<Demo name="SettingsDialogShell" note="workspace and organization settings: a title, whose settings they are, a tab per subject, a foot">
	<Button variant="secondary" size="sm" onclick={() => (shellOpen = true)}>Organization settings</Button>
</Demo>

{#if shellOpen}
	<SettingsDialogShell title="Organization settings" subtitle="Northport Studio" items={SHELL_TABS} value={shellTab} idPrefix="demo-shell" closeLabel="Close organization settings" onchange={(value) => (shellTab = value)} onclose={() => (shellOpen = false)} data-dialog="demo-settings-shell">
		<SettingsHeading first title={SHELL_TABS.find((t) => t.value === shellTab)?.label ?? ""} description="The open tab scrolls here, between the header and the foot." />
		<SettingsPanel><p class="m-0 text-small text-fg-muted">The rows of the "{shellTab}" tab.</p></SettingsPanel>
		{#snippet footer()}
			<DialogFooter justify="between">
				<span class="min-w-0 truncate text-small text-fg-muted">Each section saves its own changes</span>
				<Button variant="secondary" size="sm" onclick={() => (shellOpen = false)}>Done</Button>
			</DialogFooter>
		{/snippet}
	</SettingsDialogShell>
{/if}

<Demo name="SettingsSection" note="heading, what it is about, an aside" column>
	<div class="max-w-[560px]">
		<SettingsSection title="Usage" description="What this workspace's containers use right now.">
			{#snippet aside()}<span class="text-small">Live, every 5 s</span>{/snippet}
			<div class="rounded-panel bg-bg px-[12px] py-[10px] text-small text-fg-muted">The rows of the section.</div>
		</SettingsSection>
	</div>
</Demo>

<Demo name="StatTile" note="with a trend, with a meter, without a reading, stale, memory kills with the last command">
	<div class="grid w-full max-w-[720px] grid-cols-2 gap-[8px] md:grid-cols-4">
		<StatTile label="CPU" value="7%" detail="2.1 of 32 cores on this runner">
			{#snippet trend()}<Sparkline points={CPU} label="CPU over the last two minutes" format={(v) => `${v} cores`} width={54} />{/snippet}
		</StatTile>
		<StatTile label="GPU, RTX 4090" value="64%" detail="9.1 GB of 24 GB video memory"><Meter label="GPU memory" value={0.38} /></StatTile>
		<StatTile label="Network" value="None" detail="Not measured" />
		<StatTile label="Memory" value="2.4 GB" detail="Peak 3.9 GB, of 128 GB" stale>
			{#snippet trend()}<Sparkline points={MEMORY} label="Memory over the last two minutes" format={(v) => `${v} GB`} width={54} stale />{/snippet}
		</StatTile>
	</div>
	<div class="w-full max-w-[720px]">
		<StatTile label="Memory kills (24 h)" value="2" detail="Last: bun run check in Bulk select for assets, 4m ago">
			<button type="button" class="cursor-pointer self-start border-0 bg-transparent p-0 font-mono text-small text-fg-muted underline underline-offset-2 hover:text-fg">Raise the memory limit</button>
		</StatTile>
	</div>
</Demo>

<Demo name="Sparkline" note="hover for a reading; fixed top; one reading; stale">
	<Sparkline points={CPU} label="CPU" format={(v) => `${v} cores`} />
	<Sparkline points={MEMORY} label="Memory" max={4} format={(v) => `${v} GB`} width={140} height={36} />
	<Sparkline points={[0.4]} label="CPU, first reading" />
	<Sparkline points={CPU} label="CPU, stale" stale />
</Demo>

<Demo name="Meter" note="calm, high, near the limit, nothing to compare with, stale" column>
	<div class="flex w-full max-w-[360px] flex-col gap-[10px]">
		<Meter label="RAM" showLabel value={0.3} text="1.2 GB of 4 GB" />
		<Meter label="RAM" showLabel value={0.81} text="3.2 GB of 4 GB" />
		<Meter label="RAM" showLabel value={0.97} text="3.9 GB of 4 GB" />
		<Meter label="CPU" showLabel value={null} text="38%" />
		<Meter label="CPU" showLabel value={0.5} text="1 of 2 cores" stale />
	</div>
</Demo>

<Demo name="UsageRow" note="the workspace's container, a project near its limits with its peak and memory kills, a stopped one, stale" column>
	<div class="flex w-full max-w-[620px] flex-col gap-[6px]">
		<UsageRow name="Workspace" kind="workspace" running cpu={0.2} cpuText="0.4 of 2 cores" memory={0.3} memoryText="1.2 GB of 4 GB" network="↓ 1.2 GB  ↑ 340 MB" processes={14} />
		<UsageRow name="Bulk select for assets" kind="project" running cpu={0.86} cpuText="1.7 of 2 cores" memory={0.96} memoryText="3.8 GB of 4 GB" network="↓ 96 MB  ↑ 12 MB" processes={31} peak="4.0 GB" kills={2} />
		<UsageRow name="Thumbnail cache" kind="project" running={false} cpu={null} cpuText="None" memory={null} memoryText="None" />
		<UsageRow name="Importer for the old asset format" kind="project" running cpu={null} cpuText="212%" memory={null} memoryText="820 MB" network="↓ 4 MB  ↑ 1 MB" processes={3} stale />
	</div>
</Demo>

<Demo name="StackedBar" note="storage by owner: workspace files, repositories, each project, closed projects; stale; empty" column>
	<div class="flex w-full max-w-[620px] flex-col gap-[18px]">
		<StackedBar label="Storage by owner" segments={STORAGE} />
		<StackedBar label="Storage by owner, stale" segments={STORAGE.slice(0, 3)} stale />
		<StackedBar label="Storage, nothing measured" segments={[]} />
	</div>
</Demo>

<Demo name="LimitField" note="a limit, no limit, disabled, what check runs may borrow" column>
	<div class="flex w-full max-w-[620px] flex-col gap-[14px]">
		<LimitField label="CPU" unit="cores" step={0.5} min={0.5} max={32} value={cpus} presets={[{ value: null, label: "No limit" }, ...[1, 2, 4, 8, 16].map((n) => ({ value: n, label: String(n) }))]} hint="Beyond its share a container is slowed down, not stopped. This runner has 32 cores." onchange={(value) => (cpus = value)} />
		<LimitField label="Memory" unit="GB" step={0.5} min={0.5} max={128} value={memory} presets={[{ value: null, label: "No limit" }, ...[2, 4, 8, 16, 32].map((n) => ({ value: n, label: `${n} GB` }))]} hint="A process that needs more is stopped by the kernel." onchange={(value) => (memory = value)} />
		<LimitField label="Memory" unit="GB" step={0.5} min={0.5} max={128} value={8} presets={[{ value: null, label: "No limit" }, { value: 8, label: "8 GB" }]} disabled onchange={() => {}} />
		<LimitField label="Check runs may use up to" unit="GB" step={0.5} min={4} max={128} value={8} presets={[{ value: null, label: "Off" }, ...[8, 16, 32].map((n) => ({ value: n, label: `${n} GB` }))]} hint="“yard run --memory -- <command>” in a container raises its limit to this while the command runs, when the runner has the memory to spare. The container does not restart." onchange={() => {}} />
	</div>
</Demo>

<Demo name="ProcessTable" note="with Kill; read-only" column>
	<div class="flex w-full max-w-[680px] flex-col gap-[12px]">
		<ProcessTable {processes} busy={killing} onkill={kill} />
		<ProcessTable processes={processes.slice(0, 2)} />
	</div>
</Demo>

<Demo name="SettingsListRow" note="an open project, a closed one, busy, plain" column>
	<div class="flex w-full max-w-[620px] flex-col gap-[6px]">
		<SettingsListRow title="Bulk select for assets" meta="Agent running, step 2 of 5" value="2.6 GB">
			{#snippet leading()}<Status label="Working" tone="info" />{/snippet}
			{#snippet actions()}
				<Button variant="secondary" size="sm">Stop agent</Button>
				<Button variant="secondary" size="sm">Close</Button>
			{/snippet}
		</SettingsListRow>
		<SettingsListRow title="Launch checklist" meta="closed 2 days ago" value="410 MB">
			{#snippet actions()}
				<Button variant="secondary" size="sm">Reopen</Button>
				<Button variant="danger" size="sm">Delete forever</Button>
			{/snippet}
		</SettingsListRow>
		<SettingsListRow title="Onboarding copy with a title that is far too long to fit on the row it is given" meta="closed yesterday" busy>
			{#snippet actions()}<Button variant="secondary" size="sm" disabled>Reopen</Button>{/snippet}
		</SettingsListRow>
		<SettingsListRow title="Pricing survey" />
	</div>
</Demo>

<Demo name="SettingsPanel" note="padded (a form); list (rows divided by lines)" column>
	<div class="flex w-full max-w-[620px] flex-col gap-[12px]">
		<SettingsPanel>
			<span class="text-small font-medium">Allowed email domains</span>
			<span class="text-small text-fg-muted">Anyone you invite can join, whatever their address.</span>
		</SettingsPanel>
		<SettingsPanel variant="list" as="ul">
			<li class="py-[10px] text-small">ada@northport.dev</li>
			<li class="border-t border-line py-[10px] text-small">grace@northport.dev</li>
		</SettingsPanel>
	</div>
</Demo>

<Demo name="SettingsLayout" note="organization settings and Account: the sections on the left, a row on a phone" column>
	<div class="w-full max-w-[760px] rounded-panel border border-line p-[16px]">
		<SettingsLayout items={ACCOUNT} label="Account (demo)">
			<p class="m-0 text-small text-fg-muted">The "{section}" section.</p>
			<div class="flex gap-[6px]">
				{#each ACCOUNT as item (item.id)}<Button variant="ghost" size="sm" onclick={() => (section = item.id)}>{item.label}</Button>{/each}
			</div>
		</SettingsLayout>
	</div>
</Demo>

<Demo name="SettingsHeading" note="a page's first heading; a later one with an aside" column>
	<div class="flex max-w-[620px] flex-col gap-[12px]">
		<SettingsHeading first title="Profile" description="How you appear to the people you work with." />
		<SettingsHeading title="Agents" description="The coding agents that work for you.">
			{#snippet aside()}<Button variant="secondary" size="sm">Add agent</Button>{/snippet}
		</SettingsHeading>
	</div>
</Demo>

<Demo name="ChipListField" note="allowed email domains: a list, an error, empty, read-only" column>
	<div class="flex max-w-[560px] flex-col gap-[16px]">
		<ChipListField
			name="demo-domains"
			label="Allowed email domains"
			items={domains}
			prefix="@"
			placeholder="northport.dev"
			addLabel="Add domain"
			value={domainDraft}
			error={domainError}
			oninput={(v) => ((domainDraft = v), (domainError = null))}
			onadd={addDomain}
			onremove={(d) => (domains = domains.filter((x) => x !== d))}
		/>
		<ChipListField label="Empty" items={[]} prefix="@" placeholder="example.com" empty="Anyone you invite can join." value="" oninput={() => {}} onadd={() => {}} onremove={() => {}} />
		<ChipListField label="Read-only" items={["northport.dev"]} prefix="@" disabled value="" oninput={() => {}} onadd={() => {}} onremove={() => {}} />
	</div>
</Demo>

<Demo name="QrCode" note="an authenticator app setup; dark on paper in every theme">
	<QrCode modules={QR} label="QR code to add Yard to an authenticator app" />
	<QrCode modules={QR} label="Small QR code" size={120} />
</Demo>

<Demo name="ApiKeySecret" note="a new key's secret, shown once; after a rotation it says how long the old one works" column>
	<div class="flex max-w-[560px] flex-col gap-[12px]">
		<ApiKeySecret name="GitHub Actions deploy" secret="yard_pk_3f9a1c0be17d5e6a8f2c4b90d1e3a7c5f6b8d9e0a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4" oncopy={() => {}} ondone={() => {}} />
		<ApiKeySecret name="Nightly report" secret="yard_ok_a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f607" graceUntil="Oct 4, 14:20" oncopy={() => {}} ondone={() => {}} />
	</div>
</Demo>

<Demo name="RecoveryCodes" note="shown once, after the authenticator app is turned on" column>
	<div class="max-w-[560px]">
		<RecoveryCodes codes={CODES} oncopy={() => {}} ondownload={() => {}} ondone={() => {}} />
	</div>
</Demo>

<Demo name="ContainerUsageTable" note="running near a limit, stopped, direct mode (disk only), runner offline; stale" column>
	<ContainerUsageTable rows={USAGE} label="Containers in Northport" />
	<ContainerUsageTable rows={USAGE.slice(0, 2)} label="Containers (stale)" stale />
</Demo>

<Demo name="OverSeatsStrip" note="under the top bar of every page of an organization with more editors than its plan includes; the owner gets Choose a plan and the way to make people viewers (Remove people on Solo, which has none), everyone else only the why" column>
	<OverSeatsStrip headline="Northport has 3 people who can edit, and the Solo plan includes 1." detail="Sam and Alex can view but not change anything or run agents until a plan fits; Team 5 (€19.99/month) does. Monitors keep running and alerting." planHref="#" membersHref="#" membersLabel="Remove people" />
	<OverSeatsStrip headline="Northport has 3 people who can edit, and the Solo plan includes 1." detail="Until a plan fits, only Henrik can change things; you can view everything. Monitors keep running and alerting." />
</Demo>

<Demo name="PlanTable" note="the pricing page's plans, from the API: one table, the free plan first; while they load" column>
	<PlanTable plans={PLAN_ROWS} updated="Prices updated 1 Oct 2026" note="Prices include VAT where it applies." />
	<PlanTable plans={[]} empty="Loading the plans…" />
</Demo>

<Demo name="PlanPicker" note="Settings → Billing: yearly prices, the current plan too small for the editors there are, Team 5 chosen" column>
	<div class="max-w-[640px]"><PlanPicker plans={PLAN_CHOICES} value={planChoice} onchange={(id) => (planChoice = id)} /></div>
</Demo>

<Demo name="SizingTable" note="what a runner's machine needs, from packages/shared/src/sizing.ts; the recommended size in bold" column>
	<div class="max-w-[560px]"><SizingTable rows={SIZE_ROWS} /></div>
</Demo>
