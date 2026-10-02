<script lang="ts">
	import { cx } from "../cx.ts";
	import Pill from "../Pill.svelte";

	interface Props {
		href: string;
		title: string;
		/** Runner name. */
		runner: string;
		/** Offline runners make the workspace read-only. */
		runnerOnline: boolean;
		blocks: number;
		repos: number;
		containers: number;
		agentWorking: boolean;
		/** Relative time text, e.g. `Edited 2m ago`. */
		updated: string;
	}

	let { href, title, runner, runnerOnline, blocks, repos, containers, agentWorking, updated }: Props = $props();

	const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
	const containerText = $derived(containers > 0 ? plural(containers, "container") + (agentWorking ? " · agent working" : "") : "no containers");
</script>

<a
	{href}
	class={cx(
		"flex flex-col gap-[12px] rounded-[14px] border border-line bg-surface-2 p-[18px] text-fg transition-colors duration-100 hover:border-accent/45",
		!runnerOnline && "opacity-75",
	)}
>
	<span class="flex items-center gap-[8px]">
		<span class="min-w-0 flex-1 truncate text-[15.5px] font-semibold" {title}>{title}</span>
		<Pill tone={runnerOnline ? "green" : "amber"}>{runnerOnline ? "online" : "read-only"}</Pill>
	</span>
	<span class="truncate font-mono text-[11.5px] text-fg-4">runner · {runner}</span>
	<span class="flex flex-wrap gap-x-[14px] gap-y-[2px] text-[12.5px] text-fg-3">
		<span>{plural(blocks, "block")}</span>
		<span>{plural(repos, "repo")}</span>
		<span class={agentWorking && containers > 0 ? "text-accent-text" : ""}>{containerText}</span>
	</span>
	<span class="text-[11.5px] text-fg-5">{updated}</span>
</a>
