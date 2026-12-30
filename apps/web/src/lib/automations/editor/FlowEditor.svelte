<!--
	The flow editor (A58): an automation's `.flow` bundle. The Steps view is Pane's `.p-pipe`: the automation's own
	card, its triggers, inputs and button, then its steps in order (`StepCard`), with a + between steps and an
	"Add step" menu by type; the panel beside it edits what is selected (`StepPanel` for a step). The Files view
	lists the bundle's files once it is saved. Stateless: `FlowEditorState` holds the draft; every edit goes out as
	a callback.
-->
<script lang="ts">
	import type { Snippet } from "svelte";
	import type { ActionInput, AutomationKind, FlowBundle, FlowBundleStep, FlowTrigger } from "@yard/shared/contract";
	import { Alert, Button, Checkbox, EmptyState, Icon, Menu, MenuItem, Segmented, Select, Skeleton, TextArea, TextField } from "@yard/shared/ui";
	import { KIND_ICON, KIND_WORDS, triggerText } from "../automations.svelte.ts";
	import StepCard from "./StepCard.svelte";
	import StepPanel from "./StepPanel.svelte";
	import { STEP_TYPES, TRIGGER_TYPES, type EditorView, type FlowFile, type FlowProblem, type FlowSection, type StepType, type TriggerType } from "./flow-editor.svelte.ts";

	interface Props {
		flow: FlowBundle;
		/** The step open in the panel, or -1 when `section` is. */
		selected: number;
		section: FlowSection;
		view: EditorView;
		problems: readonly FlowProblem[];
		/** An automation not saved yet: "Create", and no Files view. */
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
		onset: (patch: Partial<Pick<FlowBundle, "title" | "description" | "kind">>) => void;
		onselect: (index: number) => void;
		onsection: (section: FlowSection) => void;
		onaddstep: (type: StepType, after: number) => void;
		onmovestep: (from: number, to: number) => void;
		onremovestep: (index: number) => void;
		onupdatestep: (index: number, patch: Partial<FlowBundleStep>) => void;
		onaddtrigger: (type: TriggerType) => void;
		onupdatetrigger: (index: number, trigger: FlowTrigger) => void;
		onremovetrigger: (index: number) => void;
		onaddinput: () => void;
		onupdateinput: (index: number, patch: Partial<ActionInput>) => void;
		onremoveinput: (index: number) => void;
		onbutton: (button: Partial<NonNullable<FlowBundle["button"]>> | null) => void;
		onview: (view: EditorView) => void;
		onsave: () => void;
		/** Test run (A59): runs the saved flow with Notify posting only to you. Off while not saved. */
		ontest?: (() => void) | null;
		testing?: boolean;
		/** Over the steps: the test run's banner. */
		banner?: Snippet;
	}

	let p: Props = $props();

	// ui-state: the open add menu, the button it hangs off and the step it adds after
	let adding = $state<{ anchor: HTMLElement; after: number } | null>(null);
	// ui-state: the open "Add trigger" menu's button
	let addingTrigger = $state<HTMLElement | null>(null);

	const f = $derived(p.flow);
	const stepProblems = (i: number) => p.problems.filter((x) => x.step === i);
	const flowProblems = $derived(p.problems.filter((x) => x.step === null));
	const VIEWS = $derived([
		{ value: "steps", label: "Steps", icon: "list-checks" as const },
		{ value: "files", label: "Files", icon: "folder-open" as const, disabled: p.fresh },
	]);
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
</script>

