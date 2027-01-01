<!--
	The Apps page's runner tiles (A68): Pane's `.p-runners`. Each runner with where it is, what it hosts, and its CPU
	(or its disk once that is nearly full); an offline one says so and offers Wake. Picking a tile narrows the list
	to its apps. Stateless: the page passes `HostedAppsState`'s runners and counts.
-->
<script lang="ts">
	import type { RunnerTile } from "@yard/shared/contract";
	import { Icon } from "@yard/shared/ui";
	import { runnerGauge, runnerLine } from "./hosted.ts";

	interface Props {
		runners: readonly RunnerTile[];
		selected?: string | null;
		/** How many of a runner's apps crash and how many wait for it. */
		counts?: (runner: string) => { crashing: number; waiting: number };
		onpick?: (runner: string) => void;
		onwake?: (runner: RunnerTile) => void;
	}

	let { runners, selected = null, counts = () => ({ crashing: 0, waiting: 0 }), onpick, onwake }: Props = $props();
</script>

{#if runners.length}
	<div class="p-runners" role="group" aria-label="Runners" data-runner-tiles>
		{#each runners as runner (runner.id)}
			{@const n = counts(runner.id)}
			{@const gauge = runnerGauge(runner)}
			<div
				class="p-runner"
				class:is-selected={selected === runner.id}
				class:is-off={!runner.online}
				role="button"
				tabindex="0"
				aria-pressed={selected === runner.id}
				onclick={() => onpick?.(runner.id)}
				onkeydown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onpick?.(runner.id))}
				data-runner={runner.id}
			>
				{#if !runner.online}
					<Icon name="cpu" size="md" />
				{:else if runner.where === "local"}
					<Icon name="laptop" size="md" />
				{:else}
					<Icon name="server" size="md" />
				{/if}
				<div class="p-machine-name">
					<span>{runner.name}{#if runner.online}<span class="p-status" class:ok={!n.crashing && !gauge?.warn} class:warning={n.crashing > 0 || gauge?.warn}></span>{/if}</span>
					<span>{runnerLine(runner, n.crashing, n.waiting)}</span>
				</div>
				{#if !runner.online}
					{#if onwake}
						<button type="button" class="p-btn sm ghost" onclick={(e) => (e.stopPropagation(), onwake(runner))}>Wake</button>
					{/if}
				{:else if gauge}
					<div class="p-gauge">
						<span>{gauge.label} <b>{Math.round(gauge.value)}%</b></span>
						<div class="p-progress" class:warning={gauge.warn} style="--v:{Math.round(gauge.value)}%"><span></span></div>
					</div>
				{/if}
			</div>
		{/each}
	</div>
{/if}

<style>
	/* A phone: one tile a row and a narrower gauge, so the machine's name and line stay readable. */
	@media (max-width: 639px) {
		.p-runners {
			grid-template-columns: minmax(0, 1fr);
		}
		.p-runner {
			grid-template-columns: 16px minmax(0, 1fr) 88px;
			height: auto;
			min-height: 50px;
			padding-block: 6px;
		}
		.p-machine-name > :first-child {
			overflow: visible;
		}
	}
</style>
