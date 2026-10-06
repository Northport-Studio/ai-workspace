<script lang="ts">
	import Avatar from "../Avatar.svelte";
	import { cx } from "../cx.ts";
	import Pill from "../Pill.svelte";
	import Spinner from "../Spinner.svelte";

	interface Props {
		href: string;
		title: string;
		/** Runner name. */
		runner: string;
		/** Offline runners make the workspace read-only. */
		runnerOnline: boolean;
		/** How close the workspace is to a limit (its runner's machine, or its own CPU and memory): `busy` instead of `online` when not normal. */
		runnerLoad?: "normal" | "high" | "critical" | null;
		blocks: number;
		repos: number;
		containers: number;
		agentWorking: boolean;
		/** Relative time text, e.g. `Edited 2m ago`. While it is being set up or after that failed: what is happening. */
		updated: string;
		/** `provisioning`: the runner is still setting it up. `error`: that failed. */
		state?: "ready" | "provisioning" | "error";
		/** The workspace's logo; without one its initials show. */
		logo?: string | null;
		/** Seed for the initials' colour (the workspace id). */
		seed?: string;
	}

	let { href, title, runner, runnerOnline, runnerLoad = null, blocks, repos, containers, agentWorking, updated, state = "ready", logo = null, seed }: Props = $props();

	const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
	const containerText = $derived(containers > 0 ? plural(containers, "project") + (agentWorking ? " · agent working" : "") : "no projects");
</script>

<a
	{href}
	class={cx(
		"flex flex-col gap-[12px] rounded-[14px] border bg-surface-2 p-[18px] text-fg transition-colors duration-100 hover:border-accent/45",
		state === "error" ? "border-red-tint/30" : "border-line",
		!runnerOnline && state === "ready" && "opacity-75",
	)}
>
	<span class="flex items-center gap-[8px]">
		<Avatar name={title} {seed} src={logo} size={24} square />
		<span class="min-w-0 flex-1 truncate text-[15.5px] font-semibold" {title}>{title}</span>
		{#if state === "provisioning"}
			<Pill tone="accent">setting up</Pill>
		{:else if state === "error"}
			<Pill tone="red">setup failed</Pill>
		{:else if runnerOnline && runnerLoad && runnerLoad !== "normal"}
			<span class="contents" title="Under high load" data-card-load={runnerLoad}><Pill tone="amber">busy</Pill></span>
		{:else}
			<Pill tone={runnerOnline ? "green" : "amber"}>{runnerOnline ? "online" : "read-only"}</Pill>
		{/if}
	</span>
	<span class="truncate font-mono text-[11.5px] text-fg-4">runner · {runner}</span>
	<span class="flex flex-wrap gap-x-[14px] gap-y-[2px] text-[12.5px] text-fg-3">
		<span>{plural(blocks, "block")}</span>
		<span>{plural(repos, "repo")}</span>
		<span class={agentWorking && containers > 0 ? "text-accent-text" : ""}>{containerText}</span>
	</span>
	{#if state === "provisioning"}
		<span class="flex items-center gap-[7px] text-[11.5px] text-accent-text" role="status"><Spinner size={10} /><span class="min-w-0 truncate">{updated}</span></span>
	{:else if state === "error"}
		<span class="line-clamp-2 break-words text-[11.5px] text-red-text" role="alert">{updated}</span>
	{:else}
		<span class="text-[11.5px] text-fg-5">{updated}</span>
	{/if}
</a>
