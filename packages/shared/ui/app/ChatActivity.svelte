<script lang="ts" module>
	export type ActivityKind = "read" | "edit" | "run" | "search" | "other";

	export interface ActivityStep {
		id: string;
		kind: ActivityKind;
		/** Short description, e.g. `Read spec.md`. */
		label: string;
		/** Secondary text: a path, a command, a line range. */
		detail?: string;
		/** Where the file the step is about opens: makes the label a link. */
		href?: string;
		/** The call as the agent sent it, and what came back: when there is either, the row opens to show them. */
		input?: string;
		output?: string;
		/** False when the call failed: its output is an error. */
		ok?: boolean;
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";
	import Spinner from "../Spinner.svelte";

	interface Props {
		steps: ActivityStep[];
		running: boolean;
		open: boolean;
		/** Header text; defaults to the latest step while running. */
		summary?: string;
		ontoggle: () => void;
	}

	let { steps, running, open, summary, ontoggle }: Props = $props();

	const ICONS: Record<ActivityKind, IconName> = { read: "file", edit: "note", run: "terminal", search: "search", other: "dots" };
	const PRE = "m-0 max-h-[240px] overflow-auto whitespace-pre-wrap break-words rounded-[6px] border border-line bg-surface-2 px-[8px] py-[6px] text-[11px] text-fg-3";

	const headline = $derived(summary ?? (running ? (steps[steps.length - 1]?.label ?? "Working…") : "Worked on this"));
	const count = $derived(`${steps.length} ${steps.length === 1 ? "step" : "steps"}`);
</script>

<div class="flex flex-col gap-[4px]">
	<button
		type="button"
		onclick={ontoggle}
		aria-expanded={open}
		class="flex w-full items-center gap-[8px] rounded-[7px] border-none bg-transparent px-[6px] py-[4px] text-left text-[12px] text-fg-3 transition-colors duration-100 hover:bg-white/4 hover:text-fg-2"
	>
		{#if running}
			<Spinner size={10} />
		{:else}
			<span class="w-[10px] flex-none text-center text-[11px] leading-none text-green">✓</span>
		{/if}
		<span class="min-w-0 flex-1 truncate">{headline}</span>
		<span class="flex-none font-mono text-[10.5px] text-fg-5">{count}</span>
		<span class={cx("flex-none text-[10px] text-fg-5 transition-transform duration-100", !open && "-rotate-90")} aria-hidden="true">▾</span>
	</button>
	{#if open}
		<ul class="m-0 flex list-none flex-col gap-[3px] border-l border-line py-[2px] pl-[10px] ml-[10px]">
			{#each steps as step, i (step.id)}
				{@const iconClass = cx("flex-none", running && i === steps.length - 1 ? "text-accent-text" : "text-fg-5")}
				<li class="font-mono text-[11px] text-fg-4">
					{#if step.input || step.output}
						<!-- A native disclosure: the row opens to what the agent sent and got back, with no state of its own here. -->
						<details class="group">
							<summary class="flex cursor-pointer list-none items-center gap-[7px] rounded-[5px] transition-colors duration-100 hover:bg-white/4 [&::-webkit-details-marker]:hidden">
								<Icon name={ICONS[step.kind]} size={12} class={iconClass} />
								<span class="flex-none text-fg-3">{step.label}</span>
								{#if step.detail}<span class="min-w-0 truncate text-fg-5" title={step.detail}>{step.detail}</span>{/if}
								<span class="ml-auto flex-none -rotate-90 text-[10px] text-fg-5 transition-transform duration-100 group-open:rotate-0" aria-hidden="true">▾</span>
							</summary>
							<div class="mt-[4px] mb-[6px] flex flex-col gap-[4px]">
								{#if step.href}
									<a href={step.href} data-file-link class="self-start text-fg-3 underline decoration-line-3 underline-offset-2 transition-colors duration-100 hover:text-accent-link-hover hover:decoration-current">Open {step.detail}</a>
								{/if}
								{#if step.input}
									<span class="text-[10px] text-fg-5">Input</span>
									<pre class={PRE}>{step.input}</pre>
								{/if}
								{#if step.output}
									<span class="text-[10px] text-fg-5">{step.ok === false ? "Error" : "Result"}</span>
									<pre class={PRE}>{step.output}</pre>
								{/if}
							</div>
						</details>
					{:else}
						<div class="flex items-center gap-[7px]">
							<Icon name={ICONS[step.kind]} size={12} class={iconClass} />
							{#if step.href}
								<a href={step.href} data-file-link class="flex-none text-fg-3 underline decoration-line-3 underline-offset-2 transition-colors duration-100 hover:text-accent-link-hover hover:decoration-current">{step.label}</a>
							{:else}
								<span class="flex-none text-fg-3">{step.label}</span>
							{/if}
							{#if step.detail}<span class="min-w-0 truncate text-fg-5" title={step.detail}>{step.detail}</span>{/if}
						</div>
					{/if}
				</li>
			{/each}
			{#if steps.length === 0}
				<li class="font-mono text-[11px] text-fg-5">No steps yet.</li>
			{/if}
		</ul>
	{/if}
</div>
