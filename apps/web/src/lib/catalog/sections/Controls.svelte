<script lang="ts">
	import {
		Avatar,
		Badge,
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
		IconButton,
		Kbd,
		Menu,
		MenuDivider,
		MenuItem,
		NavRow,
		OptionCard,
		OptionRow,
		Pill,
		Popover,
		ProgressBar,
		ResizeHandle,
		SegmentBar,
		Segmented,
		Select,
		SettingRow,
		Skeleton,
		SplitPane,
		StageTracker,
		StatusDot,
		StepList,
		TabBar,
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
		{ value: "northport-gpu-01", label: "northport-gpu-01 · org · RTX 4090", hint: "online" },
		{ value: "yard-standard", label: "yard-standard · official", hint: "online" },
		{ value: "yard-gpu", label: "yard-gpu · official · Pro", hint: "online" },
		{ value: "yard-server-01", label: "yard-server-01 · org", hint: "offline", disabled: true },
	];
	const MODELS = [
		{ value: "opus", label: "Claude Opus · high effort" },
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
		{ name: "yard-standard", kind: "OFFICIAL", spec: "4 vCPU · 16 GB · included in plan", online: true },
		{ name: "yard-gpu", kind: "OFFICIAL · PRO", spec: "16 vCPU · 64 GB · A10G GPU · metered", online: true },
		{ name: "northport-gpu-01", kind: "ORG", spec: "Linux · 32 CPU · 128 GB · RTX 4090", online: true },
		{ name: "yard-server-01", kind: "ORG", spec: "Linux · 16 CPU · 64 GB · offline", online: false },
	];
	const STEPS = ["Organization", "GitHub", "Storage & history", "Models & integrations", "Invite team"];
	const SETTINGS_NAV = [
		["general", "General"],
		["members", "Members"],
		["repos", "Repositories"],
		["models", "Models"],
		["storage", "Storage & git"],
	] as const;
</script>

<Demo name="Select" note="custom listbox: arrows, Home/End, type-ahead, Enter, Escape; a label can be visible or for assistive tech only" column>
	<div class="flex flex-wrap items-end gap-[16px]">
		<Select value={retention} options={RETENTION} onchange={(v) => (retention = v)} />
		<Select size="sm" label="Role of Hannah Lee" hideLabel value={role} options={ROLES} onchange={(v) => (role = v)} />
		<Select size="sm" value={access} options={ACCESS} onchange={(v) => (access = v)} />
		<Select value={model} options={MODELS} placeholder="Choose a model" onchange={(v) => (model = v)} />
		<Select value="90" options={RETENTION} disabled onchange={() => {}} />
	</div>
	<div class="max-w-[420px]">
		<Select label="Runner" full value={runner} options={RUNNER_OPTIONS} onchange={(v) => (runner = v)} />
	</div>
</Demo>

