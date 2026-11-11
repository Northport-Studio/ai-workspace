<script lang="ts">
	import {
		Avatar,
		Banner,
		Button,
		CodeInput,
		ConfirmDialog,
		DialogBody,
		DialogFooter,
		DialogHeader,
		Divider,
		EmptyState,
		Field,
		Icon,
		IconButton,
		Kbd,
		Menu,
		MenuDivider,
		MenuItem,
		RadioCard,
		Popover,
		ResizeHandle,
		Segmented,
		Select,
		SettingRow,
		Skeleton,
		Status,
		Tabs,
		Tag,
		TextField,
		Toaster,
		Toggle,
		Tooltip,
		type ToastItem,
	} from "@yard/shared/ui";
	import Demo from "../Demo.svelte";

	// Select
	let retention = $state("90");
	let role = $state("Editor");
	let access = $state("view");
	let runner = $state("northport-gpu-01");
	let model = $state("");
	const RETENTION = [
		{ value: "30", label: "30 days" },
		{ value: "90", label: "90 days" },
		{ value: "365", label: "1 year" },
		{ value: "0", label: "Forever" },
	];
	const ROLES = ["Owner", "Editor", "Viewer"].map((r) => ({ value: r, label: r }));
	const ACCESS = [
		{ value: "view", label: "Can view" },
		{ value: "edit", label: "Can edit" },
		{ value: "none", label: "No access" },
	];
	const RUNNER_OPTIONS = [
		{ value: "northport-gpu-01", label: "northport-gpu-01, organization, RTX 4090", hint: "Online" },
		{ value: "yard-standard", label: "yard-standard, official", hint: "Online" },
		{ value: "yard-gpu", label: "yard-gpu, official, Pro", hint: "Online" },
		{ value: "yard-server-01", label: "yard-server-01, organization", hint: "Offline", disabled: true },
	];
	const MODELS = [
		{ value: "opus", label: "Claude Opus, high effort" },
		{ value: "sonnet", label: "Claude Sonnet" },
		{ value: "gpt", label: "OpenAI GPT" },
		{ value: "glm", label: "GLM" },
	];

	// Menu
	let orgButton = $state<HTMLButtonElement | null>(null);
	let orgMenu = $state(false);
	let org = $state("northport");
	const ORGS = [
		{ id: "northport", name: "Northport" },
		{ id: "halcyon", name: "Halcyon Labs" },
	];

	// Popover
	let historyButton = $state<HTMLButtonElement | null>(null);
	let saveButton = $state<HTMLButtonElement | null>(null);
	let popover = $state<"history" | "save" | null>(null);
	let saveMessage = $state("");
	const HISTORY = [
		{ hash: "a91f2c", message: "Linked support thread", head: true },
		{ hash: "7be203", message: "Added northport/atlas and extracted BulkActionBar.tsx", head: false },
		{ hash: "01aa3f", message: "Workspace created", head: false },
	];

	// Tabs
	let containerTab = $state("spec");
	let cursor = $state("select");
	let terminalTab = $state("workspace");

	// Toasts
	let toasts = $state<ToastItem[]>([]);
	let toastSeq = 0;
	function toast(item: Omit<ToastItem, "id">) {
		const id = `t${++toastSeq}`;
		toasts = [...toasts, { ...item, id }];
		setTimeout(() => dismiss(id), item.action ? 6000 : 2600);
	}
	const dismiss = (id: string) => (toasts = toasts.filter((t) => t.id !== id));

	// Dialogs
	let confirm = $state<"move" | "delete" | "busy" | "choices" | null>(null);
	let confirmSquash = $state(true);
	let autoDelete = $state(true);

	// Resizing
	let sidebar = $state(250);
	let sidebarStart = 250;
	let spec = $state(260);
	let panel = $state(90);

	// Wizard pieces
	let stage = $state(2);
	let storage = $state("r2");
	let defaultModel = $state("opus");
	let pickedRunner = $state("yard-standard");
	let defaultContext = $state("selected");
	let catalogFont = $state("default");
	let step = $state(2);
	let nav = $state("ws");
	let subnav = $state("storage");
	let code = $state("4821");
	let verified = $state("");

	const STAGES = ["Explore", "Draft", "Working", "Done"];
	const STORAGE = [
		{ id: "r2", title: "Cloudflare R2", description: "Continuous backup, no egress fees" },
		{ id: "s3", title: "Amazon S3", description: "Your AWS account" },
		{ id: "yard", title: "Yard managed", description: "We host it for you" },
	];
	const MODEL_ROWS = [
		{ id: "opus", title: "Claude Opus", note: "Deepest reasoning" },
		{ id: "sonnet", title: "Claude Sonnet", note: "Fast, balanced" },
		{ id: "gpt", title: "OpenAI GPT", note: "Bring your key" },
		{ id: "glm", title: "GLM", note: "Open weights" },
	];
	const RUNNERS = [
		{ name: "yard-standard", kinds: ["Official"], spec: "4 vCPU, 16 GB, included in plan", online: true },
		{ name: "yard-gpu", kinds: ["Official", "Pro"], spec: "16 vCPU, 64 GB, A10G GPU, metered", online: true },
		{ name: "northport-gpu-01", kinds: ["Organization"], spec: "Linux, 32 CPU, 128 GB, RTX 4090", online: true },
		{ name: "yard-server-01", kinds: ["Organization"], spec: "Linux, 16 CPU, 64 GB", online: false },
	];
	const STEPS = ["Organization", "GitHub", "Storage & history", "Models & integrations", "Invite team"];
	const SETTINGS_NAV = [
		["general", "General"],
		["members", "Members"],
		["repos", "Repositories"],
		["models", "Models"],
		["storage", "Storage & git"],
	] as const;

	// The control states sheet
	const STATES = ["default", "hover", "pressed", "focus", "disabled"] as const;
	type SheetState = (typeof STATES)[number];
	const shown = (s: SheetState) => (s === "default" || s === "disabled" ? undefined : s);
	let sheetSelect = $state("codex");
	const AGENTS = [
		{ value: "codex", label: "Codex" },
		{ value: "claude", label: "Claude Code" },
	];
