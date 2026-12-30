<script lang="ts">
	/*
	 * An action's page, left of its chat: the header (Actions › title, the version, CLI, Run or Edit; a draft says who is
	 * writing it, with Discard and Save action) and the tabs. Run is the form (typed fields, What it does with optional
	 * agent steps, Run and where it writes); Steps the trigger and the numbered steps with what each reads, writes and
	 * gets; As a tool what agents see; Runs its runs; Versions its versions and proposals with their diffs.
	 */
	import { renderTemplate } from "@yard/shared/contract";
	import { ActionBadge, ActionInputField, ActionRunRow, ActionStepCard, ActionStepList, ActionTable, ActionVersionRow, Banner, Button, Checkbox, EmptyState, Icon, Menu, MenuDivider, MenuItem, Spinner, Tabs, TextArea, TextField, Toggle } from "@yard/shared/ui";
	import type { ActionPageState, ActionPageTab } from "./action-page.svelte.ts";
	import { badgeOfStep, paramType, runLine, runResult, runStatus, shortAgo, stepLine, triggerPart } from "./format.ts";

	interface Props {
		page: ActionPageState;
		tab: ActionPageTab;
		base: string;
		/** The workspace's projects, for "Only these projects". */
		projects: { id: string; title: string }[];
		canEdit: boolean;
		ontab: (tab: ActionPageTab) => void;
		/** Words for the page's chat ("Ask an agent…", "Let the agent fix it"). */
		onask: (text: string) => void;
	}

	let { page, tab, base, projects, canEdit, ontab, onask }: Props = $props();

	const action = $derived(page.action!);
	const manifest = $derived(page.manifest);
	const href = $derived(`${base}/actions/${encodeURIComponent(action.slug)}`);
	const workflow = $derived(action.kind === "workflow");
	const tabs = $derived(
		(workflow ? (["steps", "run", "runs", "versions", "tool"] as const) : (["run", "steps", "tool", "runs", "versions"] as const)).map((value) => ({
			value,
			label: { run: "Run", steps: "Steps", tool: "As a tool", runs: "Runs", versions: "Versions" }[value],
			...(value === "runs" && action.runCount ? { count: action.runCount } : {}),
			...(value === "versions" && page.versions.length ? { count: page.versions.length } : {}),
		})),
	);
	const outputs = $derived((manifest?.outputs ?? []).map((path) => renderTemplate(path, { inputs: page.values, run: { id: "", number: action.runCount + 1 } })));
	const menuStep = $derived(page.stepMenu && manifest ? manifest.steps[page.stepMenu.index] : undefined);
	const lastRun = $derived(page.runs.find((run) => !run.preview) ?? null);

	const triggerTitle = $derived.by(() => {
		const auto = (manifest?.triggers ?? action.triggers).filter((t) => t.kind !== "manual");
		if (!auto.length) return "Run by hand";
		const first = auto[0]!;
		const text = first.kind === "tag" ? `When a tag ${first.pattern} is pushed to ${first.repo}` : first.kind === "files" ? `When files are added to ${first.folder}` : `On a schedule: ${triggerPart(first)}`;
		return auto.length > 1 ? `${text} (and ${auto.length - 1} more)` : text;
	});
	const ACCESS = [
		{ value: "all", label: "Every project and chat in this workspace" },
		{ value: "projects", label: "Only these projects…" },
		{ value: "people", label: "Only people, not agents" },
	] as const;
