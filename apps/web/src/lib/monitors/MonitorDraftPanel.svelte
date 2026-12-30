<script lang="ts">
	/*
	 * A draft monitor, opened: what it is (a flow's steps, its schedule and environment, its linked files) with "Needs
	 * you" beside it: one field per value the agent could not find. Values are saved as variables of the monitor's
	 * environment (a secret is sealed and never comes back); "Save and run once" then runs a flow by hand, which a
	 * draft never does by itself. "Turn on" is offered once nothing is missing.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import type { CronMonitor, Flow, FlowRunDetail, MonitorEnvironment } from "@yard/shared/contract";
	import { Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, Modal, NeedsYou, RunTimeline, Spinner, Status, StepRow, type MissingValue } from "@yard/shared/ui";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { looksSecret } from "./draft-text.ts";
	import { stepSummary } from "./flow-editor.svelte.ts";
	import { cronLine, runStatus, scheduleLabel, stepTarget } from "./format.ts";
	import LinkedFilesPanel from "./LinkedFilesPanel.svelte";
	import { monitorsOf, type DraftKind } from "./store.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		kind: DraftKind;
		id: string;
		onclose: () => void;
	}

	let { session, kind, id, onclose }: Props = $props();

	const store = $derived(monitorsOf(session.workspace?.id ?? ""));
	const base = $derived(`/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}`);
	const canEdit = $derived(session.workspace?.role !== "viewer");
	$effect(() => store.use(["environments", "cron", "flows"]));
	$effect(() => (kind === "flow" ? store.useFlow(id) : undefined));

	const flow = $derived(kind === "flow" ? (store.details.get(id) as Flow | null | undefined) : undefined);
	const cron = $derived(kind === "cron" ? (store.cron.find((c) => c.id === id) as CronMonitor | undefined) : undefined);
	const ownEnv = $derived(kind === "environment" ? (store.environment(id) as MonitorEnvironment | undefined) : undefined);
	const monitor = $derived(flow ?? cron ?? ownEnv ?? null);
	const loading = $derived(kind === "flow" ? flow === undefined : kind === "cron" ? !store.loaded.has("cron") : !store.loaded.has("environments"));
	/** The environment the values go into: the environment itself, or the one a flow runs in. */
	const env = $derived(ownEnv ?? store.environment(flow?.environmentId));
	const project = $derived(monitor?.containerId ? session.containers.find((c) => c.id === monitor.containerId) : undefined);
	const word = $derived({ flow: "Flow", cron: "Cron monitor", environment: "Environment" }[kind]);

	// What is typed, and what the person said is a secret (for a variable that does not exist yet).
	let values = $state<Record<string, string>>({});
	let secrets = $state<Record<string, boolean>>({});
	let busy = $state(false); // ui-state: a request is under way
	let error = $state<string | null>(null); // ui-state: why the last action failed
	let run = $state.raw<FlowRunDetail | null>(null); // ui-state: the outcome of the run started from this panel, shown until it closes
	let confirmDelete = $state(false); // ui-state: the delete confirmation is showing

	const missing = $derived(
		(monitor?.missing ?? []).map((name): MissingValue => {
			const known = env?.vars.find((v) => v.name === name);
			return { name, secret: known ? known.secret : (secrets[name] ?? looksSecret(name)), fixed: !!known, placeholder: known?.secret || (!known && (secrets[name] ?? looksSecret(name))) ? "Secret" : "Value" };
		}),
	);
	/** The variables the flow names that are set already: shown, so the person sees what the agent found. */
	const known = $derived.by(() => {
		if (!env) return [];
		const used = flow ? new Set([...JSON.stringify(flow.steps).matchAll(/\{\{\s*env\.([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g)].map((m) => m[1]!)) : null;
		const from = (ownEnv ?? env).sources[0]?.path;
		return env.vars.filter((v) => v.set && (!used || used.has(v.name))).map((v) => ({ name: v.name, value: v.secret ? null : v.value, from }));
	});
	const live = $derived(kind === "flow" ? store.live.get(id) : undefined);
	const ready = $derived(!!monitor && monitor.missing.length === 0);

	async function save() {
		if (!monitor || busy) return;
		busy = true;
		error = null;
		run = null;
		try {
			let target = env?.id ?? null;
			if (!target && flow) {
				// A flow that names variables but has no environment yet: the workspace's default one, or a first one.
				target = (store.environments.find((e) => e.isDefault && e.liveAt) ?? store.environments.find((e) => e.liveAt))?.id ?? (await store.createEnvironment("production")).id;
				await store.patchFlow(flow.id, { environmentId: target });
			}
			if (!target) throw new Error("There is no environment to keep these values in.");
			for (const field of missing) {
				const value = values[field.name] ?? "";
				if (value.trim() === "") continue;
				await store.setVar(target, field.name, field.secret ? value : value.trim(), field.secret);
			}
			// Typed secrets do not stay in the page.
			values = {};
			if (kind === "flow") {
				await store.loadFlow(id);
				run = await store.runFlow(id);
			} else await store.load("environments");
		} catch (err) {
			error = (err as Error).message || "That did not work.";
		} finally {
			busy = false;
		}
	}

	async function turnOn() {
		busy = true;
		error = null;
		try {
			await store.turnOn(kind, id);
			session.toast(`${monitor?.name ?? word} is turned on.`);
			onclose();
		} catch (err) {
			error = (err as Error).message || "It could not be turned on.";
		} finally {
			busy = false;
		}
	}

	async function runOnce() {
		busy = true;
		error = null;
		run = null;
		try {
			run = await store.runFlow(id);
		} catch (err) {
			error = (err as Error).message || "It could not run.";
		} finally {
			busy = false;
		}
	}

	async function remove() {
		confirmDelete = false;
		try {
			if (kind === "flow") await store.deleteFlow(id);
			else if (kind === "cron") await store.deleteCron(id);
			else await store.deleteEnvironment(id);
			session.toast(`Deleted the draft "${monitor?.name ?? word}".`);
			onclose();
		} catch (err) {
			error = (err as Error).message || "It could not be deleted.";
		}
	}

	function editSteps() {
		onclose();
		void goto(`${base}/monitors/flows/${id}/edit`);
	}

	// It was turned on (here or by someone else): there is nothing left to give it.
	$effect(() => {
		if (monitor?.liveAt && !busy) untrack(() => onclose());
	});
	const steps = $derived(run?.steps ?? live?.steps ?? []);
	const waiting = $derived(live && flow ? flow.steps.slice(steps.length).map((s) => s.name || `${s.method} ${stepTarget(s.url)}`) : []);
</script>

<Modal width={920} label="{word} draft" sheet {onclose} data-monitor-draft={id} data-monitor-draft-kind={kind}>
	<DialogHeader title={monitor?.name ?? word} description={project ? `${word}, a draft made in project ${project.title}. It does not run or alert until it is merged into the workspace.` : `${word}, a draft. It does not run or alert until you turn it on.`} />
	<DialogBody>
		{#if loading}
			<div class="grid min-h-40 place-items-center" role="status"><Spinner size={18} /></div>
		{:else if !monitor}
			<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)" data-monitor-draft-state="gone">This draft is gone: it was deleted, or it is not in this workspace.</p>
		{:else}
			<div class="grid min-w-0 grid-cols-[minmax(0,1fr)_320px] items-start gap-4 max-md:grid-cols-1" data-monitor-draft-body>
				<div class="flex min-w-0 flex-col gap-4">
					{#if flow}
						<section class="flex min-w-0 flex-col overflow-hidden rounded-(--r-3) border border-line" aria-label="Steps" data-draft-steps>
							<header class="flex min-h-12 items-center gap-2 border-b border-line bg-(--panel) px-3 py-1.5">
								<h3 class="m-0 flex-1 text-(length:--text-md)/(--lh) font-semibold">Steps <span class="font-normal text-(--text-2)">{flow.steps.length}</span></h3>
								{#if canEdit}<Button variant="secondary" size="sm" onclick={editSteps}>Edit steps</Button>{/if}
							</header>
							<div class="flex flex-col gap-2 p-3">
								{#each flow.steps as step, i (step.id)}
									<StepRow number={i + 1} method={step.method} target={stepTarget(step.url)} summary={[step.name, stepSummary(step)].filter(Boolean).join(". ")} />
								{:else}
									<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">No steps yet. Edit steps to add the first request.</p>
								{/each}
							</div>
						</section>
						<section class="flex min-w-0 flex-col gap-1 rounded-(--r-3) border border-line p-3" aria-label="Schedule" data-draft-schedule>
							<h3 class="m-0 text-(length:--text-md)/(--lh) font-semibold">Schedule</h3>
							<p class="m-0 text-(length:--text-sm)/(--lh) text-fg">{scheduleLabel(flow.schedule)}{env ? `, in the environment ${env.name}` : ", without an environment"}.</p>
							<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{flow.alerts.enabled ? `Once it is on, it alerts after ${flow.alerts.failThreshold} failed ${flow.alerts.failThreshold === 1 ? "run" : "runs"}.` : "Alerts are off."}</p>
						</section>
					{:else if cron}
						<section class="flex min-w-0 flex-col gap-1 rounded-(--r-3) border border-line p-3" aria-label="Schedule" data-draft-schedule>
							<h3 class="m-0 text-(length:--text-md)/(--lh) font-semibold">Schedule</h3>
							<p class="m-0 text-(length:--text-sm)/(--lh) text-fg">{cronLine(cron)}.</p>
							<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Once it is on it has a ping URL: your job calls it when it runs, and you hear about it when a ping is late.</p>
						</section>
					{:else if ownEnv}
						<section class="flex min-w-0 flex-col gap-1 rounded-(--r-3) border border-line p-3" aria-label="Variables" data-draft-variables>
							<h3 class="m-0 text-(length:--text-md)/(--lh) font-semibold">Variables <span class="font-normal text-(--text-2)">{ownEnv.vars.length}</span></h3>
							<ul class="m-0 flex list-none flex-col gap-1 p-0 text-(length:--text-sm)/(--lh)">
								{#each ownEnv.vars as v (v.name)}
									<li class="flex min-w-0 flex-wrap gap-x-3"><span class="font-mono font-medium text-fg">{v.name}</span><span class="min-w-0 break-all text-(--text-2)">{v.set ? (v.secret ? "Secret, set" : v.value) : v.secret ? "Secret, not set" : "Not set"}</span></li>
								{:else}
									<li class="text-(--text-2)">None yet.</li>
								{/each}
							</ul>
						</section>
					{/if}
					<LinkedFilesPanel {store} {kind} {id} sources={monitor.sources} {canEdit} toast={(text, tone) => session.toast(text, tone)} />
					{#if steps.length || waiting.length}
						<section class="flex min-w-0 flex-col gap-2" aria-label="This run" data-draft-run={run?.status ?? "running"}>
							<h3 class="m-0 flex items-center gap-2 text-(length:--text-md)/(--lh) font-semibold">This run{#if run}{@const verdict = runStatus(run.status)}<Status label={verdict.label} tone={verdict.tone} />{/if}</h3>
							<RunTimeline {steps} {waiting} />
						</section>
					{/if}
				</div>
				<div class="flex min-w-0 flex-col gap-3">
					<NeedsYou {missing} {known} {values} {busy} {error} readonly={!canEdit} actionLabel={kind === "flow" ? "Save and run once" : "Save"} after={kind === "flow" ? "After a run you can turn it on." : "Then it can be turned on."} oninput={(name, value) => (values = { ...values, [name]: value })} onsecret={(name, on) => (secrets = { ...secrets, [name]: on })} onsave={() => void save()} />
				</div>
			</div>
		{/if}
	</DialogBody>
	<DialogFooter justify="between">
		{#if canEdit && monitor}<Button variant="ghost" disabled={busy} onclick={() => (confirmDelete = true)}>Delete draft</Button>{:else}<span></span>{/if}
		<span class="flex flex-wrap items-center gap-2">
			<Button variant="secondary" onclick={onclose}>Close</Button>
			{#if canEdit && ready && monitor}
				{#if flow && flow.steps.length}<Button variant="secondary" loading={busy && !!live} disabled={busy} onclick={() => void runOnce()}>Run once</Button>{/if}
				{#if !monitor.containerId}<Button variant="primary" loading={store.turningOn.has(id)} disabled={busy} onclick={() => void turnOn()}>Turn on</Button>{/if}
			{/if}
		</span>
	</DialogFooter>
</Modal>

{#if confirmDelete && monitor}
	<ConfirmDialog title={`Delete the draft "${monitor.name}"?`} body="The draft and its block go. Nothing was running, so nothing stops." confirmLabel="Delete draft" tone="danger" onconfirm={() => void remove()} oncancel={() => (confirmDelete = false)} />
{/if}
