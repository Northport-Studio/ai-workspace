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
		NavRow,
		OptionCard,
		OptionRow,
		RadioCard,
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
		Status,
		StepList,
		TabBar,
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
	let defaultContext = $state("pinned");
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
	<!-- The anchor comes from the click: the dark copy is inert, so only the light trigger opens the menu. -->
	<button
		type="button"
		aria-haspopup="menu"
		aria-expanded={orgMenu}
		onclick={(event) => ((orgButton = event.currentTarget), (orgMenu = !orgMenu))}
		class="flex h-10 w-[220px] items-center gap-2.5 rounded-control px-2 text-left text-fg hover:bg-surface-hover {orgMenu ? 'bg-surface-active' : ''}"
	>
		<Avatar name={ORGS.find((o) => o.id === org)!.name} square accent={org === "northport"} letters={1} />
		<span class="flex-1 text-body font-medium">{ORGS.find((o) => o.id === org)!.name}</span>
		<Icon name="chevron-down" size={16} class="text-fg-muted" />
	</button>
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

<Demo name="MenuItem" note="default, checked, danger, disabled, leading snippet">
	<div role="menu" aria-label="Block actions" class="flex w-[220px] flex-col rounded-panel border border-line-strong bg-surface p-[5px] shadow-overlay">
		<MenuItem onselect={() => toast({ text: "Opened project" })}>Open project</MenuItem>
		<MenuItem onselect={() => toast({ text: "Terminal opened" })}>Terminal</MenuItem>
		<MenuItem disabled onselect={() => {}}>Open pull requests (nothing pushed)</MenuItem>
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
		type="button"
		aria-expanded={popover === "history"}
		onclick={(event) => ((historyButton = event.currentTarget), (popover = popover === "history" ? null : "history"))}
		class="flex h-8 items-center gap-2 rounded-control px-2 text-small text-fg hover:bg-surface-hover"
	>
		<span class="font-mono">a91f2c</span> on <span class="font-mono">main</span><Icon name="chevron-down" size={16} class="text-fg-muted" />
	</button>
	<button
		type="button"
		aria-expanded={popover === "save"}
		onclick={(event) => ((saveButton = event.currentTarget), (popover = popover === "save" ? null : "save"))}
		class="h-8 rounded-control bg-warn-bg px-2.5 text-small font-medium text-warn-text"
	>
		3 unsaved changes
	</button>
</Demo>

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

<Demo name="Tooltip" note="400 ms hover, immediately on keyboard focus">
	<Tooltip text="Toggle sidebar"><IconButton label="Toggle sidebar" variant="outline"><Icon name="panel-left" size={16} /></IconButton></Tooltip>
	<Tooltip text="Workspace settings" placement="bottom"><IconButton label="Workspace settings" variant="outline"><Icon name="gear" size={16} /></IconButton></Tooltip>
	<Tooltip text="Locks spec.md and creates the worktrees"><Button variant="primary" size="sm">Start work</Button></Tooltip>
	<Tooltip text="Runner northport-gpu-01" placement="bottom-start"><Status label="Online" tone="ok" /></Tooltip>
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
			<IconButton label="Close panel" size={24}><Icon name="close" size={16} /></IconButton>
		{/snippet}
	</TabBar>
	<TabBar items={[{ value: "worktrees", label: "Worktrees" }]} value="worktrees" onchange={() => {}} />
</Demo>

<Demo name="Toaster" note="bottom center; the page removes a toast after 2.6 s">
	<Button variant="secondary" size="sm" onclick={() => toast({ text: "Saved to history" })}>Show toast</Button>
	<Button variant="secondary" size="sm" onclick={() => toast({ text: "Deleted Support thread", action: { label: "Undo" } })}>With action</Button>
	<Button variant="secondary" size="sm" onclick={() => toast({ text: "Runner northport-gpu-01 is offline. Changes were not saved.", tone: "error" })}>Error</Button>
</Demo>

<Toaster {toasts} ondismiss={dismiss} onaction={(id) => dismiss(id)} />

