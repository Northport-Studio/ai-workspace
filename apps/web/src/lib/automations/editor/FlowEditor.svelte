<!--
	The flow editor (A58): an automation's `.flow` bundle. Its head has the title, the On switch, Version history,
	Test run and Save (or Save and turn on, while it is off). Under it the bundle's tabs (`.p-doctabs`): Steps, then
	its files (a dot on those Claude changed), with the hidden-files toggle (⇧⌘.) and View / Raw (⌥R). The Steps view
	is Pane's `.p-pipe`: the automation's own card, its triggers and inputs, then its steps in order (`StepCard`, with
	how the last or test run went), what goes from one step to the next on the line between them, a + on each line
	and "Add step" by type. The panel beside it has two tabs: Ask Claude (the page's `ask`) and what is selected
	(`StepPanel` for a step), with the step's menu (Run from this step, Open script, Duplicate, Delete). Raw lists the
	bundle's files. Stateless: `FlowEditorState` holds the draft; every edit goes out as a callback.
-->
<script lang="ts">
	import type { Snippet } from "svelte";
	import type { ActionInput, AutomationKind, FlowBundle, FlowBundleStep, FlowTrigger } from "@yard/shared/contract";
	import { Alert, Button, Checkbox, EmptyState, Icon, IconButton, Menu, MenuItem, Select, Skeleton, Switch, Tabs, TextArea, TextField, ViewRawToggle } from "@yard/shared/ui";
	import { KIND_ICON, KIND_WORDS, triggerText } from "../automations.svelte.ts";
	import StepCard from "./StepCard.svelte";
	import StepPanel, { type StepPanelExtras } from "./StepPanel.svelte";
	import { handoffLabel, isHiddenPath, scriptFileOf, STEP_TYPES, stepTypeInfo, TRIGGER_TYPES, type EditorView, type FlowFile, type FlowFileText, type FlowProblem, type FlowSection, type PanelTab, type StepResult, type StepType, type TriggerType } from "./flow-editor.svelte.ts";

	interface Props extends StepPanelExtras {
		flow: FlowBundle;
		/** The step open in the panel, or -1 when `section` is. */
		selected: number;
		section: FlowSection;
		view: EditorView;
		problems: readonly FlowProblem[];
		/** An automation not saved yet: "Create", and no files, switch or history. */
		fresh?: boolean;
		dirty?: boolean;
		saving?: boolean;
		saveError?: string | null;
		/** What the last save said of the bundle's files, when they are not written yet. */
		bundleNote?: string | null;
		files?: readonly FlowFile[];
		filesLoading?: boolean;
		filesError?: string | null;
		/** Where Cancel goes. */
		backHref?: string | null;
		/** On: its triggers run it. */
		enabled?: boolean;
		toggling?: boolean;
		/** "steps", or the open file's path. */
		tab?: string;
		openFiles?: readonly string[];
		fileTexts?: Readonly<Record<string, FlowFileText>>;
		showHidden?: boolean;
		panel?: PanelTab;
		/** How each step went in the last or the test run, by step id. */
		results?: Readonly<Record<string, StepResult>>;
		/** The step a "Run from this step" is starting at. */
		runningFrom?: string | null;
		/** The bundle's files Claude changed and nobody kept yet (a dot on their tabs). */
		changed?: readonly string[];
		/** "N files changed" in the head. */
		changedBy?: string;
		/** The project's file history (Version history). */
		historyHref?: string | null;
		/** Where the bundle lives, beside the tabs: `.yard/automations/x.flow`. */
		path?: string | null;
		onset: (patch: Partial<Pick<FlowBundle, "title" | "description" | "kind">>) => void;
		onselect: (index: number) => void;
		onsection: (section: FlowSection) => void;
		onaddstep: (type: StepType, after: number) => void;
		onmovestep: (from: number, to: number) => void;
		onremovestep: (index: number) => void;
		onupdatestep: (index: number, patch: Partial<FlowBundleStep>) => void;
		onduplicatestep?: (index: number) => void;
		onrunfrom?: (index: number) => void;
		onaddtrigger: (type: TriggerType) => void;
		onupdatetrigger: (index: number, trigger: FlowTrigger) => void;
		onremovetrigger: (index: number) => void;
		onaddinput: () => void;
		onupdateinput: (index: number, patch: Partial<ActionInput>) => void;
		onremoveinput: (index: number) => void;
		onbutton: (button: Partial<NonNullable<FlowBundle["button"]>> | null) => void;
		onview: (view: EditorView) => void;
		onsave: () => void;
		onsaveon?: () => void;
		onenabled?: (on: boolean) => void;
		ontab?: (path: string) => void;
		onclosefile?: (path: string) => void;
		onhidden?: () => void;
		onpanel?: (tab: PanelTab) => void;
		/** Test run (A59): runs the saved flow with Notify posting only to you. Off while not saved. */
		ontest?: (() => void) | null;
		testing?: boolean;
		/** Over the steps: the test run's banner. */
		banner?: Snippet;
		/** The Ask Claude tab: the agent's changes and the composer. None hides the tab. */
		ask?: Snippet;
	}

	let p: Props = $props();

	// ui-state: the open add menu, the button it hangs off and the step it adds after
	let adding = $state<{ anchor: HTMLElement; after: number } | null>(null);
	// ui-state: the open "Add trigger" menu's button
	let addingTrigger = $state<HTMLElement | null>(null);
	// ui-state: the open step menu (⋯), the button it hangs off and its step
	let stepMenu = $state<{ anchor: HTMLElement; index: number } | null>(null);

	const f = $derived(p.flow);
	const tab = $derived(p.tab ?? "steps");
	const results = $derived(p.results ?? {});
	const changed = $derived(new Set(p.changed ?? []));
	const stepProblems = (i: number) => p.problems.filter((x) => x.step === i);
	const flowProblems = $derived(p.problems.filter((x) => x.step === null));
	const KINDS = (["workflow", "healthcheck", "heartbeat"] as const).map((k) => ({ value: k, label: KIND_WORDS[k] }));
	const INPUT_TYPES = ["text", "choice", "files", "bool", "number"].map((t) => ({ value: t, label: t === "bool" ? "Yes / no" : t[0]!.toUpperCase() + t.slice(1) }));
	const list = (text: string) =>
		text
			.split(",")
			.map((s) => s.trim())
			.filter(Boolean);
	const size = (n: number) => (n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`);
	const triggerIcon = (t: FlowTrigger) => TRIGGER_TYPES.find((x) => x.type === t.type)?.icon ?? "zap";
	const trig = (i: number, t: FlowTrigger, patch: Record<string, unknown>) => p.onupdatetrigger(i, { ...t, ...patch } as FlowTrigger);
	const openAdd = (e: MouseEvent, after: number) => (adding = { anchor: e.currentTarget as HTMLElement, after });
	const openStepMenu = (anchor: HTMLElement, index: number) => (stepMenu = { anchor, index });

	/** The file tabs: those open, Claude's changed files first in, dot files only with the toggle on. */
	const fileTabs = $derived([...new Set([...(p.openFiles ?? []), ...(p.changed ?? [])])].filter((path) => p.showHidden || !isHiddenPath(path)));
	const shownFiles = $derived((p.files ?? []).filter((file) => p.showHidden || !isHiddenPath(file.path)));
	const tabIds = $derived(["steps", ...fileTabs]);
	const text = $derived(tab === "steps" ? null : (p.fileTexts?.[tab] ?? null));

	const selectedStep = $derived(p.selected >= 0 ? (f.steps[p.selected] ?? null) : null);
	const SECTION_WORDS: Record<FlowSection, string> = { flow: "Automation", triggers: "Triggers", inputs: "Inputs", button: "Button" };
	const panelItems = $derived([
		...(p.ask ? [{ value: "ask", label: "Ask Claude", icon: "bot" as const }] : []),
		{ value: "step", label: selectedStep ? `Step ${p.selected + 1} · ${stepTypeInfo(selectedStep.type).label}` : SECTION_WORDS[p.section] },
	]);
	const panel = $derived(p.ask ? (p.panel ?? "step") : "step");
	const status = $derived(p.dirty ? (changed.size ? `${p.changedBy ?? "Claude"} edited ${changed.size === 1 ? "1 file" : `${changed.size} files`} · not saved` : "Not saved") : changed.size ? `${p.changedBy ?? "Claude"} edited ${changed.size === 1 ? "1 file" : `${changed.size} files`}` : "");

	function tabKey(e: KeyboardEvent, id: string) {
		const i = tabIds.indexOf(id);
		const go = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabIds.length - 1 : null;
		if (e.key === "Enter" || e.key === " ") {
			e.preventDefault();
			p.ontab?.(id);
		} else if ((e.key === "Delete" || e.key === "Backspace") && id !== "steps") {
			e.preventDefault();
			p.onclosefile?.(id);
		} else if (go !== null) {
			e.preventDefault();
			const to = tabIds[(go + tabIds.length) % tabIds.length]!;
			((e.currentTarget as HTMLElement).parentElement?.querySelector(`[data-flow-tab="${CSS.escape(to)}"]`) as HTMLElement | null)?.focus();
		}
	}

	/** ⇧⌘. shows the hidden files; ⌥R switches View / Raw. Chords, so they fire in a text field too. */
	function keys(e: KeyboardEvent) {
		if (p.fresh) return;
		const mod = e.metaKey || e.ctrlKey;
		if (mod && e.shiftKey && !e.altKey && e.code === "Period") {
			e.preventDefault();
			p.onhidden?.();
		} else if (e.altKey && !mod && !e.shiftKey && e.code === "KeyR") {
			e.preventDefault();
			p.onview(p.view === "files" ? "steps" : "files");
		}
	}
</script>

<svelte:window onkeydown={keys} />

<div class="editor" data-flow-editor={f.name}>
	<header class="p-hstack gap-2 head" data-no-clip>
		<span class="p-kind {f.kind === 'workflow' ? 'k-auto' : 'k-app'}"><Icon name={KIND_ICON[f.kind]} size="sm" /></span>
		<div class="title"><TextField value={f.title} ariaLabel="Title" size="sm" oninput={(v) => p.onset({ title: v })} /></div>
		<span class="p-mono p-c3 ext">{f.name}.flow</span>
		{#if !p.fresh && p.onenabled}
			<span class="p-hstack gap-1 onoff" data-flow-enabled={p.enabled ? "on" : "off"}>
				<Switch checked={!!p.enabled} label={p.enabled ? "On: its triggers run it" : "Off: it runs only by hand"} disabled={p.toggling} onchange={(on) => p.onenabled?.(on)} />
				<span class="p-c2">{p.enabled ? "On" : "Off"}</span>
			</span>
		{/if}
		{#if status}<span class="p-c3 p-sm" data-flow-state>{status}</span>{/if}
		{#if p.problems.length}<span class="p-badge danger" data-flow-problems>{p.problems.length} {p.problems.length === 1 ? "problem" : "problems"}</span>{/if}
		<span class="grow"></span>
		<div class="p-hstack gap-2 actions">
			{#if p.historyHref && !p.fresh}<a class="p-ib" href={p.historyHref} aria-label="Version history" title="Version history: the history of this project's files" data-flow-history><Icon name="history" size="sm" /></a>{/if}
			{#if p.backHref}<Button variant="ghost" size="sm" href={p.backHref}>Cancel</Button>{/if}
			{#if p.ontest && !p.fresh}<Button variant="secondary" size="sm" icon="flask-conical" loading={p.testing} disabled={p.testing || p.dirty} title={p.dirty ? "Save first: a test run runs the saved flow" : "Notify steps post only to you"} onclick={p.ontest} data-flow-test>Test run</Button>{/if}
			{#if !p.fresh && !p.enabled && p.onsaveon}
				<Button variant="secondary" size="sm" icon="save" loading={p.saving} disabled={p.saving || !p.dirty} onclick={p.onsave} data-flow-save>Save</Button>
				<Button variant="primary" size="sm" icon="zap" loading={p.saving || p.toggling} disabled={p.saving || p.toggling || p.problems.length > 0} onclick={p.onsaveon} data-flow-save-on>Save and turn on</Button>
			{:else}
				<Button variant="primary" size="sm" icon="save" loading={p.saving} disabled={p.saving || (!p.dirty && !p.fresh)} onclick={p.onsave} data-flow-save>{p.fresh ? "Create" : "Save"}</Button>
			{/if}
		</div>
	</header>

	{#if p.saveError}<Alert tone="danger" title={p.saveError} />{/if}
	{#if p.bundleNote}<Alert tone="info" title={p.bundleNote} />{/if}

	{#if !p.fresh}
		<div class="p-doctabs tabs" data-flow-tabs>
			<div class="p-doctabs-list" role="tablist" aria-label="The automation's files" tabindex="-1">
				{#each tabIds as id (id)}
					{@const isChanged = changed.has(id)}
					<div
						class="p-doctab"
						role="tab"
						tabindex={id === tab && p.view !== "files" ? 0 : -1}
						aria-selected={id === tab && p.view !== "files"}
						aria-label={id === "steps" ? "Steps" : `${id}${isChanged ? ", changed by Claude" : ""}`}
						aria-keyshortcuts={id === "steps" ? undefined : "Delete"}
						title={id === "steps" ? "Steps" : isChanged ? `${id} · changed by Claude` : id}
						data-flow-tab={id}
						onclick={() => p.ontab?.(id)}
						onkeydown={(e) => tabKey(e, id)}
					>
						<Icon name={id === "steps" ? "workflow" : "file-code"} class="p-i sm" />
						<span>{id === "steps" ? "Steps" : id}</span>
						{#if isChanged}<span class="p-moddot" aria-hidden="true"></span>{/if}
						{#if id !== "steps"}
							<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
							<span class="p-ib xs" aria-hidden="true" title="Close {id}" onclick={(e) => (e.stopPropagation(), p.onclosefile?.(id))}><Icon name="x" class="p-i xs" /></span>
						{/if}
					</div>
				{/each}
			</div>
			<span class="p-right p-hstack gap-2 tabs-right">
				{#if p.path}<span class="p-c3 p-sm p-mono where">{p.path}</span>{/if}
				<IconButton label={p.showHidden ? "Hide dot files" : "Show dot files (.meta, run state)"} shortcut="⇧⌘." toggle active={!!p.showHidden} size={24} onclick={() => p.onhidden?.()} data-flow-hidden><Icon name={p.showHidden ? "eye" : "eye-off"} size="sm" /></IconButton>
				<ViewRawToggle class="sm" raw={p.view === "files"} keys="⌥R" onchange={(raw) => p.onview(raw ? "files" : "steps")} data-flow-raw />
			</span>
		</div>
	{/if}

	{#if p.view === "files"}
		<section class="files" aria-label="Files" data-flow-files>
			{#if p.filesLoading && !p.files?.length}
				<Skeleton width="100%" height="120px" />
			{:else if p.filesError}
				<EmptyState title="The files could not be read" icon="triangle-alert">{p.filesError}</EmptyState>
			{:else if !shownFiles.length}
				<EmptyState title="No files yet" icon="folder-open">The bundle's files are written on the project's computer; they show here once they are.</EmptyState>
			{:else}
				<ul class="p-vstack file-list">
					{#each shownFiles as file (file.path)}
						<li style:padding-left="{8 + 14 * (file.path.split('/').length - 1)}px">
							{#if file.dir}
								<span class="p-hstack gap-2 file"><Icon name="folder" size="sm" /><span class="p-mono">{file.path.split("/").pop()}</span></span>
							{:else}
								<button type="button" class="p-hstack gap-2 file" onclick={() => p.ontab?.(file.path)} data-flow-file={file.path}>
									<Icon name={file.path.endsWith(".yaml") ? "file-text" : "file-code"} size="sm" />
									<span class="p-mono">{file.path.split("/").pop()}</span>
									{#if changed.has(file.path)}<span class="p-badge outline">Changed by Claude</span>{/if}
									<span class="grow"></span>
									<span class="p-c3">{size(file.size)}</span>
								</button>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	{:else if tab !== "steps"}
		<section class="source" aria-label={tab} data-flow-source={tab}>
			{#if !text || text.loading}
				<Skeleton width="100%" height="200px" />
			{:else if text.error}
				<EmptyState title="The file could not be read" icon="triangle-alert">{text.error}</EmptyState>
			{:else}
				{#if changed.has(tab)}<p class="p-c3 p-sm">Changed by Claude: Keep changes in Ask Claude saves it as the next version.</p>{/if}
				<pre class="p-mono code">{text.content}</pre>
				{#if text.truncated}<p class="p-c3 p-sm">Only the start of the file is shown.</p>{/if}
			{/if}
		</section>
	{:else}
		<div class="body">
			<div class="steps-col">
				{#if p.banner}{@render p.banner()}{/if}
				<div class="p-pipe pipe" data-flow-steps>
					<div class="p-pstep card" class:is-selected={p.selected < 0 && p.section === "flow"} class:is-failed={flowProblems.length > 0} role="button" tabindex="0" onclick={() => p.onsection("flow")} onkeydown={(e) => e.key === "Enter" && p.onsection("flow")}>
						<span class="p-kind k-auto"><Icon name={KIND_ICON[f.kind]} size="sm" /></span>
						<span class="p-pstep-title">{f.title}<span class="p-c3">{KIND_WORDS[f.kind]}</span></span>
						<span class="p-pstep-sub">{f.description || "No description"}</span>
					</div>
					<div class="p-pconn"></div>
					<div class="p-pstep card" class:is-selected={p.selected < 0 && p.section === "triggers"} role="button" tabindex="0" onclick={() => p.onsection("triggers")} onkeydown={(e) => e.key === "Enter" && p.onsection("triggers")} data-flow-triggers>
						<span class="p-kind k-trigger"><Icon name={f.triggers[0] ? triggerIcon(f.triggers[0]) : "hand"} size="sm" /></span>
						<span class="p-pstep-title">Triggers<span class="p-c3">{f.triggers.length}</span></span>
						<span class="p-pstep-sub">{triggerText(f)}</span>
					</div>
					<div class="p-pconn"></div>
					<div class="p-pstep card" class:is-selected={p.selected < 0 && p.section === "inputs"} role="button" tabindex="0" onclick={() => p.onsection("inputs")} onkeydown={(e) => e.key === "Enter" && p.onsection("inputs")}>
						<span class="p-kind k-format"><Icon name="text-cursor-input" size="sm" /></span>
						<span class="p-pstep-title">Inputs<span class="p-c3">{f.inputs.length}</span></span>
						<span class="p-pstep-sub">{f.inputs.length ? f.inputs.map((i) => i.label ?? i.name).join(", ") : "Run now asks for nothing"}</span>
					</div>
					{#each f.steps as step, i (i)}
						{@const label = handoffLabel(f, i)}
						<div class="p-pconn">
							{#if label}<span class="p-pconn-label" data-flow-handoff={step.id}>{label}</span>{/if}
							<button type="button" aria-label="Add a step before {step.name}" onclick={(e) => openAdd(e, i - 1)}><Icon name="plus" size="sm" /></button>
						</div>
						<StepCard {step} index={i} count={f.steps.length} selected={p.selected === i} problems={stepProblems(i).length} result={results[step.id] ?? null} onselect={() => p.onselect(i)} onmenu={(anchor) => openStepMenu(anchor, i)} />
					{/each}
					<div class="p-pconn end"></div>
					<div class="p-hstack gap-2 add">
						<Button variant="ghost" size="sm" icon="plus" haspopup="menu" expanded={adding !== null} onclick={(e) => openAdd(e, f.steps.length - 1)} data-flow-add-step>Add step</Button>
						<button type="button" class="p-pstep card button-card" class:is-selected={p.selected < 0 && p.section === "button"} onclick={() => p.onsection("button")}>
							<span class="p-kind k-people"><Icon name="mouse-pointer-click" size="sm" /></span>
							<span class="p-pstep-title">Button</span>
							<span class="p-pstep-sub">{f.button ? `${f.button.label}${f.button.palette ? " · in ⌘K" : ""}${f.button.agentTool ? " · agent tool" : ""}` : "None"}</span>
						</button>
					</div>
				</div>
			</div>

			<aside class="p-panel side" aria-label="Ask Claude and the selected part">
				<Tabs items={panelItems} value={panel} variant="underline" label="Panel" idPrefix="flow-panel" onchange={(v) => p.onpanel?.(v as PanelTab)} class="panel-tabs">
					{#snippet after()}
						{#if selectedStep && panel === "step"}
							<IconButton label="Step actions" haspopup="menu" expanded={stepMenu !== null} size={24} onclick={(e) => openStepMenu(e.currentTarget as HTMLElement, p.selected)} data-flow-step-menu><Icon name="ellipsis" size="sm" /></IconButton>
						{/if}
					{/snippet}
				</Tabs>
				<div class="panel-body" id="flow-panel-panel" role="tabpanel" aria-labelledby="flow-panel-tab-{panel}">
					{#if panel === "ask" && p.ask}
						{@render p.ask()}
					{:else if selectedStep}
						<StepPanel step={selectedStep} problems={stepProblems(p.selected)} agents={p.agents} logins={p.logins} runsOn={p.runsOn} onchange={(patch) => p.onupdatestep(p.selected, patch)} />
					{:else if p.section === "flow"}
						<section class="p-vstack gap-3" aria-label="Automation">
							{#if flowProblems.length}
								<div class="p-alert danger" role="alert"><div class="p-alert-title">{flowProblems.map((x) => `${x.path ? `${x.path}: ` : ""}${x.message}`).join(" · ")}</div></div>
							{/if}
							<TextField label="Title" value={f.title} oninput={(v) => p.onset({ title: v })} />
							<TextArea label="Description" rows={3} value={f.description} placeholder="What it does, for the list and the inspector" oninput={(v) => p.onset({ description: v })} />
							<Select label="Kind" value={f.kind} options={KINDS} onchange={(v) => p.onset({ kind: v as AutomationKind })} />
							<p class="p-c3">Saved as <span class="p-mono">.yard/automations/{f.name}.flow</span></p>
						</section>
					{:else if p.section === "triggers"}
						<section class="p-vstack gap-3" aria-label="Triggers">
							<div class="p-thread-head"><Icon name="zap" size="md" />Triggers<span class="grow"></span><Button variant="secondary" size="sm" icon="plus" haspopup="menu" onclick={(e) => (addingTrigger = e.currentTarget as HTMLElement)}>Add trigger</Button></div>
							{#if !f.triggers.length}<p class="p-c3">No triggers: it runs only when someone presses Run now.</p>{/if}
							{#each f.triggers as t, i (i)}
								<div class="p-vstack gap-2 item">
									<div class="p-hstack gap-2">
										<span class="p-kind sm k-trigger"><Icon name={triggerIcon(t)} size="sm" /></span>
										<span class="p-c1 grow">{TRIGGER_TYPES.find((x) => x.type === t.type)?.label}</span>
										<button type="button" class="p-ib sm" aria-label="Remove trigger" onclick={() => p.onremovetrigger(i)}><Icon name="trash-2" size="sm" /></button>
									</div>
									{#if t.type === "schedule"}
										<div class="grid"><TextField label="Every" mono value={t.every ?? ""} placeholder="1h" oninput={(v) => trig(i, t, { every: v || undefined })} /><TextField label="Or cron" mono value={t.cron ?? ""} placeholder="0 3 * * *" oninput={(v) => trig(i, t, { cron: v || undefined })} /></div>
										<TextField label="Time zone" value={t.timezone} oninput={(v) => trig(i, t, { timezone: v })} />
									{:else if t.type === "ping"}
										<div class="grid"><TextField label="Expected (cron)" mono value={t.schedule} oninput={(v) => trig(i, t, { schedule: v })} /><TextField label="Grace (seconds)" value={String(t.graceSeconds)} oninput={(v) => trig(i, t, { graceSeconds: Number(v) || 0 })} /></div>
									{:else if t.type === "event"}
										<TextField label="On" mono value={t.on.join(", ")} hint="Events, separated by commas: item.moved, run.finished" oninput={(v) => trig(i, t, { on: list(v) })} />
									{:else if t.type === "tag"}
										<div class="grid"><TextField label="Repository" value={t.repo} oninput={(v) => trig(i, t, { repo: v })} /><TextField label="Tag" mono value={t.pattern} oninput={(v) => trig(i, t, { pattern: v })} /></div>
									{:else if t.type === "files"}
										<div class="grid"><TextField label="Folder" mono value={t.folder} oninput={(v) => trig(i, t, { folder: v })} /><TextField label="Matching" mono value={t.glob} oninput={(v) => trig(i, t, { glob: v })} /></div>
									{:else if t.type === "webhook"}
										<p class="p-c3">Its URL is shown on the automation once it is saved.</p>
									{/if}
								</div>
							{/each}
						</section>
					{:else if p.section === "inputs"}
						<section class="p-vstack gap-3" aria-label="Inputs">
							<div class="p-thread-head"><Icon name="text-cursor-input" size="md" />Inputs<span class="grow"></span><Button variant="secondary" size="sm" icon="plus" onclick={p.onaddinput}>Add input</Button></div>
							{#if !f.inputs.length}<p class="p-c3">Run now asks for these; steps read them as <span class="p-mono">{"{{inputs.name}}"}</span>.</p>{/if}
							{#each f.inputs as input, i (i)}
								<div class="p-vstack gap-2 item">
									<div class="grid">
										<TextField label="Name" mono value={input.name} oninput={(v) => p.onupdateinput(i, { name: v })} error={p.problems.find((x) => x.path === `inputs.${i}.name`)?.message ?? null} />
										<TextField label="Label" value={input.label ?? ""} oninput={(v) => p.onupdateinput(i, { label: v || undefined })} />
									</div>
									<div class="p-hstack gap-2">
										<Select label="Type" value={input.type} options={INPUT_TYPES} onchange={(v) => p.onupdateinput(i, { type: v as ActionInput["type"] })} />
										<div class="p-hstack gap-2 req"><Checkbox label="Required" checked={input.required} onchange={(on) => p.onupdateinput(i, { required: on })} /><span class="p-c2">Required</span></div>
										<span class="grow"></span>
										<button type="button" class="p-ib sm" aria-label="Remove input {input.name}" onclick={() => p.onremoveinput(i)}><Icon name="trash-2" size="sm" /></button>
									</div>
									{#if input.type === "choice"}
										<TextField label="Choices" value={(input.options ?? []).join(", ")} hint="Separated by commas" oninput={(v) => p.onupdateinput(i, { options: list(v) })} />
									{/if}
								</div>
							{/each}
						</section>
					{:else}
						<section class="p-vstack gap-3" aria-label="Button">
							<div class="p-hstack gap-2"><Checkbox label="Has a button" checked={!!f.button} onchange={(on) => p.onbutton(on ? {} : null)} /><span class="p-c2">Give it a button: in ⌘K, on objects, or as an agent tool</span></div>
							{#if f.button}
								<TextField label="Label" value={f.button.label} oninput={(v) => p.onbutton({ label: v })} />
								<div class="p-hstack gap-2"><Checkbox label="In ⌘K" checked={f.button.palette} onchange={(on) => p.onbutton({ palette: on })} /><span class="p-c2">In ⌘K as “Run {f.button.label}”</span></div>
								<div class="p-hstack gap-2"><Checkbox label="Agent tool" checked={f.button.agentTool} onchange={(on) => p.onbutton({ agentTool: on })} /><span class="p-c2">Agents may run it as a tool</span></div>
								{#if f.button.agentTool}
									<TextArea label="What the tool does, for the agent" rows={3} value={f.button.toolDescription ?? ""} oninput={(v) => p.onbutton({ toolDescription: v || undefined })} />
								{/if}
							{/if}
						</section>
					{/if}
				</div>
			</aside>
		</div>
	{/if}
</div>

{#if adding}
	{@const after = adding.after}
	<Menu anchor={adding.anchor} label="Add a step" wide onclose={() => (adding = null)}>
		{#each STEP_TYPES as t (t.type)}
			<MenuItem icon={t.icon} hint={t.hint} onselect={() => p.onaddstep(t.type, after)}>{t.label}</MenuItem>
		{/each}
	</Menu>
{/if}
{#if addingTrigger}
	<Menu anchor={addingTrigger} label="Add a trigger" onclose={() => (addingTrigger = null)}>
		{#each TRIGGER_TYPES as t (t.type)}
			<MenuItem icon={t.icon} onselect={() => p.onaddtrigger(t.type)}>{t.label}</MenuItem>
		{/each}
	</Menu>
{/if}
{#if stepMenu && f.steps[stepMenu.index]}
	{@const i = stepMenu.index}
	{@const step = f.steps[i]!}
	{@const script = scriptFileOf(step)}
	<Menu anchor={stepMenu.anchor} label="{step.name}: actions" placement="bottom-end" onclose={() => (stepMenu = null)} data={{ "data-flow-step-actions": step.id }}>
		{#if p.onrunfrom && !p.fresh}<MenuItem icon="play" disabled={p.dirty || !!p.runningFrom} hint={p.dirty ? "Save first" : "A test run"} onselect={() => p.onrunfrom?.(i)}>Run from this step</MenuItem>{/if}
		{#if script && !p.fresh}<MenuItem icon="file-code" onselect={() => p.ontab?.(script)}>Open {script}</MenuItem>{/if}
		<MenuItem icon="copy" onselect={() => p.onduplicatestep?.(i)}>Duplicate</MenuItem>
		<MenuItem icon="arrow-up" disabled={i === 0} onselect={() => p.onmovestep(i, i - 1)}>Move up</MenuItem>
		<MenuItem icon="arrow-down" disabled={i === f.steps.length - 1} onselect={() => p.onmovestep(i, i + 1)}>Move down</MenuItem>
		<MenuItem icon="trash-2" tone="danger" disabled={f.steps.length <= 1} onselect={() => p.onremovestep(i)}>Delete step</MenuItem>
	</Menu>
{/if}

<style>
	.editor {
		display: flex;
		flex-direction: column;
		gap: 12px;
		min-height: 0;
		height: 100%;
		padding: 16px 24px;
	}
	.head {
		flex-wrap: wrap;
		row-gap: 8px;
	}
	.title {
		width: 280px;
		max-width: 100%;
	}
	.onoff {
		margin-left: 6px;
	}
	.actions {
		flex-wrap: wrap;
	}
	.grow {
		flex: 1;
	}
	.tabs {
		margin: 0 -24px;
		padding: 0 24px;
	}
	.tabs-right {
		padding-left: 8px;
	}
	.where {
		max-width: 320px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.body {
		display: grid;
		grid-template-columns: minmax(260px, 1fr) minmax(300px, 380px);
		gap: 16px;
		min-height: 0;
		flex: 1;
	}
	.steps-col {
		display: flex;
		flex-direction: column;
		gap: 12px;
		min-width: 0;
		min-height: 0;
		overflow: auto;
	}
	.pipe {
		padding: 2px;
		width: 100%;
		max-width: 780px;
	}
	.p-pconn.end {
		height: 14px;
	}
	.card {
		cursor: pointer;
	}
	/* These cards have no result column: their line of detail goes under the title, as a step's does. */
	.card .p-pstep-sub {
		grid-column: 2 / -1;
	}
	.button-card {
		flex: 1;
		text-align: left;
		border: 0;
		font: inherit;
		color: inherit;
	}
	.add {
		align-items: center;
	}
	.side {
		display: flex;
		flex-direction: column;
		min-height: 0;
		border-radius: var(--r-3);
		box-shadow: inset 0 0 0 1px var(--line);
		overflow: hidden;
	}
	.side :global(.panel-tabs) {
		padding-left: 6px;
		flex: none;
	}
	.panel-body {
		flex: 1;
		min-height: 0;
		overflow: auto;
		padding: 12px 14px;
	}
	.item {
		padding: 10px;
		border-radius: var(--r-2);
		box-shadow: inset 0 0 0 1px var(--line);
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 12px;
	}
	.req {
		align-self: flex-end;
		height: var(--row);
	}
	.files,
	.source {
		max-width: 860px;
		min-height: 0;
		overflow: auto;
	}
	.code {
		margin: 0;
		padding: 10px 12px;
		border-radius: var(--r-2);
		background: var(--panel);
		box-shadow: inset 0 0 0 1px var(--line);
		font-size: var(--text-sm);
		white-space: pre;
		overflow: auto;
	}
	.file-list {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.file {
		width: 100%;
		height: var(--row);
		padding: 0 8px 0 0;
		border: 0;
		border-radius: var(--r-2);
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
	}
	button.file {
		cursor: pointer;
	}
	button.file:hover {
		background: var(--hover);
	}
	@media (max-width: 900px) {
		.body {
			grid-template-columns: minmax(0, 1fr);
		}
		.where {
			display: none;
		}
	}
	@media (max-width: 640px) {
		.editor {
			padding: 12px 16px;
		}
		.tabs {
			margin: 0 -16px;
			padding: 0 16px;
		}
		.title {
			width: 100%;
		}
		.ext {
			display: none;
		}
	}
</style>
