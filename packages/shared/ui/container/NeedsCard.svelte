<script lang="ts" module>
	/** A runner of the organization as the Needs card lists it (`RemoteRunner` on the wire). */
	export interface NeedsRunner {
		id: string;
		name: string;
		kind: RunnerKind;
		online: boolean;
		state: "confirmed" | "reported" | "not-allowed" | "missing";
		missing: string[];
		/** "Windows · direct", "Linux · docker · GPU". */
		platform: string;
		/** "16 CPU · 32 GB · real screen". */
		spec: string;
		outdated: boolean;
		/** Whether the workspace allows it: for every project, this project only, or not yet (Connect). */
		allowed: "workspace" | "project" | null;
	}

	/** A remote run as the card shows it (`RemoteRun` on the wire). */
	export interface NeedsRun {
		id: string;
		runnerId: string | null;
		runnerName: string;
		command: string;
		state: "queued" | "running" | "passed" | "failed" | "cancelled" | "error";
		exitCode: number | null;
		error: string | null;
		probe: boolean;
		screenshots: string[];
		createdAt: string;
		finishedAt: string | null;
	}

	type Tone = "ok" | "warn" | "danger" | "info" | "neutral";

	export const RUN_STATE: Record<NeedsRun["state"], { label: string; tone: Tone }> = {
		queued: { label: "Packing", tone: "info" },
		running: { label: "Running", tone: "info" },
		passed: { label: "Passed", tone: "ok" },
		failed: { label: "Failed", tone: "danger" },
		cancelled: { label: "Cancelled", tone: "neutral" },
		error: { label: "Could not run", tone: "danger" },
	};

	export const RUNNER_STATE: Record<NeedsRunner["state"], { label: string; tone: Tone }> = {
		confirmed: { label: "Confirmed", tone: "ok" },
		reported: { label: "Reported", tone: "info" },
		"not-allowed": { label: "Fits, not allowed here yet", tone: "warn" },
		missing: { label: "Doesn't match", tone: "neutral" },
	};

	/** "2 min 10 s" between two times, or since `from` while it runs. */
	export function runDuration(from: string, to: string | null, now = Date.now()): string {
		const s = Math.max(0, Math.round(((to ? Date.parse(to) : now) - Date.parse(from)) / 1000));
		return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
	}
</script>

<script lang="ts">
	/*
	 * The Needs card (docs/runner.md → Remote runs): what a project needs from a machine and why, whether this box
	 * already has it, and otherwise the runners that fit (the organization's, official ones and the viewer's own).
	 * Connect on one allows it in the workspace (or for this project only) and picks it; on one already allowed, a
	 * probe (a screenshot of its screen) or Use this one. Runners that do not fit are named on one line, and Connect a
	 * machine sets up a new one. Under it, the project's latest remote runs with their log and screenshots.
	 */
	import RunnerRow, { type RunnerKind } from "../app/RunnerRow.svelte";
	import Card from "../resource/Card.svelte";
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";
	import Status from "../Status.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		label: string;
		why: string;
		/** The workspace's own runner meets the need. */
		metHere: boolean;
		runners: NeedsRunner[];
		chosenId: string | null;
		runs: NeedsRun[];
		/** False for viewers: the card says where things stand, without buttons. */
		canAct: boolean;
		loaded: boolean;
		busy: string | null;
		error: string | null;
		openRun: string | null;
		log: string[];
		/** Where a project file (a screenshot) is shown from. */
		fileUrl: (path: string) => string | null;
		/** Connect (allow and pick) or Use this one; null drops the pick. */
		onchoose: (runnerId: string | null, scope: "workspace" | "project") => void;
		/** Where Connect allows a runner. */
		scope: "workspace" | "project";
		onscope: (scope: "workspace" | "project") => void;
		/** Connect a machine: install Yard on another machine and connect it, allowed in this workspace. */
		onconnectmachine?: () => void;
		onprobe: (runnerId: string) => void;
		oncancel: (runId: string) => void;
		ontogglelog: (runId: string) => void;
	}

	let { label, why, metHere, runners, chosenId, runs, canAct, loaded, busy, error, openRun, log, fileUrl, onchoose, scope, onscope, onconnectmachine, onprobe, oncancel, ontogglelog }: Props = $props();

	const probeOn = (runnerId: string) => runs.find((r) => r.probe && r.runnerId === runnerId) ?? null;
	const commands = $derived(runs.filter((r) => !r.probe).slice(0, 5));
	const button = "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-(--r-2) border px-3 text-(length:--text-sm)/(--lh) font-medium transition-colors duration-150 disabled:opacity-60 max-sm:h-11";
	const link = "min-h-6 border-0 bg-transparent p-0 text-(length:--text-sm)/(--lh) text-(--text-2) underline underline-offset-2 hover:text-fg max-sm:min-h-11";