<Demo name="ConfirmDialog" note="accent, danger and busy; with choices under the body (the merge queue's confirm)">
	<Button variant="secondary" size="sm" onclick={() => (confirm = "move")}>Move into group</Button>
	<Button variant="danger" size="sm" onclick={() => (confirm = "delete")}>Delete project…</Button>
	<Button variant="secondary" size="sm" onclick={() => (confirm = "busy")}>Busy</Button>
	<Button variant="secondary" size="sm" onclick={() => (confirm = "choices")}>With choices</Button>
</Demo>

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


<Demo name="DialogHeader" note="title with and without a description" column>
	<div class="flex max-w-[520px] flex-col overflow-hidden rounded-panel border border-line-strong bg-surface">
		<DialogHeader title="Write spec" description="Starts a new project with its own worktrees and spec.md. Linked blocks stay on the workspace canvas." />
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
		<div class="flex-none bg-bg p-2.5 text-small text-fg-muted" style="width:{sidebar}px">Sidebar, {sidebar}px</div>
		<ResizeHandle
			direction="horizontal"
			side="right"
			label="Resize sidebar"
			value={sidebar}
			min={180}
			max={520}
			ondragstart={() => (sidebarStart = sidebar)}
			ondrag={(d) => (sidebar = Math.min(520, Math.max(180, sidebarStart + d)))}
		/>
		<div class="min-w-0 flex-1 p-2.5 text-small text-fg-muted">Canvas</div>
	</div>
	<div class="flex h-[90px] flex-col overflow-hidden rounded-panel border border-line bg-bg">
		<div class="flex-1 p-2.5 text-small text-fg-muted">Canvas</div>
		<ResizeHandle direction="vertical" side="left" size={6} label="Resize bottom panel" ondrag={() => {}} />
		<div class="h-[34px] flex-none bg-bg px-2.5 py-1.5 text-small text-fg-muted">Vertical handle, border on top</div>
	</div>
</Demo>

