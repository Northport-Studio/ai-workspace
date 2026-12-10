<script lang="ts">
	/* The flow editor: the steps on the left, the open step in the middle, its last answer on the right. */
	import { onDestroy, untrack } from "svelte";
	import { beforeNavigate, goto } from "$app/navigation";
	import { page } from "$app/state";
	/** The address this page is at, read by the page slot (`[id]` in its file name is `params.id`). */
	let { params }: { params: Record<string, string | undefined> } = $props();
	import type { Capture, FlowStep } from "@yard/shared/contract";
	import { AssertionEditor, Button, Checkbox, ConfirmDialog, EmptyState, Icon, IconButton, JsonTree, Menu, MenuDivider, MenuItem, Popover, RunTimeline, Segmented, Select, Spinner, Status, StepRow, Tabs, TemplatedField, Toggle } from "@yard/shared/ui";
	import { durationText, flowStatus, runStatus, scheduleLabel, SCHEDULES, stepStatus, stepTarget } from "@yard/web/lib/monitors/format.ts";
	import { FlowEditorState, stepSummary, type StepTab } from "@yard/web/lib/monitors/flow-editor.svelte.ts";
	import MonitorsRow from "@yard/web/lib/monitors/MonitorsRow.svelte";
	import { monitorsOf } from "@yard/web/lib/monitors/store.svelte.ts";
	import { viewport } from "@yard/web/lib/state/viewport.svelte.ts";
	import { useShell } from "@yard/web/lib/workspace/shell.ts";
	import { relativeTime } from "@yard/web/lib/workspace/time.ts";

	const shell = useShell();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const store = $derived(monitorsOf(shell.workspace.id));
	const canEdit = $derived(shell.workspace.role !== "viewer");
	let editor = $state.raw<FlowEditorState | null>(null);
	$effect(() => {
		const id = params.id ?? "";
		const s = store;
		untrack(() => {
			editor?.destroy();
			editor = new FlowEditorState(s, id, (text, tone) => shell.toast(text, tone));
		});
	});
	onDestroy(() => editor?.destroy());
	$effect(() => untrack(() => shell.setView("monitors")));
	// Leaving saves what was typed last.
	beforeNavigate(() => void editor?.save());

	// The store's copy is what runs and other people's changes update; the editor's is what it loaded.
	const flow = $derived((editor ? store.details.get(editor.id) : null) ?? editor?.flow ?? null);
	const step = $derived(editor?.step ?? null);
	const status = $derived(flow ? flowStatus(flow, editor?.running) : null);
	const NONE = "__none";
	const envOptions = $derived([{ value: NONE, label: "No environment" }, ...store.environments.map((e) => ({ value: e.id, label: e.name, hint: e.isDefault ? "Default" : undefined }))]);
	const scheduleOptions = $derived(SCHEDULES.some((s) => s.value === (flow?.schedule ?? "")) ? SCHEDULES : [...SCHEDULES, { value: flow?.schedule ?? "", label: scheduleLabel(flow?.schedule) }]);
	const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].map((m) => ({ value: m, label: m }));
	let moreAnchor = $state<HTMLElement | null>(null);
	let alertsAnchor = $state<HTMLElement | null>(null);
	let confirmDelete = $state(false);
	let renaming = $state(false);

	const headers = $derived(step ? Object.entries(step.headers) : []);
	/** Header rows being typed: a row with no name yet is kept here until it has one. */
	let headerDraft = $state<[string, string] | null>(null);
	const result = $derived(editor?.result ?? null);
	const body = $derived.by(() => {
		const text = result?.responseBody;
		if (!text) return null;
		try {
			return { json: JSON.parse(text) as unknown };
		} catch {
			return { text };
		}
	});
	const tabs = $derived(
		step
			? [
					{ value: "request", label: "Request" },
					{ value: "assertions", label: step.assertions.length ? `Checks ${step.assertions.length}` : "Checks" },
					{ value: "captures", label: step.captures.length ? `Captures ${step.captures.length}` : "Captures" },
					{ value: "execution", label: "Execution" },
				]
			: [],
	);
	const ACTIONS = "flex flex-none items-center gap-2";

	async function remove() {
		confirmDelete = false;
		if (await editor?.remove()) void goto(`${base}/monitors`);
	}
	const setCapture = (i: number, patch: Partial<Capture>) => editor?.setCaptures(step!.captures.map((c, j) => (j === i ? { ...c, ...patch } : c)));
	const num = (v: string, fallback: number) => (Number.isFinite(Number(v)) && v.trim() !== "" ? Number(v) : fallback);
