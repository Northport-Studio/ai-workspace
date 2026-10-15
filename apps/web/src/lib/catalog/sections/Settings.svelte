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
	import { euros, PLANS, SIZES } from "@yard/shared";
	const PLAN_ROWS = PLANS.map((p) => ({ id: p.id, name: p.name, summary: p.summary, monthly: euros(p.monthlyCents), yearly: euros(p.yearlyCents), free: p.monthlyCents === 0 }));
	const PLAN_CHOICES = [
		{ id: "free", name: "Solo", description: "1 person, no viewers: remove 3 people first.", price: "€0", per: "", current: true, tooSmall: "1 person, no viewers: remove 3 people first." },
		{ id: "team2", name: "Team 2", description: "Up to 2 people: remove 1 or make them a viewer first.", price: "€99.90", per: "/ year", perMonth: "€8.32 a month", tooSmall: "Up to 2 people: remove 1 or make them a viewer first." },
		{ id: "team5", name: "Team 5", description: "Up to 5 people. Fits your 3.", price: "€199.90", per: "/ year", perMonth: "€16.65 a month" },
		{ id: "team10", name: "Team 10", description: "Up to 10 people.", price: "€299.90", per: "/ year", perMonth: "€24.99 a month" },
		{ id: "business", name: "Business", description: "11 people and more, no upper limit.", price: "€499.90", per: "/ year", perMonth: "€41.65 a month" },
	];
	let planChoice = $state("team5");
	const SIZE_ROWS = SIZES.map((s) => ({ id: s.id, label: `${s.label}, ${s.agentsAtOnce} ${s.agentsAtOnce === 1 ? "agent" : "agents"}`, cpus: s.cpus, memoryGb: s.memoryGb, diskGb: s.diskGb, strong: s.id === "solo" }));
</script>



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





















