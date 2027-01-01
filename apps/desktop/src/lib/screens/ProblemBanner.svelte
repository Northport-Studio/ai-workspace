<script lang="ts">
	import type { RunnerErrorReport } from "@yard/shared";
	import { Button } from "@yard/shared/ui";

	interface Props {
		problem: RunnerErrorReport;
		busy: boolean;
		onfix: (fix: string) => void;
	}
	let { problem, busy, onfix }: Props = $props();

	const FIX_LABEL: Record<string, string> = {
		"install-docker": "Install Docker Desktop",
		"start-docker": "Start Docker Desktop",
		"install-git": "Install Git",
		"install-python": "Install Python",
		"wsl-update": "Fix it for me",
		"restart-runner": "Restart Yard",
		"sign-in": "Connect again",
		"rebuild-image": "Try again",
		update: "Check for updates",
		"update-runner": "Update Yard here",
	};
</script>

<section class="flex items-start gap-4 rounded-xl border border-danger/30 bg-danger-bg p-4" role="alert" data-problem={problem.code}>
	<span aria-hidden="true" class="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-(--panel) font-bold text-danger-text">!</span>
	<div class="min-w-0 flex-1">
		<h2 class="m-0 text-(length:--text-md)/(--lh) font-semibold">{problem.title}</h2>
		<p class="m-0 mt-1 text-(length:--text-sm)/(--lh)">{problem.explain}</p>
		<p class="m-0 mt-2 text-(length:--text-sm)/(--lh) text-(--text-2)">
			<span class="font-mono">Error {problem.code}</span>
			{#if problem.detail}<span class="font-mono"> · {problem.detail}</span>{/if}
			· <a class="font-semibold text-accent-text underline" href={problem.guide} target="_blank" rel="noreferrer">Open the guide</a>
		</p>
	</div>
	{#if problem.fix}
		<Button variant="primary" loading={busy} disabled={busy} onclick={() => onfix(problem.fix!)}>{FIX_LABEL[problem.fix] ?? "Fix it"}</Button>
	{/if}
</section>
