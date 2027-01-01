<script lang="ts">
	/**
	 * Run: projects run on this computer (`yard run`) and playtests, each with Stop and Open in browser, and the
	 * projects here to start one from. ⌘R runs the last one again (App.svelte).
	 */
	import { timeAgo } from "@yard/shared";
	import { Button, EmptyState, PageHeader, Status } from "@yard/shared/ui";
	import type { LocalRun } from "../desktop.svelte.ts";

	interface Props {
		runs: LocalRun[];
		projects: { id: string; name: string }[];
		/** No runner here (or it is offline): nothing can start. */
		offline: boolean;
		onrun: (workspace: string, kind: "run" | "playtest") => void;
		onstop: (id: string) => void;
		onopen: (url: string) => void;
	}
	let { runs, projects, offline, onrun, onstop, onopen }: Props = $props();

	const name = (id: string) => projects.find((p) => p.id === id)?.name ?? id;
	const TONE = { starting: "info", running: "ok", stopped: "neutral", failed: "danger" } as const;
	const LABEL = { starting: "Starting", running: "Running", stopped: "Stopped", failed: "Failed" } as const;
	const live = $derived(runs.filter((r) => r.state === "starting" || r.state === "running"));
	const done = $derived(runs.filter((r) => r.state === "stopped" || r.state === "failed").slice(0, 10));
</script>

<section class="flex flex-col gap-6" data-screen="run">
	<PageHeader title="Run" description="Projects running on this computer, and playtests. They keep running while the window is closed." />

	<section class="p-setgroup">
		<div class="p-setgroup-head"><h2>Running here</h2></div>
		<div class="p-setgroup-body">
			{#each live as r (r.id)}
				<div class="p-setting" data-run={r.id}>
					<div class="p-setting-text">
						<span class="p-setting-label">{name(r.workspace)} <span class="p-c3">· {r.kind === "playtest" ? "Playtest" : "Run"}</span></span>
						<span class="p-setting-desc">{r.url ?? "Waiting for an address…"} · started {timeAgo(r.startedAt)}</span>
					</div>
					<div class="p-setting-ctl p-hstack">
						<Status label={LABEL[r.state]} tone={TONE[r.state]} spin={r.state === "starting"} />
						<Button size="sm" icon="external-link" disabled={!r.url} title={r.url ? undefined : "Not serving yet"} onclick={() => r.url && onopen(r.url)}>Open in browser</Button>
						<Button size="sm" variant="danger-ghost" icon="square" onclick={() => onstop(r.id)}>Stop</Button>
					</div>
				</div>
			{:else}
				<EmptyState title="Nothing runs here" icon="play">{offline ? "Start Yard on this computer first (Overview)." : "Run a project below, or press ⌘R to run the last one."}</EmptyState>
			{/each}
		</div>
	</section>

	<section class="p-setgroup">
		<div class="p-setgroup-head"><h2>Projects on this machine</h2></div>
		<div class="p-setgroup-body">
			{#each projects as p (p.id)}
				<div class="p-setting">
					<div class="p-setting-text"><span class="p-setting-label">{p.name}</span></div>
					<div class="p-setting-ctl p-hstack">
						<Button size="sm" icon="play" disabled={offline} onclick={() => onrun(p.id, "run")}>Run locally</Button>
						<Button size="sm" variant="ghost" icon="gamepad-2" disabled={offline} onclick={() => onrun(p.id, "playtest")}>Playtest</Button>
					</div>
				</div>
			{:else}
				<p class="m-0 p-c3 p-sm">No projects run on this computer yet.</p>
			{/each}
		</div>
	</section>

	{#if done.length}
		<section class="p-setgroup">
			<div class="p-setgroup-head"><h2>Earlier</h2></div>
			<div class="p-setgroup-body">
				{#each done as r (r.id)}
					<div class="p-setting">
						<div class="p-setting-text">
							<span class="p-setting-label">{name(r.workspace)} <span class="p-c3">· {r.kind === "playtest" ? "Playtest" : "Run"}</span></span>
							<span class="p-setting-desc">{r.note ?? `started ${timeAgo(r.startedAt)}`}</span>
						</div>
						<div class="p-setting-ctl p-hstack">
							<Status label={LABEL[r.state]} tone={TONE[r.state]} />
							<Button size="sm" variant="ghost" icon="rotate-ccw" disabled={offline} onclick={() => onrun(r.workspace, r.kind)}>Again</Button>
						</div>
					</div>
				{/each}
			</div>
		</section>
	{/if}
</section>