<div class="editor" data-flow-editor={f.name}>
	<header class="p-hstack gap-2 head">
		<span class="p-kind {f.kind === 'workflow' ? 'k-auto' : 'k-app'}"><Icon name={KIND_ICON[f.kind]} size="sm" /></span>
		<div class="title"><TextField value={f.title} ariaLabel="Title" size="sm" oninput={(v) => p.onset({ title: v })} /></div>
		<span class="p-mono p-c3">{f.name}.flow</span>
		{#if p.dirty}<span class="p-badge outline">Not saved</span>{/if}
		{#if p.problems.length}<span class="p-badge danger" data-flow-problems>{p.problems.length} {p.problems.length === 1 ? "problem" : "problems"}</span>{/if}
		<span class="grow"></span>
		<Segmented items={VIEWS} value={p.view} onchange={(v) => p.onview(v as EditorView)} size="sm" role="tabs" label="View" />
		{#if p.backHref}<Button variant="ghost" size="sm" href={p.backHref}>Cancel</Button>{/if}
		{#if p.ontest && !p.fresh}<Button variant="secondary" size="sm" icon="flask-conical" loading={p.testing} disabled={p.testing || p.dirty} title={p.dirty ? "Save first: a test run runs the saved flow" : "Notify steps post only to you"} onclick={p.ontest} data-flow-test>Test run</Button>{/if}
		<Button variant="primary" size="sm" icon="save" loading={p.saving} disabled={p.saving || (!p.dirty && !p.fresh)} onclick={p.onsave} data-flow-save>{p.fresh ? "Create" : "Save"}</Button>
	</header>

	{#if p.banner}{@render p.banner()}{/if}
	{#if p.saveError}<Alert tone="danger" title={p.saveError} />{/if}
	{#if p.bundleNote}<Alert tone="info" title={p.bundleNote} />{/if}

	{#if p.view === "files"}
		<section class="files" aria-label="Files" data-flow-files>
			{#if p.filesLoading}
				<Skeleton width="100%" height="120px" />
			{:else if p.filesError}
				<EmptyState title="The files could not be read" icon="triangle-alert">{p.filesError}</EmptyState>
			{:else if !p.files?.length}
				<EmptyState title="No files yet" icon="folder-open">The bundle's files are written on the project's computer; they show here once they are.</EmptyState>
			{:else}
				<ul class="p-vstack file-list">
					{#each p.files as file (file.path)}
						<li class="p-hstack gap-2 file" style:padding-left="{8 + 14 * (file.path.split('/').length - 1)}px">
							<Icon name={file.dir ? "folder" : file.path.endsWith(".yaml") ? "file-text" : "file-code"} size="sm" />
							<span class="p-mono">{file.path.split("/").pop()}</span>
							<span class="grow"></span>
							{#if !file.dir}<span class="p-c3">{size(file.size)}</span>{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	{:else}
		<div class="body">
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
					<div class="p-pconn"><button type="button" aria-label="Add a step before {step.name}" onclick={(e) => openAdd(e, i - 1)}><Icon name="plus" size="sm" /></button></div>
					<StepCard {step} index={i} count={f.steps.length} selected={p.selected === i} problems={stepProblems(i).length} onselect={() => p.onselect(i)} onmove={(to) => p.onmovestep(i, to)} onremove={() => p.onremovestep(i)} />
				{/each}
				<div class="p-pconn"></div>
				<div class="p-hstack gap-2 add">
					<Button variant="secondary" size="sm" icon="plus" haspopup="menu" expanded={adding !== null} onclick={(e) => openAdd(e, f.steps.length - 1)} data-flow-add-step>Add step</Button>
					<button type="button" class="p-pstep card button-card" class:is-selected={p.selected < 0 && p.section === "button"} onclick={() => p.onsection("button")}>
						<span class="p-kind k-people"><Icon name="mouse-pointer-click" size="sm" /></span>
						<span class="p-pstep-title">Button</span>
						<span class="p-pstep-sub">{f.button ? `${f.button.label}${f.button.palette ? " · in ⌘K" : ""}${f.button.agentTool ? " · agent tool" : ""}` : "None"}</span>
					</button>
				</div>
			</div>

			<aside class="side" aria-label="Selected">
				{#if p.selected >= 0 && f.steps[p.selected]}
					<StepPanel step={f.steps[p.selected]!} problems={stepProblems(p.selected)} onchange={(patch) => p.onupdatestep(p.selected, patch)} />
				{:else if p.section === "flow"}
					<section class="p-vstack gap-3" aria-label="Automation">
						<div class="p-thread-head"><Icon name={KIND_ICON[f.kind]} size="md" />Automation</div>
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
						<div class="p-thread-head"><Icon name="mouse-pointer-click" size="md" />Button</div>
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

<style>
	.editor {
		display: flex;
		flex-direction: column;
		gap: 12px;
		min-height: 0;
		height: 100%;
	}
	.head {
		flex-wrap: wrap;
	}
	.title {
		width: 280px;
	}
	.grow {
		flex: 1;
	}
	.body {
		display: grid;
		grid-template-columns: minmax(260px, 1fr) minmax(300px, 400px);
		gap: 16px;
		min-height: 0;
		flex: 1;
	}
	.pipe {
		overflow: auto;
		padding: 2px;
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
		overflow: auto;
		padding: 12px 14px;
		border-radius: var(--r-3);
		background: var(--panel);
		box-shadow: inset 0 0 0 1px var(--line);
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
	.files {
		max-width: 720px;
	}
	.file-list {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.file {
		height: var(--row);
		padding-right: 8px;
		border-radius: var(--r-2);
	}
	.file:hover {
		background: var(--hover);
	}
	@media (max-width: 900px) {
		.body {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