</script>

<!-- Every control in each state, still (docs/design/tokens.md, States): hover and press change colour only, disabled is the control at half strength. -->
<Demo name="Control states" note="ghost, danger, icon, filter chip, segment, pane tab, menu item, select and search in each state" column>
	{#snippet children()}
		<table class="border-collapse text-left" data-states="controls">
			<thead>
				<tr class="text-small text-fg-muted">
					<th></th>
					{#each ["Default", "Hover", "Pressed", "Focus", "Disabled", "Invalid"] as head (head)}<th class="px-1.5 pb-1 font-medium">{head}</th>{/each}
				</tr>
			</thead>
			<tbody>
				<tr>
					<td class="pr-2 text-small text-fg-muted">Ghost</td>
					{#each STATES as s (s)}<td class="px-1.5 py-2"><Button variant="ghost" size="sm" show={shown(s)} disabled={s === "disabled"}>Clear</Button></td>{/each}
					<td class="px-1.5 py-2 text-small text-fg-muted">n/a</td>
				</tr>
				<tr>
					<td class="pr-2 text-small text-fg-muted">Danger</td>
					{#each STATES as s (s)}<td class="px-1.5 py-2"><Button variant="danger" size="sm" show={shown(s)} disabled={s === "disabled"}><Icon name="trash" size={16} />Delete</Button></td>{/each}
					<td class="px-1.5 py-2 text-small text-fg-muted">n/a</td>
				</tr>
				<tr>
					<td class="pr-2 text-small text-fg-muted">Icon</td>
					{#each STATES as s (s)}<td class="px-1.5 py-2"><IconButton label="More" variant="outline" show={shown(s)} disabled={s === "disabled"}><Icon name="dots" size={16} /></IconButton></td>{/each}
					<td class="px-1.5 py-2 text-small text-fg-muted">n/a</td>
				</tr>
				<tr>
					<td class="pr-2 text-small text-fg-muted">Filter chip</td>
					{#each STATES as s (s)}<td class="px-1.5 py-2"><Button size="sm" pressed={false} show={shown(s)} disabled={s === "disabled"}>Docs <span class="font-normal">14</span></Button></td>{/each}
					<td class="px-1.5 py-2 text-small text-fg-muted">n/a</td>
				</tr>
				<tr>
					<td class="pr-2 text-small text-fg-muted">Segment</td>
					{#each STATES as s (s)}<td class="px-1.5 py-2"><Segmented role="radio" label="Scope" value="" items={[{ value: "last", label: "Last turn", disabled: s === "disabled", data: { "data-show-state": shown(s) } }]} onchange={() => {}} /></td>{/each}
					<td class="px-1.5 py-2 text-small text-fg-muted">n/a</td>
				</tr>
				<tr>
					<td class="pr-2 text-small text-fg-muted">Pane tab</td>
					{#each STATES as s (s)}<td class="px-1.5 py-2"><Tabs class="w-fit" variant="underline" label="Pane" value="" items={[{ value: "plan", label: "Plan", icon: "list", show: shown(s), disabled: s === "disabled" }]} /></td>{/each}
					<td class="px-1.5 py-2 text-small text-fg-muted">n/a</td>
				</tr>
				<tr>
					<td class="pr-2 text-small text-fg-muted">Menu item</td>
					{#each STATES as s (s)}<td class="px-1.5 py-2 [&>button]:w-fit"><MenuItem icon="pin" show={shown(s)} disabled={s === "disabled"} onselect={() => {}}>Pin</MenuItem></td>{/each}
					<td class="px-1.5 py-2 text-small text-fg-muted">n/a</td>
				</tr>
				<tr>
					<td class="pr-2 text-small text-fg-muted">Select</td>
					{#each STATES as s (s)}<td class="px-1.5 py-2"><Select size="sm" label="Agent" hideLabel value={sheetSelect} options={AGENTS} show={shown(s)} disabled={s === "disabled"} onchange={(v) => (sheetSelect = v)} /></td>{/each}
					<td class="px-1.5 py-2 align-top"><Select size="sm" label="Reviewer" hideLabel value="" placeholder="Pick one" options={AGENTS} error="Pick a reviewer" onchange={() => {}} /></td>
				</tr>
				<tr>
					<td class="pr-2 text-small text-fg-muted">Search</td>
					{#each STATES as s (s)}<td class="px-1.5 py-2"><span class="inline-flex rounded-control" data-show-state={s === "focus" ? "focus" : undefined}><TextField class="w-24" size="sm" type="search" ariaLabel="Find a file" placeholder="Find" value="" disabled={s === "disabled"} /></span></td>{/each}
					<td class="px-1.5 py-2 align-top"><TextField class="w-24" size="sm" type="search" ariaLabel="Find a file" value="a((" error="Close the bracket" /></td>
				</tr>
			</tbody>
		</table>
	{/snippet}
</Demo>

<Demo name="MenuItem" note="filled tiles: an icon, the label, and what it does or its shortcut at the end">
	{#snippet children()}
		<div class="flex w-80 flex-col rounded-panel border border-line-overlay bg-surface p-1.5 shadow-overlay" role="menu" aria-label="Mode">
			<MenuItem icon="chat" hint="Answers only" checked={false} onselect={() => {}}>Ask</MenuItem>
			<MenuItem icon="layers" checked onselect={() => {}}>Project</MenuItem>
			<MenuItem icon="monitor" hint="Mocks screens" checked={false} onselect={() => {}}>Prototype</MenuItem>
			<MenuItem icon="target" hint="Keeps going" checked={false} onselect={() => {}}>Goal</MenuItem>
		</div>
	{/snippet}
</Demo>



{#if orgMenu}
	<Menu anchor={orgButton} width={220} label="Organizations" onclose={() => (orgMenu = false)}>
		{#each ORGS as o (o.id)}
			<MenuItem checked={o.id === org} onselect={() => (org = o.id)}>
				{#snippet leading()}<Avatar name={o.name} square accent={o.id === "northport"} letters={1} size={20} />{/snippet}
				{o.name}
			</MenuItem>
		{/each}
		<MenuDivider />
		<MenuItem onselect={() => toast({ text: "New organization" })}>
			{#snippet leading()}<Icon name="plus" size={16} />{/snippet}
			New organization
		</MenuItem>
	</Menu>
{/if}




{#if popover === "history"}
	<Popover anchor={historyButton} width={380} padding={8} maxHeight={320} label="Workspace history" onclose={() => (popover = null)}>
		<div class="px-2 pb-2 pt-1 text-small font-medium text-fg-muted">Workspace history</div>
		{#each HISTORY as commit (commit.hash)}
			<div class="flex items-center gap-2 rounded-control px-2 py-1 {commit.head ? 'bg-accent-subtle' : ''}">
				<span class="font-mono text-small text-accent-text">{commit.hash}</span>
				<span class="min-w-0 flex-1 truncate text-small text-fg">{commit.message}</span>
				{#if !commit.head}<Button variant="secondary" size="sm" onclick={() => (popover = null)}>Revert</Button>{/if}
			</div>
		{/each}
	</Popover>
{:else if popover === "save"}
	<Popover anchor={saveButton} width={340} label="Save to history" onclose={() => (popover = null)}>
		<div class="flex flex-col gap-2">
			<span class="text-body font-medium text-fg">Save 3 changes to history</span>
			<span class="text-small text-fg-muted">Moved Bulk select sketch, edited Support thread, added northport/atlas</span>
			<TextField size="sm" placeholder="Describe this change (optional)" value={saveMessage} oninput={(v) => (saveMessage = v)} onenter={() => (popover = null)} />
			<div class="flex items-center justify-between">
				<span class="text-small text-fg-muted">Autosaves 20s after you stop editing</span>
				<Button variant="primary" size="sm" onclick={() => (popover = null)}>Save</Button>
			</div>
		</div>
	</Popover>
{/if}





<Toaster {toasts} ondismiss={dismiss} onaction={(id) => dismiss(id)} />


{#if confirm === "choices"}
	<ConfirmDialog title="Queue 2 projects for merge?" body="Yard merges their pull requests one project at a time, in this order." confirmLabel="Queue for merge" onconfirm={() => (confirm = null)} oncancel={() => (confirm = null)}>
		<Segmented items={[{ value: "squash", label: "Squash" }, { value: "merge", label: "Merge commit" }]} value={confirmSquash ? "squash" : "merge"} label="Merge method" onchange={(value) => (confirmSquash = value === "squash")} />
	</ConfirmDialog>
{:else if confirm === "move"}
	<ConfirmDialog
		title={'Move 2 block(s) into "Design references"?'}
		body="They leave the canvas and live inside this group. Projects that linked them keep the link."
		confirmLabel="Move into group"
		onconfirm={() => (confirm = null)}
		oncancel={() => (confirm = null)}
	/>
{:else if confirm}
	<ConfirmDialog
		tone="danger"
		busy={confirm === "busy"}
		title={'Delete project "Billing banner copy"?'}
		body="Its worktrees and project shell are removed. Linked blocks stay on the workspace canvas. Open PRs are not affected."
		confirmLabel="Delete project"
		onconfirm={() => (confirm = null)}
		oncancel={() => (confirm = null)}
	/>
{/if}






