</script>

<svelte:head><title>{flow?.name ?? "Flow"} · Monitors · Yard</title></svelte:head>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="flow-editor" data-flow-id={params.id}>
	<MonitorsRow {base} phone={viewport.phone} section="flows" back>
		{#if flow && editor}
			<div class="flex min-w-0 flex-1 items-center gap-2">
				<a href="{base}/monitors/flows/{params.id}" class="flex h-9 flex-none items-center rounded-control px-2 text-small text-fg-muted no-underline hover:bg-surface-hover hover:text-fg max-sm:hidden" data-flow-back>Flow</a>
				{#if renaming && canEdit}
					<!-- svelte-ignore a11y_autofocus -->
					<input class="h-9 min-w-0 max-w-[280px] flex-1 rounded-control border border-gray-9 bg-surface px-2.5 text-body font-semibold text-fg" aria-label="Flow name" value={flow.name} autofocus onkeydown={(e) => (e.key === "Enter" || e.key === "Escape") && e.currentTarget.blur()} onblur={(e) => ((renaming = false), void editor?.rename(e.currentTarget.value))} />
				{:else}
					<h1 class="m-0 min-w-0 truncate text-body font-semibold"><button type="button" class="max-w-full truncate border-none bg-transparent p-0 text-left font-semibold text-fg" title={canEdit ? "Rename" : flow.name} disabled={!canEdit} ondblclick={() => (renaming = true)} data-flow-title>{flow.name}</button></h1>
				{/if}
				{#if status}<span class="flex-none max-sm:hidden" data-flow-status={status.label}><Status label={status.label} tone={status.tone} /></span>{/if}
				{#if editor.saving}<span class="flex-none text-small text-fg-muted max-md:hidden">Saving…</span>{:else if editor.saveError}<span class="flex-none text-small text-danger-text" role="alert">Not saved</span>{/if}
			</div>
			<span class="{ACTIONS} max-lg:hidden">
				<span class="w-44"><Select size="sm" label="Environment" hideLabel value={flow.environmentId ?? NONE} options={envOptions} disabled={!canEdit} onchange={(v) => editor?.setEnvironment(v === NONE ? null : v)} /></span>
				<span class="w-40"><Select size="sm" label="Schedule" hideLabel value={flow.schedule ?? ""} options={scheduleOptions} disabled={!canEdit} onchange={(v) => editor?.setSchedule(v || null)} /></span>
				<Button variant="secondary" size="sm" onclick={(e) => (alertsAnchor = alertsAnchor ? null : (e.currentTarget as HTMLElement))}><Icon name="bell" size={16} />{flow.alerts.enabled ? `Alerts after ${flow.alerts.failThreshold}` : "Alerts off"}</Button>
			</span>
			<span class={ACTIONS}>
				<IconButton label="More" onclick={(e) => (moreAnchor = moreAnchor ? null : (e.currentTarget as HTMLElement))}><Icon name="dots" size={18} /></IconButton>
				{#if canEdit}<Button variant="primary" size="sm" loading={editor.running} disabled={editor.running || editor.steps.length === 0} onclick={() => void editor?.run()}><Icon name="play" size={16} /><span class="max-sm:sr-only">Run flow</span></Button>{/if}
			</span>
		{/if}
	</MonitorsRow>

	{#if !editor || editor.loading}
		<div class="grid flex-1 place-items-center"><Spinner size={18} /></div>
	{:else if !flow}
		<div class="grid flex-1 place-items-center p-6">
			<EmptyState title={editor.missing ? "This flow is gone" : "The flow could not be read"} size="page">
				{editor.missing ? "It was deleted, or it is not in this workspace." : "Try again in a moment."}
				{#snippet action()}<Button variant="secondary" href="{base}/monitors">Back to flows</Button>{/snippet}
			</EmptyState>
		</div>
	{:else}
		<!-- A narrow window has no room in the row: the flow's settings come first in the page. -->
		<div class="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2.5 lg:hidden" data-flow-settings>
			<span class="w-44"><Select size="sm" label="Environment" hideLabel value={flow.environmentId ?? NONE} options={envOptions} disabled={!canEdit} onchange={(v) => editor?.setEnvironment(v === NONE ? null : v)} /></span>
			<span class="w-40"><Select size="sm" label="Schedule" hideLabel value={flow.schedule ?? ""} options={scheduleOptions} disabled={!canEdit} onchange={(v) => editor?.setSchedule(v || null)} /></span>
			<Button variant="secondary" size="sm" onclick={(e) => (alertsAnchor = alertsAnchor ? null : (e.currentTarget as HTMLElement))}><Icon name="bell" size={16} />{flow.alerts.enabled ? `Alerts after ${flow.alerts.failThreshold}` : "Alerts off"}</Button>
		</div>
		<div class="grid min-h-0 flex-1 grid-cols-[300px_minmax(0,1fr)_minmax(300px,380px)] overflow-hidden max-xl:grid-cols-[280px_minmax(0,1fr)] max-md:flex max-md:flex-col max-md:overflow-y-auto" data-flow-editor>
			<!-- Steps -->
			<aside class="flex min-h-0 flex-col gap-3 overflow-y-auto max-md:flex-none max-md:overflow-visible border-r border-line p-4 max-md:border-b max-md:border-r-0" aria-label="Steps">
				<div class="flex items-center justify-between gap-2">
					<h2 class="m-0 text-body font-semibold">Steps</h2>
					{#if canEdit}<Button variant="secondary" size="sm" onclick={() => editor?.addStep()}><Icon name="plus" size={16} />Add step</Button>{/if}
				</div>
				{#each editor.steps as s, i (s.id)}
					{@const r = editor.resultOf(s, i)}
					<StepRow number={i + 1} method={s.method} target={stepTarget(s.url)} summary={stepSummary(s)} status={r ? stepStatus(r.status) : null} time={r?.responseTimeMs != null ? durationText(r.responseTimeMs) : undefined} selected={i === editor.selected} onselect={() => editor && (editor.selected = i)} />
				{:else}
					<p class="m-0 text-small text-fg-muted">No steps yet. A step is one HTTP request with the checks its answer must pass.</p>
				{/each}
				<p class="m-0 text-small text-fg-muted">Steps name the environment's variables as <code class="font-mono">{"{{env.HOST}}"}</code>, and what earlier steps captured as <code class="font-mono">{"{{captures.token}}"}</code>.</p>
				{#if editor.runs.length}
					<section class="flex flex-col gap-1 pt-2" data-flow-runs>
						<h2 class="m-0 text-body font-semibold">Runs</h2>
						{#each editor.runs.slice(0, 10) as run (run.id)}
							{@const word = runStatus(run.status)}
							<a href="{base}/monitors/runs/{run.id}" class="flex min-h-9 items-center gap-2 rounded-control px-2 text-small text-fg no-underline hover:bg-surface-hover" data-run-link={run.id}>
								<Status label={word.label} tone={word.tone} variant="plain" />
								<span class="min-w-0 flex-1 truncate text-fg-muted">{relativeTime(run.startedAt)}, {run.triggeredBy === "schedule" ? "scheduled" : run.triggeredBy === "agent" ? "by an agent" : run.triggeredBy === "webhook" ? "by webhook" : "by hand"}</span>
								<span class="text-fg-muted">{durationText(run.durationMs)}</span>
							</a>
						{/each}
					</section>
				{/if}
			</aside>

			<!-- The open step -->
			<section class="flex min-h-0 min-w-0 flex-col overflow-y-auto max-md:flex-none max-md:overflow-visible" aria-label="Step">
				{#if step}
					<div class="flex flex-wrap items-center gap-2 border-b border-line px-4 pt-1">
						<div class="min-w-0 flex-1"><Tabs variant="underline" items={tabs} value={editor.tab} onchange={(v) => editor && (editor.tab = v as StepTab)} label="Step settings" /></div>
						{#if canEdit}
							<span class="flex flex-none items-center gap-1 pb-1">
								<IconButton label="Move up" variant="bare" disabled={editor.selected === 0} onclick={() => editor?.moveStep(editor.selected, -1)}><Icon name="chevron-up" size={16} /></IconButton>
								<IconButton label="Move down" variant="bare" disabled={editor.selected === editor.steps.length - 1} onclick={() => editor?.moveStep(editor.selected, 1)}><Icon name="chevron-down" size={16} /></IconButton>
								<IconButton label="Duplicate step" variant="bare" onclick={() => editor?.duplicateStep(editor.selected)}><Icon name="copy" size={16} /></IconButton>
								<IconButton label="Delete step" variant="bare" onclick={() => editor?.removeStep(editor.selected)}><Icon name="trash" size={16} /></IconButton>
							</span>
						{/if}
					</div>
					<div class="flex flex-col gap-5 p-4" data-step-panel={editor.tab}>
						{#if editor.tab === "request"}
							<label class="flex flex-col gap-1.5 text-small font-medium text-fg">
								Name
								<input class="h-10 rounded-control border border-gray-9 bg-surface px-3 text-body font-normal text-fg" value={step.name} disabled={!canEdit} oninput={(e) => editor?.patchStep({ name: e.currentTarget.value })} data-step-name />
							</label>
							<div class="flex items-end gap-2">
								<div class="w-32 flex-none"><Select label="Method" value={step.method} options={METHODS} full disabled={!canEdit} onchange={(v) => editor?.patchStep({ method: v as FlowStep["method"] })} /></div>
								<TemplatedField class="flex-1" label="URL" value={step.url} suggestions={editor.suggestions} disabled={!canEdit} oninput={(v) => editor?.patchStep({ url: v })} />
							</div>
							<fieldset class="m-0 flex flex-col gap-2 border-none p-0">
								<legend class="mb-1.5 p-0 text-small font-medium text-fg">Headers</legend>
								{#each headers as [name, value], i (i)}
									<div class="grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto] items-center gap-2">
										<input class="h-10 min-w-0 rounded-control border border-gray-9 bg-surface px-3 font-mono text-small text-fg" aria-label="Header name" value={name} disabled={!canEdit} onchange={(e) => editor?.setHeaders(headers.map(([k, v], j) => (j === i ? [e.currentTarget.value, v] : [k, v])))} />
										<TemplatedField label="Value of {name}" hideLabel value={value} suggestions={editor.suggestions} disabled={!canEdit} oninput={(v) => editor?.setHeaders(headers.map(([k, old], j) => (j === i ? [k, v] : [k, old])))} />
										{#if canEdit}<IconButton label="Remove {name}" variant="bare" onclick={() => editor?.setHeaders(headers.filter((_, j) => j !== i))}><Icon name="close" size={16} /></IconButton>{/if}
									</div>
								{/each}
								{#if canEdit}
									{#if headerDraft}
										<div class="grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto] items-center gap-2">
											<!-- svelte-ignore a11y_autofocus -->
											<input class="h-10 min-w-0 rounded-control border border-gray-9 bg-surface px-3 font-mono text-small text-fg" aria-label="New header name" placeholder="Authorization" autofocus value={headerDraft[0]} oninput={(e) => headerDraft && (headerDraft = [e.currentTarget.value, headerDraft[1]])} />
											<TemplatedField label="New header value" hideLabel value={headerDraft[1]} suggestions={editor.suggestions} placeholder={"Bearer {{captures.token}}"} oninput={(v) => headerDraft && (headerDraft = [headerDraft[0], v])} />
											<Button variant="secondary" size="sm" disabled={!headerDraft[0].trim()} onclick={() => (editor?.setHeaders([...headers, headerDraft!]), (headerDraft = null))}>Add</Button>
										</div>
									{:else}
										<div><Button variant="ghost" size="sm" onclick={() => (headerDraft = ["", ""])}><Icon name="plus" size={16} />Add header</Button></div>
									{/if}
								{/if}
							</fieldset>
							{#if step.method !== "GET" && step.method !== "HEAD"}
								<div class="flex flex-col gap-2">
									<div class="flex items-center justify-between gap-2">
										<span class="text-small font-medium text-fg">Body</span>
										<Segmented items={[{ value: "json", label: "JSON" }, { value: "text", label: "Text" }, { value: "form", label: "Form" }]} value={step.bodyType} onchange={(v) => canEdit && editor?.patchStep({ bodyType: v as FlowStep["bodyType"] })} label="Body type" />
									</div>
									<TemplatedField label="Body" hideLabel multiline rows={8} value={step.body ?? ""} suggestions={editor.suggestions} disabled={!canEdit} placeholder={step.bodyType === "json" ? '{ "cartId": "{{captures.cart_id}}" }' : ""} oninput={(v) => editor?.patchStep({ body: v || null })} />
								</div>
							{/if}
						{:else if editor.tab === "assertions"}
							<AssertionEditor assertions={step.assertions} disabled={!canEdit} onchange={(a) => editor?.setAssertions(a)} />
						{:else if editor.tab === "captures"}
							<p class="m-0 text-small text-fg-muted">A capture keeps a value of this step's answer for later steps: <code class="font-mono">body.token</code>, <code class="font-mono">status</code> or <code class="font-mono">headers.etag</code>, used as <code class="font-mono">{"{{captures.name}}"}</code>.</p>
							{#each step.captures as capture, i (i)}
								<div class="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)_auto] items-center gap-2">
									<input class="h-10 min-w-0 rounded-control border border-gray-9 bg-surface px-3 font-mono text-small text-fg" aria-label="Capture name" value={capture.name} disabled={!canEdit} onchange={(e) => setCapture(i, { name: e.currentTarget.value.replace(/[^A-Za-z0-9_]/g, "_") || "value" })} />
									<input class="h-10 min-w-0 rounded-control border border-gray-9 bg-surface px-3 font-mono text-small text-fg" aria-label="From" value={capture.path} disabled={!canEdit} onchange={(e) => setCapture(i, { path: e.currentTarget.value || "body" })} />
									{#if canEdit}<IconButton label="Remove capture {capture.name}" variant="bare" onclick={() => editor?.setCaptures(step.captures.filter((_, j) => j !== i))}><Icon name="close" size={16} /></IconButton>{/if}
								</div>
							{/each}
							{#if canEdit}<div><Button variant="secondary" size="sm" onclick={() => editor?.setCaptures([...step.captures, { name: `value${step.captures.length + 1}`, path: "body.id" }])}><Icon name="plus" size={16} />Add capture</Button></div>{/if}
						{:else}
							<div class="grid max-w-[560px] grid-cols-3 gap-3 max-sm:grid-cols-1">
								<label class="flex flex-col gap-1.5 text-small font-medium text-fg">Timeout in ms<input class="h-10 rounded-control border border-gray-9 bg-surface px-3 font-mono text-small text-fg" type="number" value={step.timeoutMs} disabled={!canEdit} onchange={(e) => editor?.patchStep({ timeoutMs: Math.min(120_000, Math.max(100, num(e.currentTarget.value, 15_000))) })} /></label>
								<label class="flex flex-col gap-1.5 text-small font-medium text-fg">Retries<input class="h-10 rounded-control border border-gray-9 bg-surface px-3 font-mono text-small text-fg" type="number" value={step.retries} disabled={!canEdit} onchange={(e) => editor?.patchStep({ retries: Math.min(10, Math.max(0, num(e.currentTarget.value, 0))) })} /></label>
								<label class="flex flex-col gap-1.5 text-small font-medium text-fg">Between retries, ms<input class="h-10 rounded-control border border-gray-9 bg-surface px-3 font-mono text-small text-fg" type="number" value={step.retryDelayMs} disabled={!canEdit} onchange={(e) => editor?.patchStep({ retryDelayMs: Math.min(60_000, Math.max(0, num(e.currentTarget.value, 0))) })} /></label>
							</div>
							<TemplatedField label="Run only if" value={step.runIf ?? ""} suggestions={editor.suggestions} disabled={!canEdit} placeholder={"{{steps.0.status}} equals 200"} oninput={(v) => editor?.patchStep({ runIf: v.trim() ? v : null })} />
							<label class="flex items-center gap-3 text-body text-fg"><Toggle checked={step.alwaysRun} label="Cleanup step" disabled={!canEdit} onchange={(on) => editor?.patchStep({ alwaysRun: on })} />Cleanup step: runs even after an earlier step failed</label>
							<label class="flex items-center gap-3 text-body text-fg"><Toggle checked={step.sensitiveBody} label="Sensitive answer" disabled={!canEdit} onchange={(on) => editor?.patchStep({ sensitiveBody: on })} />Sensitive answer: its body is masked before it is kept</label>
						{/if}
					</div>
				{:else}
					<div class="p-6"><EmptyState title="No step open">Add a step to start: one request, and the checks its answer must pass.</EmptyState></div>
				{/if}
			</section>

			<!-- The open step's last answer -->
			<aside class="flex min-h-0 flex-col gap-4 overflow-y-auto max-md:flex-none max-md:overflow-visible border-l border-line p-4 max-xl:col-span-2 max-xl:border-l-0 max-xl:border-t max-md:border-t" aria-label="Last result">
				<div class="flex items-center justify-between gap-2">
					<h2 class="m-0 text-body font-semibold">Last result</h2>
					{#if step && canEdit}<Button variant="secondary" size="sm" loading={editor.testing === step.id} disabled={!!editor.testing} onclick={() => void editor?.testStep()}><Icon name="play" size={16} />Test this step</Button>{/if}
				</div>
				{#if result}
					<RunTimeline steps={[result]} />
					{#if body}
						<div class="flex flex-col gap-2" data-step-response>
							<h3 class="m-0 text-small font-medium text-fg">Response body</h3>
							{#if "json" in body}
								<div class="rounded-control border border-line bg-bg-subtle p-2"><JsonTree value={body.json} depth={2} /></div>
							{:else}
								<pre class="m-0 max-h-80 overflow-auto rounded-control border border-line bg-bg-subtle p-2.5 font-mono text-small text-fg">{body.text}</pre>
							{/if}
						</div>
					{/if}
					{#if result.logOutput.length}<pre class="m-0 overflow-auto rounded-control border border-line bg-bg-subtle p-2.5 font-mono text-small text-fg">{result.logOutput.join("\n")}</pre>{/if}
				{:else}
					<p class="m-0 text-small text-fg-muted">{step ? "Not run yet. Test this step, or run the flow." : "None"}</p>
				{/if}
			</aside>
		</div>
	{/if}
</div>

{#if moreAnchor && flow}
	<Menu anchor={moreAnchor} placement="bottom-end" width={240} label="Flow" onclose={() => (moreAnchor = null)}>
		{#if canEdit}
			<MenuItem onselect={() => (renaming = true)}>Rename</MenuItem>
			{#if flow.schedule}<MenuItem onselect={() => editor?.setActive(!flow.active)}>{flow.active ? "Pause the schedule" : "Resume the schedule"}</MenuItem>{/if}
		{/if}
		<MenuItem onselect={() => void goto(`${base}/monitors/flows/${params.id}`)}>Back to the flow</MenuItem>
		<MenuItem onselect={() => void goto(base)}>Go to the canvas</MenuItem>
		{#if canEdit}
			<MenuDivider />
			<MenuItem tone="danger" onselect={() => (confirmDelete = true)}>Delete flow…</MenuItem>
		{/if}
	</Menu>
{/if}

{#if alertsAnchor && flow}
	<Popover anchor={alertsAnchor} placement="bottom-end" width={320} label="Alerts" onclose={() => (alertsAnchor = null)}>
		<div class="flex flex-col gap-3 p-3" data-flow-alerts>
			<label class="flex items-center gap-3 text-body text-fg"><Toggle checked={flow.alerts.enabled} label="Alerts" disabled={!canEdit} onchange={(on) => editor?.setAlerts({ enabled: on })} />Alert when it fails</label>
			<Select label="After" value={String(flow.alerts.failThreshold)} options={[1, 2, 3, 5, 10].map((n) => ({ value: String(n), label: n === 1 ? "1 failed run" : `${n} failed runs in a row` }))} full disabled={!canEdit || !flow.alerts.enabled} onchange={(v) => editor?.setAlerts({ failThreshold: Number(v) })} />
			<Select label="Not again for" value={String(flow.alerts.cooldownMinutes)} options={[5, 15, 30, 60, 240, 1440].map((n) => ({ value: String(n), label: n < 60 ? `${n} min` : n === 1440 ? "1 day" : `${n / 60} h` }))} full disabled={!canEdit || !flow.alerts.enabled} onchange={(v) => editor?.setAlerts({ cooldownMinutes: Number(v) })} />
			<span class="flex items-center gap-1.5 text-body text-fg"><Checkbox checked={flow.alerts.notifyRecovery} label="Say when it recovers" disabled={!canEdit || !flow.alerts.enabled} onchange={(on) => editor?.setAlerts({ notifyRecovery: on })} />Say when it recovers</span>
			<p class="m-0 text-small text-fg-muted">Alerts go to everyone in the workspace and to the channels under Alerts. Only scheduled runs alert.</p>
		</div>
	</Popover>
{/if}

{#if confirmDelete && flow}
	<ConfirmDialog title={`Delete "${flow.name}"?`} body="Its steps and every run go with it. Blocks of it on a canvas show it as missing." confirmLabel="Delete flow" tone="danger" onconfirm={remove} oncancel={() => (confirmDelete = false)} />
{/if}