<Demo name="SplitPane" note="the parent owns the size; min / max clamp it" column>
	<div class="h-[150px] overflow-hidden rounded-panel border border-line bg-bg">
		<SplitPane direction="horizontal" fixed="second" size={spec} min={180} max={420} label="Resize spec pane" onresize={(v) => (spec = v)}>
			{#snippet first()}<div class="canvas-dots h-full p-[10px] text-small text-fg-muted">Project canvas</div>{/snippet}
			{#snippet second()}<div class="h-full bg-surface p-[12px] text-small text-fg-muted">spec.md, {spec}px (180 to 420)</div>{/snippet}
		</SplitPane>
	</div>
	<div class="h-[170px] overflow-hidden rounded-panel border border-line bg-bg">
		<SplitPane direction="vertical" fixed="second" size={panel} min={50} max={130} label="Resize terminal" onresize={(v) => (panel = v)}>
			{#snippet first()}<div class="canvas-dots h-full p-2.5 text-small text-fg-muted">Canvas</div>{/snippet}
			{#snippet second()}<div class="h-full bg-bg p-2.5 text-small text-fg-muted">Terminal, {panel}px (50 to 130)</div>{/snippet}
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
	<!-- As bars across a page: where a project is, under its name. -->
	<div class="w-full max-w-[640px]"><StageTracker variant="bars" stages={["Spec", "Work", "Review", "Merged"]} current={stage} /></div>
</Demo>

<Demo name="EmptyState" note="dashed hint; optional title and action; page size on organization pages" surface="deep">
	<div class="w-[238px]">
		<EmptyState>Select blocks on the board, then "Write spec" to start a project for a task.</EmptyState>
	</div>
	<div class="w-[300px]">
		<EmptyState title="No runners yet">
			Register a runner to host workspace files, containers and terminals.
			{#snippet action()}<Button variant="secondary" size="sm">Register runner</Button>{/snippet}
		</EmptyState>
	</div>
	<div class="w-[340px]">
		<EmptyState size="page" title="No workspaces yet">Create one for your first project; it needs a runner that is online.</EmptyState>
	</div>
</Demo>

<Demo name="Banner" note="info, warning and danger; optional actions" column>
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

<Demo name="RadioCard" note="one choice of a few, each explained (theme, what the agent reads when nothing is selected, the font with a sample line in each): native radios in a fieldset" column>
	<fieldset class="m-0 flex max-w-[560px] flex-col gap-2 border-none p-0">
		<legend class="p-0 pb-2"><span class="block text-body font-semibold text-fg">On a workspace board</span><span class="block text-small text-fg-muted">Kept on your account, for every workspace you are in.</span></legend>
		<RadioCard name="catalog-default-context" value="workspace" icon="board" label="The whole workspace" description="Every block on its boards and every repository connected to it." checked={defaultContext === "workspace"} onselect={() => (defaultContext = "workspace")} />
		<RadioCard name="catalog-default-context" value="pinned" icon="pin" label="Only pinned blocks" description="The blocks marked Pinned, and nothing else until you select more." checked={defaultContext === "pinned"} onselect={() => (defaultContext = "pinned")} />
		<RadioCard name="catalog-default-context" value="none" label="Without an icon, and not available" checked={false} disabled onselect={() => {}} />
	</fieldset>
	<fieldset class="m-0 flex max-w-[560px] flex-col gap-2 border-none p-0" data-catalog-font>
		<legend class="p-0 pb-2"><span class="block text-body font-semibold text-fg">Font</span><span class="block text-small text-fg-muted">Appearance: each choice shows a line in itself. Code stays in the mono font.</span></legend>
		<RadioCard name="catalog-font" value="default" label="Default" description="Atkinson Hyperlegible, made for legibility." sample="Bulk select in the asset library" sampleClass="font-default" checked={catalogFont === "default"} onselect={() => (catalogFont = "default")} />
		<RadioCard name="catalog-font" value="dyslexic" label="Dyslexia-friendly" description="OpenDyslexic: heavier letter bottoms keep letters from turning." sample="Bulk select in the asset library" sampleClass="font-dyslexic" checked={catalogFont === "dyslexic"} onselect={() => (catalogFont = "dyslexic")} />
	</fieldset>
</Demo>

<Demo name="OptionRow" note="radio rows (models) and runner rows with a status icon and tags" column>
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
				{#snippet lead()}<Status variant="icon" label={r.online ? "Online" : "Offline"} tone={r.online ? "ok" : "danger"} />{/snippet}
				{#snippet trailing()}<span class="flex gap-1">{#each r.kinds as kind (kind)}<Tag>{kind}</Tag>{/each}</span>{/snippet}
			</OptionRow>
		{/each}
	</div>
	<div class="max-w-[560px]">
		<OptionRow leading="none" title="Create a new repository" description="northport/new-repo on GitHub" selected={false} onselect={() => {}} />
	</div>
</Demo>

<Demo name="StepList" note="done, current, upcoming; only steps up to the current one are clickable" surface="deep">
	<div class="w-[240px]">
		<StepList heading="Set up your organization" steps={STEPS} current={step} onselect={(i) => (step = i)} />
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

<Demo name="SegmentBar" note="project progress: done, current and pending segments" surface="deep" column>
	{#each [0, 1, 2, 3, 4] as current (current)}
		<div class="flex w-[226px] items-center gap-[10px]">
			<div class="flex-1"><SegmentBar total={3} {current} /></div>
			<span class="w-20 text-small text-fg-muted">{["Creating", "Draft", "Working", "Done", "All done"][current]}</span>
		</div>
	{/each}
</Demo>

<Demo name="Kbd" note="a key in a hint or legend">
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

<Demo name="Divider" note="plain rule and the sign-in 'or' divider" column>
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
	<div class="grid max-w-[720px] grid-cols-1 gap-3.5 sm:grid-cols-2">
		<Field label="Default model for agents" hint="People can switch per message in any workspace.">
			<Select full value={model || "opus"} options={MODELS} onchange={(v) => (model = v)} />
		</Field>
		<Field label="Storage provider" error="Pick where workspace files are backed up.">
			<div class="flex flex-wrap gap-[8px]">
				<Tag>R2</Tag>
				<Tag>S3</Tag>
				<Tag>GCS</Tag>
			</div>
		</Field>
		<Field label="Verification code">
			<CodeInput value="48" oninput={() => {}} />
		</Field>
	</div>
</Demo>