</script>

<Card layout="item" eyebrow="Needs a machine" title={label} description={why || undefined} class={metHere || chosenId ? "" : "border-line-strong"} data={{ "data-needs-card": "", "data-needs-met-here": metHere ? "" : undefined }}>
	{#if metHere}
		<span class="flex items-center gap-2 text-(length:--text-md)/(--lh) text-fg" role="status" data-needs-here><Icon name="circle-check" size={16} class="flex-none text-ok-text" />This box already has it: checks run here.</span>
	{:else if !loaded}
		<span class="flex items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)"><Spinner size={14} tone="current" />Looking for computers…</span>
	{:else}
		{@const fits = runners.filter((r) => r.state !== "missing")}
		{@const misfits = runners.filter((r) => r.state === "missing")}
		{#if fits.length}
			<div class="flex min-w-0 flex-col gap-1.5">
				<span class="text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">Fits</span>
				<ul class="m-0 flex list-none flex-col rounded-(--r-3) border border-line bg-(--panel) p-0.5" aria-label="Computers that fit this need">
					{#each fits as runner, i (runner.id)}
						{@const state = RUNNER_STATE[runner.state]}
						{@const probe = probeOn(runner.id)}
						{@const chosen = runner.id === chosenId}
						{@const shot = probe?.screenshots[0] ? fileUrl(probe.screenshots[0]) : null}
						<li class={cx("flex min-w-0 flex-col gap-1", i > 0 && "border-t border-line")} data-needs-runner={runner.name} data-needs-runner-state={runner.state} data-needs-chosen={chosen ? "" : undefined}>
							<RunnerRow variant="item" name={runner.name} kind={runner.kind} spec="{runner.platform.split(' · ')[0]} · {runner.spec}" online={runner.online} workspaces={0} note={chosen ? "picked" : runner.allowed === "project" ? "allowed for this project" : runner.allowed ? state.label.toLowerCase() : undefined} notice={runner.outdated ? "Too old for remote runs: update it first." : undefined}>
								{#snippet trailing()}
									{#if canAct && !runner.outdated && runner.state === "not-allowed"}
										<button type="button" class={cx(button, "border-accent bg-accent font-semibold text-accent-contrast hover:bg-accent-hover")} disabled={busy !== null} data-needs-connect onclick={() => onchoose(runner.id, scope)}>
											{#if busy === `choose:${runner.id}`}<Spinner size={12} tone="current" />{/if}Connect
										</button>
									{/if}
								{/snippet}
							</RunnerRow>
							{#if canAct && !runner.outdated && runner.state !== "not-allowed"}
								<!-- Allowed already: a probe first (a screenshot of its screen), or send the runs there. -->
								<div class="flex flex-wrap justify-end gap-1.5 px-3 pb-2">
									<button type="button" class={cx(button, "border-line-strong bg-(--panel) text-fg hover:bg-(--hover)")} disabled={!runner.online || busy !== null} data-needs-probe-button onclick={() => onprobe(runner.id)}>
										{#if busy === `probe:${runner.id}`}<Spinner size={12} tone="current" />{/if}Run probe
									</button>
									{#if !chosen}
										<button type="button" class={cx(button, "border-line-strong bg-(--panel) text-fg hover:bg-(--hover)")} disabled={busy !== null} data-needs-choose onclick={() => onchoose(runner.id, scope)}>
											{#if busy === `choose:${runner.id}`}<Spinner size={12} tone="current" />{/if}Use this one
										</button>
									{/if}
								</div>
							{/if}
							{#if probe}
								{@const ps = RUN_STATE[probe.state]}
								<div class="flex min-w-0 flex-col gap-1 px-3 pb-2" data-needs-probe={probe.state}>
									<span class="flex min-w-0 items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">Probe <Status label={ps.label} tone={ps.tone} variant="plain" />{#if probe.error}<span class="min-w-0 truncate">{probe.error}</span>{/if}</span>
									{#if shot}<img src={shot} alt="{runner.name}'s screen, from the probe" class="max-h-40 w-full rounded-(--r-2) border border-line object-contain" loading="lazy" />{/if}
								</div>
							{/if}
						</li>
					{/each}
				</ul>
				{#if canAct && fits.some((r) => r.state === "not-allowed")}
					<div class="flex flex-col gap-1 text-(length:--text-sm)/(--lh)" role="radiogroup" aria-label="Where Connect allows it" data-needs-scope={scope}>
						<label class="flex min-h-6 items-center gap-2"><input type="radio" name="needs-scope-{label}" class="accent-accent-text" checked={scope === "workspace"} onchange={() => onscope("workspace")} />Allow it in this workspace, for every project</label>
						<label class="flex min-h-6 items-center gap-2"><input type="radio" name="needs-scope-{label}" class="accent-accent-text" checked={scope === "project"} onchange={() => onscope("project")} />Only for this project</label>
					</div>
				{/if}
			</div>
		{:else}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-needs-none>No computer you can use fits yet. Install Yard on a machine that has it and connect it.</p>
		{/if}
		{#if misfits.length}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-needs-misfits>Doesn't fit: {misfits.map((r) => `${r.name} (${r.missing.join(", ") || "does not match"})`).join("; ")}</p>
		{/if}
	{/if}
	{#if !metHere && canAct && onconnectmachine}
		<div class="flex flex-wrap items-center gap-2 rounded-(--r-2) bg-bg-subtle px-3 py-2" data-needs-connect-machine>
			<span class="min-w-0 flex-1 text-(length:--text-sm)/(--lh) text-(--text-2)">Another machine with what this needs? Install Yard on it and connect it.</span>
			<button type="button" class={cx(button, "border-line-strong bg-(--panel) text-fg hover:bg-(--hover)")} onclick={onconnectmachine}><Icon name="plus" size={14} />Connect a machine</button>
		</div>
	{/if}
	{#if error}<span class="text-(length:--text-sm)/(--lh) text-danger-text" role="alert" data-needs-error>{error}</span>{/if}
	{#if commands.length}
		<div class="flex min-w-0 flex-col gap-1" data-remote-runs>
			<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Remote runs</span>
			{#each commands as run (run.id)}
				{@const rs = RUN_STATE[run.state]}
				{@const live = run.state === "queued" || run.state === "running"}
				<div class="flex min-w-0 flex-col gap-1 rounded-(--r-2) border border-line px-2 py-1.5" data-remote-run={run.id} data-remote-run-state={run.state}>
					<div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
						<Status label={rs.label} tone={rs.tone} variant="icon" spin={live} />
						<code class="min-w-0 flex-1 truncate font-mono text-(length:--text-sm)/(--lh) text-fg" title={run.command}>{run.command}</code>
						<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{run.runnerName} · {runDuration(run.createdAt, run.finishedAt)}{run.exitCode !== null ? ` · exit ${run.exitCode}` : ""}</span>
						<button type="button" class={link} aria-expanded={openRun === run.id} onclick={() => ontogglelog(run.id)}>{openRun === run.id ? "Hide log" : "Log"}</button>
						{#if live && canAct}<button type="button" class={link} disabled={busy !== null} onclick={() => oncancel(run.id)}>Cancel</button>{/if}
					</div>
					{#if run.error}<span class="text-(length:--text-sm)/(--lh) text-danger-text">{run.error}</span>{/if}
					{#if openRun === run.id}
						<pre class="m-0 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-(--r-2) bg-bg-subtle p-2 font-mono text-(length:--text-sm)/(--lh) text-fg" data-remote-run-log>{log.length ? log.join("\n") : "No output yet."}</pre>
					{/if}
					{#if run.screenshots.length}
						<div class="flex flex-wrap gap-1.5" data-remote-run-shots>
							{#each run.screenshots.slice(0, 4) as path (path)}
								{@const src = fileUrl(path)}
								{#if src}<a href={src} target="_blank" rel="noreferrer" class="block"><img {src} alt={path.split("/").at(-1)} class="h-16 rounded-(--r-2) border border-line object-cover" loading="lazy" /></a>{/if}
							{/each}
						</div>
					{/if}
				</div>
			{/each}
		</div>
	{/if}
</Card>
