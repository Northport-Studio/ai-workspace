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
		/** The folder a command ran in (its leading `cd …`), shown as a tag after the command instead of in front of it. */
		folder?: { name: string; path: string };
		/** The commands of one call, in order (`a && b`): listed when the row opens. */
		commands?: string[];
		/** The whole command line as the agent sent it: shown as "Ran as" under the commands, in place of the raw input. */
		command?: string;
		/** What a message the agent sent says (to another agent, to a project): shown in place of the raw input. */
		message?: string;
		/** The thread the step is about (the agent a message went to): "Open its thread" calls `onopen` with it. */
		thread?: string;
		/** An edit that asked questions in a doc (```question fences): how many. It reads "Asked in the doc · <section> · N". */
		asked?: number;
		/** What an edit replaced, per file: shown as removed and added lines in place of the raw input. */
		changes?: { file: string; old: string; new: string }[];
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
		/** The lines the steps added and removed (`+212 −40`), when known. */
		lines?: { added: number; removed: number } | null;
	}

	let { steps, running, open, summary, ontoggle, onopen, lines = null }: Props = $props();

	const ICONS: Record<ActivityKind, IconName> = { read: "file", edit: "note", run: "terminal", search: "search", other: "dots" };
	/** A step's icon: its kind's, or a question mark for an edit that asked in a doc. */
	const iconOf = (step: ActivityStep): IconName => (step.asked ? "help" : ICONS[step.kind]);
	const PRE = "m-0 max-h-[240px] min-w-0 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded-(--r-2) border border-line bg-(--panel) px-2 py-1.5 font-mono text-(length:--text-sm)/(--lh) text-(--text-2)";

	const headline = $derived(summary ?? (running ? (steps[steps.length - 1]?.label ?? "Working…") : "Worked on this"));
	const count = $derived(`${steps.length} ${steps.length === 1 ? "step" : "steps"}`);
</script>

