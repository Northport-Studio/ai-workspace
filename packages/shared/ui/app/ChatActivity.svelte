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
		/** Address of the picture the step read: shown under its result. */
		image?: string;
		/** The call as the agent sent it, and what came back: when there is either, the row opens to show them. */
		input?: string;
		output?: string;
		/** False when the call failed: its output is an error. */
		ok?: boolean;
		/** Pressing the step opens something of its own (a subagent's thread, through `onopen`) instead of its input and output. */
		opens?: boolean;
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
		/** A step marked `opens` was pressed. */
		onopen?: (id: string) => void;
	}

	let { steps, running, open, summary, ontoggle, onopen }: Props = $props();

	const ICONS: Record<ActivityKind, IconName> = { read: "file", edit: "note", run: "terminal", search: "search", other: "dots" };
	const PRE = "m-0 max-h-[240px] min-w-0 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded-[6px] border border-line bg-surface-2 px-[8px] py-[6px] text-[11px] text-fg-3";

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
				<li class="min-w-0 font-mono text-[11px] text-fg-4">
					{#if step.opens && onopen}
						<button type="button" class="group/row flex w-full min-w-0 cursor-pointer items-center gap-[7px] rounded-[5px] border-none bg-transparent p-0 text-left font-mono text-[11px] leading-[16px] transition-colors duration-100 hover:bg-white/4" title="Open its thread" data-step-opens={step.id} onclick={() => onopen(step.id)}>
							<Icon name={ICONS[step.kind]} size={12} class={iconClass} />
							<span class="min-w-0 flex-1 truncate text-fg-3 underline decoration-line-3 underline-offset-2 group-hover/row:text-fg-2">{step.label}</span>
							<Icon name="chevron-right" size={11} class="flex-none text-fg-5" />
						</button>
					{:else if step.input || step.output || step.image}
						<!-- A native disclosure: the row opens to what the agent sent and got back, with no state of its own here.
						     Closed it is one truncated line; hovering swaps the kind icon for a chevron, and open the line wraps in full. -->
						<details class="group/step min-w-0">
							<summary class="group/row flex min-w-0 cursor-pointer list-none items-start gap-[7px] rounded-[5px] leading-[16px] transition-colors duration-100 hover:bg-white/4 [&::-webkit-details-marker]:hidden">
								<span class="relative flex h-[16px] w-[12px] flex-none items-center justify-center">
									<Icon name={ICONS[step.kind]} size={12} class={cx(iconClass, "group-hover/row:opacity-0 group-open/step:opacity-0")} />
									<Icon
										name="chevron-right"
										size={12}
										class="absolute flex-none text-fg-4 opacity-0 transition-transform duration-100 group-hover/row:opacity-100 group-open/step:rotate-90 group-open/step:opacity-100"
									/>
								</span>
								<span class="min-w-0 flex-1 truncate group-open/step:whitespace-pre-wrap group-open/step:[overflow-wrap:anywhere]" title={step.detail}>
									<span class="text-fg-3">{step.label}</span>
									{#if step.detail}<span class="ml-[7px] text-fg-5">{step.detail}</span>{/if}
								</span>
							</summary>
							<div class="mt-[4px] mb-[6px] ml-[19px] flex min-w-0 flex-col gap-[4px]">
								{#if step.href}
									<a href={step.href} data-file-link class="self-start text-fg-3 underline decoration-line-3 underline-offset-2 [overflow-wrap:anywhere] transition-colors duration-100 hover:text-accent-link-hover hover:decoration-current">Open {step.detail}</a>
								{/if}
								{#if step.input}
									<span class="text-[10px] text-fg-5">Input</span>
									<pre class={PRE}>{step.input}</pre>
								{/if}
								{#if step.output}
									<span class="text-[10px] text-fg-5">{step.ok === false ? "Error" : "Result"}</span>
									<pre class={PRE}>{step.output}</pre>
								{/if}
								{#if step.image}
									<!-- A picture the agent looked at: shown as it is now, read from the chat's own directory. -->
									<a href={step.href ?? step.image} data-file-link={step.href ? "" : undefined} target={step.href ? undefined : "_blank"} rel="noopener" class="self-start" data-step-image>
										<img src={step.image} alt={step.detail ?? step.label} loading="lazy" class="block max-h-[240px] max-w-full rounded-[6px] border border-line bg-surface-2 object-contain" />
									</a>
								{/if}
							</div>
						</details>
					{:else}
						<div class="flex min-w-0 items-center gap-[7px]">
							<Icon name={ICONS[step.kind]} size={12} class={iconClass} />
							{#if step.href}
								<a href={step.href} data-file-link class="min-w-0 shrink truncate text-fg-3 underline decoration-line-3 underline-offset-2 transition-colors duration-100 hover:text-accent-link-hover hover:decoration-current">{step.label}</a>
							{:else}
								<span class="min-w-0 shrink truncate text-fg-3">{step.label}</span>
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