<Demo name="Menu" note="anchored panel; arrows, Escape, click outside; closes after a choice" surface="deep">
	<button
		bind:this={orgButton}
		type="button"
		aria-haspopup="menu"
		aria-expanded={orgMenu}
		onclick={() => (orgMenu = !orgMenu)}
		class="flex w-[220px] items-center gap-[10px] rounded-panel p-[8px] text-left text-fg {orgMenu ? 'bg-surface-hover' : ''}"
	>
		<Avatar name={ORGS.find((o) => o.id === org)!.name} square accent={org === "northport"} letters={1} />
		<span class="flex-1 text-small font-semibold">{ORGS.find((o) => o.id === org)!.name}</span>
		<span class="text-small text-fg-muted">▾</span>
	</button>
	{#if orgMenu}
		<Menu anchor={orgButton} width={220} label="Organizations" onclose={() => (orgMenu = false)}>
			{#each ORGS as o (o.id)}
				<MenuItem checked={o.id === org} onselect={() => (org = o.id)}>
					{#snippet leading()}<Avatar name={o.name} square accent={o.id === "northport"} letters={1} size={20} />{/snippet}
					{o.name}
				</MenuItem>
			{/each}
			<MenuDivider />
			<MenuItem onselect={() => toast({ text: "New organization" })}>+ New organization</MenuItem>
		</Menu>
	{/if}
</Demo>

<Demo name="MenuItem" note="default, checked, danger, disabled, leading snippet">
	<div role="menu" aria-label="Block actions" class="flex w-[220px] flex-col rounded-panel border border-line-strong bg-surface p-[5px] shadow-overlay">
		<MenuItem onselect={() => toast({ text: "Opened project" })}>Open project</MenuItem>
		<MenuItem onselect={() => toast({ text: "Terminal opened" })}>Terminal</MenuItem>
		<MenuItem disabled onselect={() => {}}>Open PRs (nothing pushed)</MenuItem>
		<MenuItem tone="danger" onselect={() => (confirm = "delete")}>Delete…</MenuItem>
	</div>
	<div role="menu" aria-label="Organizations" class="flex w-[220px] flex-col rounded-panel border border-line-strong bg-surface p-[5px] shadow-overlay">
		<MenuItem checked onselect={() => {}}>
			{#snippet leading()}<Avatar name="Northport" square accent letters={1} size={20} />{/snippet}
			Northport
		</MenuItem>
		<MenuItem checked={false} onselect={() => {}}>
			{#snippet leading()}<Avatar name="Halcyon Labs" square letters={1} size={20} />{/snippet}
			Halcyon Labs
		</MenuItem>
	</div>
</Demo>

<Demo name="MenuDivider">
	<div role="menu" aria-label="Account" class="flex w-[220px] flex-col rounded-panel border border-line-strong bg-surface p-[5px] shadow-overlay">
		<MenuItem onselect={() => {}}>Account settings</MenuItem>
		<MenuItem onselect={() => {}}>Agent accounts</MenuItem>
		<MenuDivider />
		<MenuItem onselect={() => {}}>Sign out</MenuItem>
	</div>
</Demo>

<Demo name="Popover" note="footer history (padding 8, scrolls) and save (padding 12) popovers" surface="deep">
	<button
		bind:this={historyButton}
		type="button"
		onclick={() => (popover = popover === "history" ? null : "history")}
		class="flex items-center gap-[7px] rounded-control px-[8px] py-[4px] font-mono text-small text-fg"
	>
		<StatusDot tone="accent" size={7} />a91f2c · main ▾
	</button>
	<button
		bind:this={saveButton}
		type="button"
		onclick={() => (popover = popover === "save" ? null : "save")}
		class="rounded-control bg-warn-bg px-[9px] py-[4px] font-mono text-small text-warn-text"
	>
		● 3 unsaved
	</button>
	{#if popover === "history"}
		<Popover anchor={historyButton} width={380} padding={8} maxHeight={320} label="Workspace history" onclose={() => (popover = null)}>
			<div class="px-[8px] pb-[8px] pt-[4px] font-mono text-small font-medium text-fg-muted">WORKSPACE HISTORY</div>
			{#each HISTORY as commit (commit.hash)}
				<div class="flex items-center gap-[8px] rounded-control px-[8px] py-[5px] {commit.head ? 'bg-accent-subtle' : ''}">
					<span class="font-mono text-small text-accent-text">{commit.hash}</span>
					<span class="min-w-0 flex-1 truncate text-small text-fg">{commit.message}</span>
					{#if !commit.head}<Button variant="secondary" size="sm" onclick={() => (popover = null)}>Revert</Button>{/if}
				</div>
			{/each}
		</Popover>
	{:else if popover === "save"}
		<Popover anchor={saveButton} width={340} label="Save to history" onclose={() => (popover = null)}>
			<div class="flex flex-col gap-[8px]">
				<span class="font-mono text-small font-medium text-fg-muted">SAVE TO HISTORY · 3 CHANGE(S)</span>
				<span class="text-small text-fg-muted">Moved Bulk select sketch · Edited Support thread · Added northport/atlas</span>
				<TextField size="sm" placeholder="Describe this change (optional)" value={saveMessage} oninput={(v) => (saveMessage = v)} onenter={() => (popover = null)} />
				<div class="flex items-center justify-between">
					<span class="text-small text-fg-muted">Autosaves 20s after you stop editing</span>
					<Button variant="primary" size="sm" onclick={() => (popover = null)}>Save</Button>
				</div>
			</div>
		</Popover>
	{/if}
</Demo>

<Demo name="Tooltip" note="400 ms hover, immediately on keyboard focus">
	<Tooltip text="Toggle sidebar"><IconButton label="Toggle sidebar">[</IconButton></Tooltip>
	<Tooltip text="Workspace settings" placement="bottom"><IconButton label="Workspace settings">⚙</IconButton></Tooltip>
	<Tooltip text="Locks spec.md and creates the worktrees"><Button variant="primary" size="sm">Work →</Button></Tooltip>
	<Tooltip text="runner · northport-gpu-01" placement="bottom-start"><Pill tone="green">online</Pill></Tooltip>
</Demo>

<Demo name="Segmented" note="inset (project tabs) and raised (canvas mode) with key hints">
	<Segmented
		label="Project view"
		items={[
			{ value: "spec", label: "Canvas + spec" },
			{ value: "files", label: "Files" },
			{ value: "git", label: "Git" },
		]}
		value={containerTab}
		onchange={(v) => (containerTab = v)}
	/>
	<Segmented
		label="Canvas mode"
		variant="raised"
		items={[
			{ value: "select", label: "Select", hint: "V" },
			{ value: "hand", label: "Hand", hint: "H" },
		]}
		value={cursor}
		onchange={(v) => (cursor = v)}
	/>
</Demo>

<Demo name="TabBar" note="bottom panel tabs with a trailing close button" surface="deep" column>
	<TabBar
		label="Terminals"
		items={[
			{ value: "workspace", label: "workspace" },
			{ value: "c1", label: "bulk-select-asset-grid" },
			{ value: "c2", label: "billing-banner-copy" },
		]}
		value={terminalTab}
		onchange={(v) => (terminalTab = v)}
	>
		{#snippet trailing()}
			<button type="button" aria-label="Close panel" class="text-small text-fg-muted hover:text-fg">×</button>
		{/snippet}
	</TabBar>
	<TabBar items={[{ value: "worktrees", label: "Worktrees" }]} value="worktrees" onchange={() => {}} />
</Demo>

<Demo name="Toaster" note="bottom center; the page removes a toast after 2.6 s">
	<Button variant="secondary" size="sm" onclick={() => toast({ text: "Saved to history" })}>Show toast</Button>
	<Button variant="secondary" size="sm" onclick={() => toast({ text: "Deleted Support thread", action: { label: "Undo" } })}>With action</Button>
	<Button variant="secondary" size="sm" onclick={() => toast({ text: "Runner northport-gpu-01 is offline. Changes were not saved.", tone: "error" })}>Error</Button>
	<Toaster {toasts} ondismiss={dismiss} onaction={(id) => dismiss(id)} />
</Demo>

<Demo name="ConfirmDialog" note="accent, danger and busy; with choices under the body (the merge queue's confirm)">
	<Button variant="secondary" size="sm" onclick={() => (confirm = "move")}>Move into group</Button>
	<Button variant="danger" size="sm" onclick={() => (confirm = "delete")}>Delete project…</Button>
	<Button variant="secondary" size="sm" onclick={() => (confirm = "busy")}>Busy</Button>
	<Button variant="secondary" size="sm" onclick={() => (confirm = "choices")}>With choices</Button>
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
</Demo>

<Demo name="DialogHeader" note="title with and without a description" column>
	<div class="flex max-w-[520px] flex-col overflow-hidden rounded-panel border border-line-strong bg-surface">
		<DialogHeader title="Create spec" description="Starts a new project with its own worktrees and spec.md. Linked blocks stay on the workspace canvas." />
	</div>
	<div class="flex max-w-[520px] flex-col overflow-hidden rounded-panel border border-line-strong bg-surface">
		<DialogHeader title="Workspace settings" />
	</div>
</Demo>

<Demo name="DialogBody" note="header + body + footer assembled as in Workspace settings" column>
	<div class="flex max-w-[520px] flex-col overflow-hidden rounded-panel border border-line-strong bg-surface">
		<DialogHeader title="Workspace settings" />
		<DialogBody>
			<TextField label="Name" size="sm" value="Asset library" />
			<Select label="Runner" full value={runner} options={RUNNER_OPTIONS} onchange={(v) => (runner = v)} />
			<div class="flex items-center gap-[12px] rounded-panel bg-bg px-[12px] py-[10px]">
				<div class="flex flex-1 flex-col gap-[2px]">
					<span class="text-small">Delete project worktrees when done</span>
					<span class="text-small text-fg-muted">Branches stay on the remote; files stay in storage for the org retention period</span>
				</div>
				<Toggle checked={autoDelete} label="Delete project worktrees when done" onchange={(v) => (autoDelete = v)} />
			</div>
		</DialogBody>
		<DialogFooter><Button variant="primary" size="sm">Save</Button></DialogFooter>
	</div>
</Demo>

<Demo name="DialogFooter" note="justify end and between" column>
	<div class="flex max-w-[520px] flex-col overflow-hidden rounded-panel border border-line-strong bg-surface">
		<DialogFooter>
			<Button variant="ghost" size="sm">Cancel</Button>
			<Button variant="primary" size="sm">Create project</Button>
		</DialogFooter>
	</div>
	<div class="flex max-w-[520px] flex-col overflow-hidden rounded-panel border border-line-strong bg-surface">
		<DialogFooter justify="between">
			<Button variant="secondary" size="sm">Copy link</Button>
			<Button variant="primary" size="sm">Done</Button>
		</DialogFooter>
	</div>
</Demo>

<Demo name="ResizeHandle" note="drag, or focus and use the arrow keys (16px steps)" column>
	<div class="flex h-[120px] overflow-hidden rounded-panel border border-line bg-bg">
		<div class="flex-none bg-bg p-[10px] font-mono text-small text-fg-muted" style="width:{sidebar}px">sidebar · {sidebar}px</div>
		<ResizeHandle
			direction="horizontal"
			side="right"
			label="Resize sidebar"
			ondragstart={() => (sidebarStart = sidebar)}
			ondrag={(d) => (sidebar = Math.min(520, Math.max(180, sidebarStart + d)))}
		/>
		<div class="min-w-0 flex-1 p-[10px] font-mono text-small text-fg-muted">canvas</div>
	</div>
	<div class="flex h-[90px] flex-col overflow-hidden rounded-panel border border-line bg-bg">
		<div class="flex-1 p-[10px] font-mono text-small text-fg-muted">canvas</div>
		<ResizeHandle direction="vertical" side="left" size={6} label="Resize bottom panel" ondrag={() => {}} />
		<div class="h-[34px] flex-none bg-bg p-[10px] font-mono text-small text-fg-muted">vertical handle, border on top</div>
	</div>
</Demo>

<Demo name="SplitPane" note="the parent owns the size; min / max clamp it" column>
	<div class="h-[150px] overflow-hidden rounded-panel border border-line bg-bg">
		<SplitPane direction="horizontal" fixed="second" size={spec} min={180} max={420} label="Resize spec pane" onresize={(v) => (spec = v)}>
			{#snippet first()}<div class="canvas-dots h-full p-[10px] font-mono text-small text-fg-muted">PROJECT CANVAS</div>{/snippet}
			{#snippet second()}<div class="h-full bg-surface p-[12px] text-small text-fg-muted">spec.md · {spec}px (180–420)</div>{/snippet}
		</SplitPane>
	</div>
	<div class="h-[170px] overflow-hidden rounded-panel border border-line bg-bg">
		<SplitPane direction="vertical" fixed="second" size={panel} min={50} max={130} label="Resize terminal" onresize={(v) => (panel = v)}>
			{#snippet first()}<div class="canvas-dots h-full p-[10px] font-mono text-small text-fg-muted">CANVAS</div>{/snippet}
			{#snippet second()}<div class="h-full bg-bg p-[10px] font-mono text-small text-fg-muted">terminal · {panel}px (50–130)</div>{/snippet}
		</SplitPane>
	</div>
</Demo>

<Demo name="StageTracker" note="header tracker; click a row to move the stage" surface="deep" column>
	{#each STAGES as _, i (i)}
		<StageTracker stages={STAGES} current={i} />
	{/each}
	<div class="flex items-center gap-[10px]">
		<StageTracker stages={STAGES} current={stage} />
		<Button variant="secondary" size="sm" onclick={() => (stage = (stage + 1) % 4)}>Advance</Button>
	</div>
</Demo>

<Demo name="EmptyState" note="dashed hint; optional title and action; page size on organization pages" surface="deep">
	<div class="w-[238px]">
		<EmptyState>Select blocks on the canvas, then "Create spec" to start a project for a task.</EmptyState>
	</div>
	<div class="w-[300px]">
		<EmptyState title="No runners yet">
			Register a runner to host workspace files, containers and terminals.
			{#snippet action()}<Button variant="secondary" size="sm">+ Register runner</Button>{/snippet}
		</EmptyState>
	</div>
	<div class="w-[340px]">
		<EmptyState size="page" title="No workspaces yet">Create one for your first project; it needs a runner that is online.</EmptyState>
	</div>
</Demo>

<Demo name="Banner" note="info, amber and red; optional actions" column>
	<Banner>spec.md is locked while the agent is working. Stop the agent to edit it.</Banner>
	<Banner tone="amber">
		2 block(s) edited only in this project
		{#snippet action()}
			<Button variant="ghost" size="sm">Discard</Button>
			<Button variant="primary" size="sm">Sync to workspace</Button>
		{/snippet}
	</Banner>
	<Banner tone="amber">Runner yard-server-01 is offline. Marketing site is read-only from persistent storage until it reconnects.</Banner>
	<Banner tone="red">
		Could not push ctr/bulk-select-asset-grid to northport/atlas: the GitHub App lost write access.
		{#snippet action()}<Button variant="danger" size="sm">Retry</Button>{/snippet}
	</Banner>
</Demo>

<Demo name="OptionCard" note="storage provider cards; selected, idle, disabled" column>
	<div role="radiogroup" aria-label="Storage provider" class="grid max-w-[640px] grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-[10px]">
		{#each STORAGE as option (option.id)}
			<OptionCard title={option.title} description={option.description} selected={storage === option.id} onselect={() => (storage = option.id)} />
		{/each}
		<OptionCard title="Google Cloud Storage" description="Not available on this plan" selected={false} disabled onselect={() => {}} />
	</div>
</Demo>

<Demo name="OptionRow" note="radio rows (models) and runner rows with a status dot and badge" column>
	<div role="radiogroup" aria-label="Default model" class="flex max-w-[560px] flex-col gap-[6px]">
		{#each MODEL_ROWS as m (m.id)}
			<OptionRow title={m.title} selected={defaultModel === m.id} onselect={() => (defaultModel = m.id)}>
				{#snippet trailing()}<span class="text-small text-fg-muted">{m.note}</span>{/snippet}
			</OptionRow>
		{/each}
	</div>
	<div role="radiogroup" aria-label="Which runner?" class="flex max-w-[560px] flex-col gap-[6px]">
		{#each RUNNERS as r (r.name)}
			<OptionRow mono title={r.name} description={r.spec} selected={pickedRunner === r.name} disabled={!r.online} onselect={() => (pickedRunner = r.name)}>
				{#snippet lead()}<StatusDot tone={r.online ? "green" : "red"} />{/snippet}
				{#snippet trailing()}<Pill tone={r.kind.startsWith("OFFICIAL") ? "official" : "muted"}>{r.kind}</Pill>{/snippet}
			</OptionRow>
		{/each}
	</div>
	<div class="max-w-[560px]">
		<OptionRow leading="none" title="Create a new repository" description="northport/new-repo on GitHub" selected={false} onselect={() => {}} />
	</div>
</Demo>

<Demo name="StepList" note="done ✓, current, upcoming; only steps up to the current one are clickable" surface="deep">
	<div class="w-[240px]">
		<StepList heading="SET UP YOUR ORG" steps={STEPS} current={step} onselect={(i) => (step = i)} />
	</div>
	<div class="w-[240px]">
		<StepList steps={STEPS} current={0} />
	</div>
	<Button variant="secondary" size="sm" onclick={() => (step = Math.min(4, step + 1))}>Continue</Button>
</Demo>

<Demo name="SettingRow" note="value chip, trailing control, a picked value with Remove and the empty state that picks one (the workspace's history remote), danger" surface="deep" column>
	<SettingRow label="Organization name" description="Shown across workspaces" value="Northport" />
	<SettingRow label="History remote" description="Commits go to the branch yard/asset-library" value="northport/yard-history">
		<Button variant="secondary" size="sm">Remove</Button>
	</SettingRow>
	<SettingRow label="History remote" description="No repository chosen: history stays in Yard only">
		<Button variant="secondary" size="sm">Choose repository</Button>
	</SettingRow>
	<SettingRow label="Keep deleted projects and archived workspaces for" description="Runtime is removed right away; files stay in the bucket until this runs out.">
		<Select value={retention} options={RETENTION} onchange={(v) => (retention = v)} />
	</SettingRow>
	<SettingRow label="Delete project worktrees when done">
		<Toggle checked={autoDelete} label="Delete project worktrees when done" onchange={(v) => (autoDelete = v)} />
	</SettingRow>
	<SettingRow tone="danger" label="Archive workspace" description="Stops the runtime; files are kept for the retention period">
		<Button variant="danger" size="sm">Archive</Button>
	</SettingRow>
</Demo>

<Demo name="NavRow" note="org sidebar with counts; settings sub-nav; link variant" surface="deep">
	<div class="flex w-[220px] flex-col gap-[4px] self-start">
		<NavRow label="Workspaces" count={4} active={nav === "ws"} onselect={() => (nav = "ws")} />
		<NavRow label="Runners" count={4} active={nav === "runners"} onselect={() => (nav = "runners")} />
		<NavRow label="Settings" active={nav === "settings"} onselect={() => (nav = "settings")} />
	</div>
	<div class="flex w-[190px] flex-col gap-[2px] self-start">
		{#each SETTINGS_NAV as [id, label] (id)}
			<NavRow {label} active={subnav === id} onselect={() => (subnav = id)} />
		{/each}
	</div>
	<div class="w-[190px] self-start"><NavRow label="Link row" href="#NavRow" active={false} /></div>
</Demo>

<Demo name="ProgressBar" note="paper (spec criteria) and dark" column>
	<div class="flex max-w-[420px] flex-col gap-[12px] rounded-panel bg-surface p-[14px]">
		<ProgressBar value={0} label="0 / 5 criteria" />
		<ProgressBar value={0.6} label="3 / 5 criteria" />
		<ProgressBar value={1} label="5 / 5 criteria" />
	</div>
	<div class="flex max-w-[420px] flex-col gap-[12px] p-[14px]">
		<ProgressBar tone="dark" value={0.35} label="Copying files to yard-gpu" />
		<ProgressBar tone="dark" value={0.8} />
	</div>
</Demo>

<Demo name="SegmentBar" note="project progress in the sidebar: done violet, current white, pending grey" surface="deep" column>
	{#each [0, 1, 2, 3, 4] as current (current)}
		<div class="flex w-[226px] items-center gap-[10px]">
			<div class="flex-1"><SegmentBar total={3} {current} /></div>
			<span class="w-[70px] font-mono text-small text-fg-muted">{["creating", "draft", "working", "done", "all done"][current]}</span>
		</div>
	{/each}
</Demo>

<Demo name="Kbd" note="mono key hint">
	<span class="flex items-center gap-[7px] text-small text-fg-muted">Select <Kbd>V</Kbd></span>
	<span class="flex items-center gap-[7px] text-small text-fg-muted">Hand <Kbd>H</Kbd></span>
	<span class="flex items-center gap-[7px] text-small text-fg-muted">Select all <Kbd>⌘A</Kbd></span>
	<span class="flex items-center gap-[7px] text-small text-fg-muted">Clear <Kbd>Esc</Kbd></span>
</Demo>

<Demo name="Skeleton" note="paper while spec.md is being written; dark elsewhere">
	<div class="flex w-[320px] flex-col gap-[10px] rounded-panel bg-surface p-[16px] text-fg">
		<span class="text-h3 font-semibold">Writing spec.md…</span>
		<Skeleton tone="paper" width="90%" />
		<Skeleton tone="paper" width="70%" />
	</div>
	<div class="flex w-[280px] flex-col gap-[10px]">
		<Skeleton />
		<Skeleton width="60%" />
		<Skeleton width={120} />
	</div>
</Demo>

<Demo name="Divider" note="plain rule and the auth “or” divider" column>
	<div class="flex max-w-[380px] flex-col gap-[18px]">
		<Button variant="primary" full>Continue with GitHub</Button>
		<Divider label="or" />
		<Button variant="primary" full>Email me a sign-in link</Button>
		<Divider />
	</div>
</Demo>

<Demo name="CodeInput" note="type, paste a full code, Backspace moves back" column>
	<div class="flex flex-wrap items-start gap-[28px]">
		<div class="flex flex-col gap-[8px]">
			<CodeInput value={code} oninput={(v) => ((code = v), (verified = ""))} oncomplete={(v) => (verified = v)} />
			<span class="font-mono text-small text-fg-muted">{verified ? `oncomplete("${verified}")` : `value "${code}"`}</span>
		</div>
		<CodeInput value="" oninput={() => {}} />
		<CodeInput value="190442" error="That code has expired. Request a new one." oninput={() => {}} />
		<CodeInput value="7731" length={4} disabled oninput={() => {}} />
	</div>
</Demo>

<Demo name="Field" note="label, hint and error around any control" column>
	<div class="grid max-w-[720px] grid-cols-2 gap-[14px]">
		<Field label="Default model for agents" hint="People can switch per message in any workspace.">
			<Select full value={model || "opus"} options={MODELS} onchange={(v) => (model = v)} />
		</Field>
		<Field label="Storage provider" error="Pick where workspace files are backed up.">
			<div class="flex flex-wrap gap-[8px]">
				<Badge tone="muted">R2</Badge>
				<Badge tone="muted">S3</Badge>
				<Badge tone="muted">GCS</Badge>
			</div>
		</Field>
		<Field label="Verification code">
			<CodeInput value="48" oninput={() => {}} />
		</Field>
	</div>
</Demo>