</script>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="action" data-action={action.slug}>
	<div class="flex min-w-0 flex-wrap items-center gap-2 border-b border-line px-6 py-3 max-sm:px-4">
		<nav class="flex min-w-0 flex-1 items-center gap-1.5 text-body" aria-label="Breadcrumb">
			<a href={`${base}/actions`} class="flex flex-none items-center gap-1.5 text-fg-muted no-underline hover:text-fg"><Icon name="zap" size={16} />Actions</a>
			<Icon name="chevron-right" size={14} class="flex-none text-fg-muted" />
			<span class="min-w-0 truncate font-medium" data-action-heading>{action.title}</span>
		</nav>
		{#if action.draft}
			<span class="text-small text-fg-muted" data-action-draft>Draft{action.draftBy ? ` · being written by ${action.draftBy}` : ""}</span>
			<Button variant="ghost" size="sm" disabled={!canEdit} loading={page.discarding} onclick={() => void page.discardDraft()}>Discard</Button>
			<Button variant="primary" size="sm" disabled={!canEdit || !page.proposal || page.proposal.problems.length > 0} loading={page.busyVersion !== null} title={page.proposal?.problems.length ? page.proposal.problems[0] : !page.proposal ? "The agent has not proposed a version yet" : undefined} onclick={() => void page.saveDraft()}><span data-action-save>Save action</span></Button>
		{:else}
			{#if action.version?.number}<Button variant="secondary" size="sm" title="Versions" onclick={() => ontab("versions")}><Icon name="history" size={14} />v{action.version.number}</Button>{/if}
			<Button variant="secondary" size="sm" title={page.cli} onclick={() => void page.copyCli()}><Icon name="square-terminal" size={14} /><span data-action-cli>CLI</span></Button>
			{#if workflow}
				<Button variant="primary" size="sm" disabled={!page.canRun} onclick={() => ontab("run")}><Icon name="play" size={14} />Run</Button>
			{:else}
				<Button variant="secondary" size="sm" href={`${href}/edit`} disabled={!canEdit}><Icon name="pencil" size={14} />Edit</Button>
			{/if}
		{/if}
	</div>
	<div class="px-6 max-sm:px-4"><Tabs variant="underline" label={action.title} items={tabs} value={tab} onchange={(value) => ontab(value as ActionPageTab)} /></div>

	<div class="@container min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="mx-auto flex w-full max-w-[760px] flex-col gap-4 px-6 pb-16 pt-5 max-sm:px-4">
			{#if !manifest}
				<Banner tone="amber">This action has no valid action.yaml yet{action.draft ? `; ${action.draftBy ?? "the agent"} is still writing it` : ""}. Its proposals and their problems are under Versions.</Banner>
			{/if}

			{#if tab === "run" && manifest}
				{#if manifest.description}<p class="m-0 whitespace-pre-line text-body text-fg-muted">{manifest.description}</p>{/if}
				<form class="flex min-w-0 flex-col gap-4" onsubmit={(event) => (event.preventDefault(), void page.run())} data-action-form>
					{#each manifest.inputs as input (input.name)}
						<ActionInputField field={input} value={page.values[input.name]} onchange={(value) => page.setValue(input.name, value)} onfiles={(files) => page.upload(input.name, files)} uploading={page.uploading[input.name] ?? 0} disabled={!canEdit} />
					{/each}
					<ActionStepList steps={manifest.steps.map((s) => ({ id: s.id, name: s.name, badge: badgeOfStep(s.kind), optional: s.optional, on: !page.skip.includes(s.id) }))} disabled={!canEdit} ontoggle={(id, on) => page.toggleStep(id, on)} />
					{#if page.formError}<Banner tone="red">{page.formError}</Banner>{/if}
					<div class="flex min-w-0 flex-wrap items-center gap-3">
						<Button type="submit" variant="primary" loading={page.running} disabled={!page.canRun} title={!action.version ? "Save the action first" : !canEdit ? "Viewers cannot run actions" : undefined}><Icon name="play" size={14} /><span data-action-run>Run</span></Button>
						{#if outputs.length}<span class="min-w-0 text-small text-fg-muted">Writes to {#each outputs as path, i (i)}{i ? ", " : ""}<code class="break-all font-mono">{path}</code>{/each}</span>{/if}
					</div>
				</form>
			{:else if tab === "steps" && manifest}
				<div class="flex min-w-0 flex-col gap-3" data-action-steps>
					<ActionStepCard icon="tag" title={triggerTitle} aside={manifest.triggers.some((t) => t.kind !== "manual") ? "or Run by hand" : undefined} chips={[{ label: "Inputs", items: manifest.inputs.map((i) => (i.type === "choice" ? `${i.name}: ${(i.options ?? []).join(" · ")}` : i.name)) }]} />
					{#each manifest.steps as step, i (step.id)}
						<ActionStepCard
							number={i + 1}
							title={step.name}
							badge={{ kind: badgeOfStep(step.kind) }}
							line={stepLine(step)}
							chips={[
								{ label: "repo", items: step.repo ? [step.repo] : [] },
								{ label: "tools", items: step.tools },
								{ label: "reads", items: step.reads },
								{ label: "writes", items: step.writes, writes: true },
								{ label: "secrets", items: step.secrets },
							]}
							menuOpen={page.stepMenu?.index === i}
							onmenu={canEdit ? (anchor, point) => (page.stepMenu = page.stepMenu?.index === i && !point ? null : { index: i, anchor, point }) : undefined}
						>
							{#if step.if}<span class="text-small text-fg-muted">Runs only if <code class="font-mono">{step.if}</code></span>{/if}
						</ActionStepCard>
					{/each}
					<div class="flex gap-3">
						<span class="w-8 flex-none"></span>
						<a href={`${href}/edit`} class="flex min-w-0 flex-1 items-center gap-2 rounded-panel border border-dashed border-line-strong px-4 py-3 text-small text-fg-muted no-underline hover:bg-surface-hover" data-action-add-step><Icon name="plus" size={14} />Add a step: an action, a script, an approval or an agent</a>
					</div>
					{#if page.moving}<span class="flex items-center gap-2 text-small text-fg-muted"><Spinner size={10} />Saving the new order as a proposed version…</span>{/if}
				</div>
			{:else if tab === "tool"}
				<section class="flex min-w-0 flex-col gap-4" data-action-tool>
					<label class="flex min-w-0 flex-wrap items-center gap-3">
						<Toggle checked={page.tool.enabled} label="Agents can call this action as a tool" disabled={!canEdit} onchange={(on) => void page.saveTool({ enabled: on })} />
						<span class="text-body font-semibold">Agents can call this action as a tool</span><span class="text-small text-fg-muted">in chats and in projects</span>
					</label>
					<TextField label="Tool name" mono value={page.tool.name} disabled={!canEdit} oninput={(v) => (page.tool.name = v)} onblur={() => void page.saveTool({})} class="max-w-[22rem]" />
					<TextArea label="What it tells the agent" rows={3} autosize maxRows={8} value={page.tool.description} disabled={!canEdit} oninput={(v) => (page.tool.description = v)} onblur={() => void page.saveTool({})} />
					<p class="-mt-2 m-0 text-small text-fg-muted">Agents read this to decide when to call it; edit it if they pick it at the wrong time.</p>
					{#if page.toolError}<Banner tone="red">{page.toolError}</Banner>{/if}
					<h3 class="m-0 text-small font-semibold text-fg-muted">Parameters, from the form</h3>
					<ActionTable
						label="Parameters"
						columns={[{ label: "Name" }, { label: "Type" }, { label: "Required", grow: 0.6 }, { label: "For the agent", grow: 2 }]}
						rows={(manifest?.inputs ?? []).map((input) => ({ id: input.name, cells: [{ text: input.name, mono: true }, paramType(input), input.required ? "yes" : "no", [input.description ?? input.label ?? "", input.type === "files" ? "Paths in the caller's project or in files/; copied into the run." : "", input.default !== undefined ? `Default ${String(input.default)}.` : ""].filter(Boolean).map((part) => (/[.!?]$/.test(part) ? part : `${part}.`)).join(" ")] }))}
						empty="It takes no parameters."
					/>
					<div class="flex min-w-0 flex-col gap-1.5">
						<h3 class="m-0 text-body font-semibold">Returns</h3>
						<p class="m-0 flex min-w-0 flex-wrap items-center gap-1.5 text-small text-fg-muted">
							{#each manifest?.outputs ?? [] as path (path)}<code class="break-all rounded-control bg-info-bg px-1.5 py-0.5 font-mono text-info-text">{path}</code>{/each}
							the files, the run's link and its log when it fails
						</p>
					</div>
					<fieldset class="m-0 flex min-w-0 flex-col gap-2 rounded-panel border border-line bg-surface px-4 py-3" disabled={!canEdit}>
						<legend class="px-1 text-body font-semibold">Who may call it</legend>
						{#each ACCESS as option (option.value)}
							<label class="flex items-center gap-2 text-body">
								<input type="radio" name="tool-access" value={option.value} checked={page.tool.access === option.value} class="accent-[var(--color-accent)]" onchange={() => void page.saveTool({ access: option.value })} />{option.label}
							</label>
						{/each}
						{#if page.tool.access === "projects"}
							<div class="flex min-w-0 flex-col gap-1 pl-6" data-action-tool-projects>
								{#each projects as project (project.id)}
									<label class="flex min-w-0 items-center gap-2 text-small"><Checkbox checked={page.tool.projects.includes(project.id)} onchange={(on) => void page.saveTool({ projects: on ? [...page.tool.projects, project.id] : page.tool.projects.filter((p) => p !== project.id) })} /><span class="truncate">{project.title}</span></label>
								{:else}
									<span class="text-small text-fg-muted">The workspace has no projects yet.</span>
								{/each}
							</div>
						{/if}
						<span class="text-small text-fg-muted">Approval steps still wait for a person, whoever calls it.</span>
					</fieldset>
				</section>
			{:else if tab === "runs"}
				{#if page.runsLoaded && page.runs.length === 0}
					<EmptyState title="No runs yet"><span>Run it from the form, the CLI, a workflow or an agent; each run keeps its version, inputs, log and files.</span></EmptyState>
				{:else}
					<div class="flex min-w-0 flex-col divide-y divide-line overflow-hidden rounded-panel border border-line bg-surface" data-action-runs>
						{#each page.runs as run (run.id)}
							<ActionRunRow title={`Run ${run.number}${run.versionNumber ? ` · v${run.versionNumber}` : ""}`} href={`${href}/runs/${run.id}`} line={runLine(run)} status={runStatus(run)} result={runResult(run)} when={shortAgo(run.createdAt)} />
						{/each}
					</div>
				{/if}
			{:else if tab === "versions"}
				<p class="m-0 text-small text-fg-muted">Every applied change is a numbered version; a proposal waits here until someone applies it. Runs in progress keep their version.</p>
				{#if !page.versionsLoaded}
					<div class="flex justify-center py-6"><Spinner size={14} /></div>
				{:else if page.versions.length === 0}
					<EmptyState title="No versions yet"><span>Saving the action makes its first version.</span></EmptyState>
				{:else}
					<div class="flex min-w-0 flex-col divide-y divide-line overflow-hidden rounded-panel border border-line bg-surface" data-action-versions>
						{#each page.versions as version (version.id)}
							<ActionVersionRow
								number={version.number}
								status={version.status}
								current={!!action.version && action.version.id === version.id}
								branch={version.branch}
								summary={version.summary}
								by={version.byAgent ?? version.byUserName ?? "Someone"}
								when={shortAgo(version.createdAt)}
								files={version.filesChanged}
								problems={version.problems}
								diff={page.diffs[version.id] ?? null}
								busy={page.busyVersion === version.id}
								{canEdit}
								onviewdiff={() => void page.toggleDiff(version)}
								onapply={() => void page.apply(version)}
								ondiscard={() => void page.discard(version)}
								ontest={() => void page.run({ versionId: version.id, preview: true })}
							/>
						{/each}
					</div>
				{/if}
			{/if}

			{#if tab === "run" || tab === "steps"}
				<div class="flex min-w-0 flex-wrap items-center gap-2 text-small text-fg-muted">
					{#if manifest?.steps.some((s) => s.kind === "agent")}<ActionBadge kind="agent" />asks an agent; everything else runs as a script.{:else}<ActionBadge kind="script" />every step runs as a script, without an agent.{/if}
				</div>
			{/if}
		</div>
	</div>
</div>

{#if page.stepMenu && menuStep}
	{@const index = page.stepMenu.index}
	{@const count = manifest?.steps.length ?? 0}
	<Menu anchor={page.stepMenu.anchor} point={page.stepMenu.point ?? null} width={240} label={`Step ${menuStep.name}`} onclose={() => (page.stepMenu = null)} data={{ "data-step-menu": menuStep.id }}>
		<MenuItem disabled={!lastRun} onselect={() => lastRun && void page.options.goto(`${href}/runs/${lastRun.id}?step=${menuStep.id}`)}>Run from here…</MenuItem>
		<MenuItem onselect={() => void page.options.goto(`${href}/edit`)}>Edit</MenuItem>
		<MenuItem onselect={() => onask(`In "${action.title}" (actions/${action.slug}/), change the step "${menuStep.name}" so that `)}>Ask an agent to change it</MenuItem>
		<MenuDivider />
		<MenuItem disabled={index === 0 || page.moving} onselect={() => void page.moveStep(index, -1)}><span data-step-move="up">Move up</span></MenuItem>
		<MenuItem disabled={index >= count - 1 || page.moving} onselect={() => void page.moveStep(index, 1)}><span data-step-move="down">Move down</span></MenuItem>
	</Menu>
{/if}