{#snippet folder(at: { name: string; path: string })}
	<span class="ml-2 inline-flex h-5 flex-none items-center gap-1 rounded-(--r-2) bg-(--hover) px-1.5 align-middle font-sans text-(length:--text-sm)/(--lh) text-(--text-2)" title="Ran in {at.path}" data-step-folder>
		<Icon name="folder" size={14} class="flex-none" />{at.name}
	</span>
{/snippet}

<div class="flex flex-col gap-[4px]">
	<button
		type="button"
		onclick={ontoggle}
		aria-expanded={open}
		title={count}
		class="flex min-h-8 w-full min-w-0 items-center gap-2 rounded-(--r-2) border border-line bg-bg-subtle px-3 py-1 text-left text-(length:--text-sm)/(--lh) text-(--text-2) transition-colors duration-150 hover:bg-(--hover) hover:text-fg"
		data-activity-steps={steps.length}
	>
		{#if running}
			<Spinner size={14} />
		{:else}
			<Icon name="square-terminal" size={16} class="flex-none" />
		{/if}
		<span class="min-w-0 flex-1 truncate">{headline}</span>
		{#if lines && (lines.added || lines.removed)}
			<span class="flex-none font-mono text-(length:--text-sm)/(--lh)" data-activity-lines><span class="text-ok-text">+{lines.added}</span> <span class="text-danger-text">−{lines.removed}</span></span>
		{/if}
		<Icon name={open ? "chevron-up" : "chevron-down"} size={16} class="flex-none text-(--text-2)" />
	</button>
	{#if open}
		<ul class="m-0 ml-2.5 flex list-none flex-col gap-1 border-l border-line py-0.5 pl-2.5">
			{#each steps as step, i (step.id)}
				{@const iconClass = cx("flex-none", running && i === steps.length - 1 ? "text-info-text" : "text-(--text-2)")}
				<li class="min-w-0 text-(length:--text-sm)/(--lh) text-(--text-2)">
					{#if step.opens && onopen}
						<button type="button" class="group/row flex min-h-6 w-full min-w-0 cursor-pointer items-center gap-2 rounded-(--r-2) border-none bg-transparent p-0 text-left text-(length:--text-sm)/(--lh) transition-colors duration-150 hover:bg-(--hover)" title="Open its thread" data-step-opens={step.id} onclick={() => onopen(step.id)}>
							<Icon name={iconOf(step)} size={14} class={iconClass} />
							<span class="min-w-0 flex-1 truncate text-(--text-2) underline decoration-line-strong underline-offset-2 group-hover/row:text-fg">{step.label}</span>
							<Icon name="chevron-right" size={14} class="flex-none text-(--text-2)" />
						</button>
					{:else if step.input || step.output || step.image || step.command || step.message}
						<!-- A native disclosure: the row opens to what the agent sent and got back, with no state of its own here.
						     Closed it is one truncated line; hovering swaps the kind icon for a chevron, and open the line wraps in full. -->
						<details class="group/step min-w-0">
							<summary class="group/row flex min-h-6 min-w-0 cursor-pointer list-none items-start gap-2 rounded-(--r-2) transition-colors duration-150 hover:bg-(--hover) [&::-webkit-details-marker]:hidden">
								<span class="relative flex h-5 w-3.5 flex-none items-center justify-center">
									<Icon name={iconOf(step)} size={14} class={cx(iconClass, "group-hover/row:opacity-0 group-open/step:opacity-0")} />
									<Icon
										name="chevron-right"
										size={14}
										class="absolute flex-none text-(--text-2) opacity-0 transition-transform duration-100 group-hover/row:opacity-100 group-open/step:rotate-90 group-open/step:opacity-100"
									/>
								</span>
								<span class="min-w-0 flex-1 truncate group-open/step:whitespace-pre-wrap group-open/step:[overflow-wrap:anywhere]" title={step.detail}>
									<span class={step.asked ? "text-fg" : "text-(--text-2)"} data-step-asked={step.asked}>{step.label}</span>
									{#if step.detail}<span class="ml-2 font-mono text-(--text-2)">{step.detail}</span>{/if}
									{#if step.folder}{@render folder(step.folder)}{/if}
								</span>
							</summary>
							<div class="mb-1.5 ml-[22px] mt-1 flex min-w-0 flex-col gap-1">
								{#if step.href}
									<a href={step.href} data-file-link class="self-start text-(--text-2) underline decoration-line-strong underline-offset-2 [overflow-wrap:anywhere] transition-colors duration-100 hover:underline hover:decoration-current">Open {step.detail}</a>
								{/if}
								{#if step.commands && (step.commands.length > 1 || step.folder)}
									<ol class="m-0 flex list-none flex-col gap-1 p-0" data-step-commands>
										{#each step.commands as command, c (c)}
											<li class="flex min-w-0 items-start gap-2">
												<Icon name={step.ok === false ? "terminal" : "check-circle"} size={14} class={cx("mt-[3px] flex-none", step.ok === false ? "text-(--text-2)" : "text-ok-text")} />
												<span class="min-w-0 flex-1 font-mono text-fg [overflow-wrap:anywhere]">{command}</span>
											</li>
										{/each}
									</ol>
								{/if}
								{#if step.message}
									<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Message</span>
									<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
									<pre class={PRE} tabindex="0" data-step-message>{step.message}</pre>
									{#if step.thread && onopen}
										<button type="button" class="cursor-pointer self-start border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-(--text-2) underline decoration-line-strong underline-offset-2 transition-colors duration-100 hover:text-fg" data-step-thread={step.thread} onclick={() => onopen(step.thread!)}>Open its thread</button>
									{/if}
								{:else if step.command}
									{#if step.folder || (step.commands?.length ?? 0) > 1}
										<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Ran as</span>
										<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
										<pre class={PRE} tabindex="0" data-step-command>{step.command}</pre>
									{/if}
								{:else if step.changes}
									<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
									<div class={cx(PRE, "flex flex-col gap-1.5 whitespace-normal")} tabindex="0" data-step-changes>
										{#each step.changes as change, c (c)}
											<div class="flex min-w-0 flex-col">
												{#if change.file && (c === 0 || step.changes[c - 1]!.file !== change.file)}<span class="text-(--text-2)">{change.file}</span>{/if}
												{#each change.old ? change.old.split("\n") : [] as line, l (l)}
													<span class="whitespace-pre-wrap bg-danger-bg text-danger-text" data-diff="removed">- {line}</span>
												{/each}
												{#each change.new ? change.new.split("\n") : [] as line, l (l)}
													<span class="whitespace-pre-wrap bg-ok-bg text-ok-text" data-diff="added">+ {line}</span>
												{/each}
											</div>
										{/each}
									</div>
								{:else if step.input}
									<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Input</span>
									<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
									<pre class={PRE} tabindex="0">{step.input}</pre>
								{/if}
								{#if step.output}
									<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{step.ok === false ? "Error" : "Result"}</span>
									<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
									<pre class={PRE} tabindex="0">{step.output}</pre>
								{/if}
								{#if step.image}
									<!-- A picture the agent looked at: shown as it is now, read from the chat's own directory. -->
									<a href={step.href ?? step.image} data-file-link={step.href ? "" : undefined} target={step.href ? undefined : "_blank"} rel="noopener" class="self-start" data-step-image>
										<img src={step.image} alt={step.detail ?? step.label} loading="lazy" class="block max-h-[240px] max-w-full rounded-(--r-2) border border-line bg-(--panel) object-contain" />
									</a>
								{/if}
							</div>
						</details>
					{:else}
						<div class="flex min-h-6 min-w-0 items-center gap-2">
							<Icon name={iconOf(step)} size={14} class={iconClass} />
							{#if step.href}
								<a href={step.href} data-file-link class="min-w-0 shrink truncate text-(--text-2) underline decoration-line-strong underline-offset-2 transition-colors duration-100 hover:underline hover:decoration-current">{step.label}</a>
							{:else}
								<span class="min-w-0 shrink truncate text-(--text-2)">{step.label}</span>
							{/if}
							{#if step.detail}<span class="min-w-0 truncate font-mono text-(--text-2)" title={step.detail}>{step.detail}</span>{/if}
							{#if step.folder}{@render folder(step.folder)}{/if}
						</div>
					{/if}
				</li>
			{/each}
			{#if steps.length === 0}
				<li class="text-(length:--text-sm)/(--lh) text-(--text-2)">No steps yet.</li>
			{/if}
		</ul>
	{/if}
</div>
