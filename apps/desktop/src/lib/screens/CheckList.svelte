<script lang="ts">
	import { Button, Status, type StatusTone } from "@yard/shared/ui";
	import type { CheckResult, Task } from "@yard/shared/desktop";

	interface Props {
		checks: CheckResult[];
		task: Task | null;
		/** The person agreed to install it: pressing the button is that consent. */
		oninstall: (dep: string) => void;
	}
	let { checks, task, oninstall }: Props = $props();

	const STATE: Record<CheckResult["state"], { label: string; tone: StatusTone; mark: string }> = {
		ready: { label: "Ready", tone: "ok", mark: "✓" },
		warn: { label: "Works, slowly", tone: "warn", mark: "!" },
		missing: { label: "Missing", tone: "neutral", mark: "·" },
		failed: { label: "Needs you", tone: "danger", mark: "!" },
		skipped: { label: "Not needed", tone: "neutral", mark: "–" },
	};
	const INSTALL_LABEL: Record<string, string> = { docker: "Install Docker Desktop", git: "Install Git", python: "Install Python", wsl: "Install WSL" };

	/** The install running for this check, with its progress, if any. */
	function running(c: CheckResult): { label: string; percent: number | null } | null {
		if (!task?.running || !c.install || task.kind !== "install" || !task.label.includes(c.install)) return null;
		const step = [...task.events].reverse().find((e) => e.type === "install" && e.state === "running");
		const progress = [...task.events].reverse().find((e) => e.type === "progress");
		const percent = progress && progress.type === "progress" && progress.total ? Math.round((progress.done / progress.total) * 100) : null;
		return { label: step && step.type === "install" ? step.label : "Installing", percent };
	}
</script>

<ul class="m-0 list-none rounded-xl border border-line bg-(--panel) p-0" data-checks>
	{#each checks as c (c.id)}
		{@const r = running(c)}
		<li class="grid grid-cols-[28px_1fr_auto] items-start gap-3 border-t border-line px-4 py-3 first:border-t-0" data-check={c.id} data-check-state={c.state}>
			<span aria-hidden="true" class="mt-0.5 grid size-6 place-items-center rounded-full text-(length:--text-sm)/(--lh) font-bold {c.state === 'ready' ? 'bg-ok-bg text-ok-text' : c.state === 'failed' ? 'bg-danger-bg text-danger-text' : r ? 'bg-info-bg text-info-text' : 'bg-(--hover) text-(--text-2)'}">{r ? "↓" : STATE[c.state].mark}</span>
			<div class="min-w-0">
				<p class="m-0 font-semibold">{c.title}</p>
				<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{r ? `${r.label}…` : c.detail}</p>
				{#if r}
					<div class="mt-2 h-1.5 overflow-hidden rounded bg-(--hover)" role="progressbar" aria-label={r.label} aria-valuenow={r.percent ?? undefined}>
						<div class="h-full bg-info {r.percent === null ? 'w-1/3 animate-pulse' : ''}" style={r.percent === null ? "" : `width:${r.percent}%`}></div>
					</div>
				{:else if c.error && c.state !== "ready"}
					<p class="m-0 mt-1 text-(length:--text-sm)/(--lh) text-(--text-2)">
						{c.error.explain}
						<a class="font-semibold text-accent-text underline" href={c.error.guide} target="_blank" rel="noreferrer">Guide ({c.error.code})</a>
					</p>
				{/if}
			</div>
			<div class="flex items-center gap-2">
				{#if c.install && !r && c.state !== "ready"}
					<Button size="sm" disabled={!!task?.running} onclick={() => oninstall(c.install!)}>{INSTALL_LABEL[c.install]}</Button>
				{:else}
					<Status label={r ? "Installing" : STATE[c.state].label} tone={r ? "info" : STATE[c.state].tone} spin={!!r} />
				{/if}
			</div>
		</li>
	{/each}
</ul>
