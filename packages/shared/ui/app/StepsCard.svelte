<script lang="ts" module>
	export interface StepsCardStep {
		id: string;
		title: string;
		task: string;
		rule?: string;
		agent?: string;
		after?: string[];
		state: "proposed" | "waiting" | "running" | "done" | "failed" | "stopped" | "skipped";
		chatId: string | null;
		error?: string;
	}

	/** Steps by when they run: each group starts when the one before it is done. */
	export function stepGroups(steps: StepsCardStep[]): { label: string; steps: StepsCardStep[] }[] {
		const done = new Set<string>();
		const groups: { label: string; steps: StepsCardStep[] }[] = [];
		let left = [...steps];
		while (left.length) {
			const ready = left.filter((step) => (step.after ?? []).every((id) => done.has(id)));
			const now = ready.length ? ready : left;
			groups.push({ label: groups.length ? "When those are done" : "At the same time", steps: now });
			for (const step of now) done.add(step.id);
			left = left.filter((step) => !now.includes(step));
		}
		return groups;
	}
</script>

<script lang="ts">
	/* The steps an agent proposes, to change before they start: words, who does each, what waits for what. Started, each shows how it stands. */
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Status from "../Status.svelte";
	import Select from "../controls/Select.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		steps: StepsCardStep[];
		/** Who can do a step: an agent's name, or by its rule. */
		agents: { value: string; label: string }[];
		canEdit?: boolean;
		busy?: boolean;
		onchange?: (steps: StepsCardStep[]) => void;
		onstart?: () => void;
		/** A started step's thread. */
		onopen?: (chatId: string) => void;
		onstop?: (chatId: string) => void;
	}

	let { steps, agents, canEdit = false, busy = false, onchange, onstart, onopen, onstop }: Props = $props();

	const proposed = $derived(steps.filter((step) => step.state === "proposed").length);
	const editable = $derived(canEdit && proposed > 0);
	const groups = $derived(stepGroups(steps));
	let dragging = $state<string | null>(null);

	const put = (id: string, patch: Partial<StepsCardStep>) => onchange?.(steps.map((step) => (step.id === id ? { ...step, ...patch } : step)));
	const remove = (id: string) => onchange?.(steps.filter((step) => step.id !== id).map((step) => ({ ...step, after: step.after?.filter((one) => one !== id) })));
	function add() {
		const last = groups.at(-1)?.steps.map((step) => step.id) ?? [];
		onchange?.([...steps, { id: `step-${Date.now().toString(36)}`, title: "", task: "", after: groups.length > 1 ? last : [], state: "proposed", chatId: null }]);
	}
	/** Dropped on a step: the same group, before that one. */
	function dropOn(target: StepsCardStep) {
		const from = steps.find((step) => step.id === dragging);
		dragging = null;
		if (!from || from.id === target.id) return;
		const rest = steps.filter((step) => step.id !== from.id);
		rest.splice(rest.indexOf(target), 0, { ...from, after: target.after });
		onchange?.(rest);
	}
	const STATE: Record<StepsCardStep["state"], { label: string; tone: "info" | "ok" | "danger" | "warn" | "neutral" } | null> = {
		proposed: null,
		waiting: { label: "Waiting", tone: "neutral" },
		running: { label: "Working", tone: "info" },
		done: { label: "Done", tone: "ok" },
		failed: { label: "Failed", tone: "danger" },
		stopped: { label: "Stopped", tone: "warn" },
		skipped: { label: "Skipped", tone: "neutral" },
	};
</script>

<section class="overflow-hidden rounded-(--r-3) border border-line-strong" data-steps-card={proposed > 0 ? "proposed" : "started"} aria-label="Proposed steps">
	<header class="flex items-center gap-2 border-b border-line-strong bg-(--hover) px-3 py-2 text-(length:--text-sm)/(--lh) font-medium text-fg"><Icon name="list" size={16} class="flex-none" />{editable ? "Proposed steps, change anything" : "Steps"}</header>
	{#each groups as group (group.label + group.steps[0]?.id)}
		<div class="border-b border-line px-3 pb-1 pt-2 text-(length:--text-sm)/(--lh) font-medium text-fg" data-steps-group>{group.label}</div>
		<ul class="m-0 list-none divide-y divide-line p-0">
			{#each group.steps as step (step.id)}
				{@const shown = STATE[step.state]}
				<li
					class={cx("flex flex-wrap items-center gap-2 px-3 py-1.5", dragging === step.id && "opacity-50")}
					data-step={step.id}
					data-step-state={step.state}
					draggable={editable && step.state === "proposed"}
					ondragstart={() => (dragging = step.id)}
					ondragover={(event) => event.preventDefault()}
					ondrop={(event) => (event.preventDefault(), dropOn(step))}
					ondragend={() => (dragging = null)}
				>
					{#if editable && step.state === "proposed"}
						<Icon name="grip-vertical" size={14} class="flex-none cursor-grab text-(--text-2)" />
						<input class="h-8 min-w-[120px] flex-1 rounded-(--r-2) border border-transparent bg-transparent px-1 text-(length:--text-sm)/(--lh) text-fg hover:border-line focus:border-accent" value={step.title} placeholder="What should be done" aria-label="Step" data-step-title oninput={(event) => put(step.id, { title: event.currentTarget.value, task: step.task && step.task !== step.title ? step.task : event.currentTarget.value })} />
						<span class="w-[150px] flex-none" data-step-agent><Select label="Who does {step.title}" hideLabel full value={step.agent ?? ""} options={agents} onchange={(value) => put(step.id, { agent: value || undefined })} /></span>
						<IconButton label="Remove {step.title}" size={28} onclick={() => remove(step.id)}><Icon name="x" size={14} /></IconButton>
					{:else}
						<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) text-fg">{step.title}</span>
						{#if step.agent}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{step.agent}</span>{/if}
						{#if shown}<Status variant="plain" label={shown.label} tone={shown.tone} />{/if}
						{#if step.chatId && onopen}<button type="button" class="h-7 flex-none rounded-(--r-2) border border-line bg-transparent px-2 text-(length:--text-sm)/(--lh) text-fg hover:bg-(--hover)" data-step-open onclick={() => onopen(step.chatId!)}>Open</button>{/if}
						{#if step.chatId && step.state === "running" && onstop}<button type="button" class="h-7 flex-none rounded-(--r-2) border border-line bg-transparent px-2 text-(length:--text-sm)/(--lh) text-danger-text hover:bg-danger-bg" data-step-stop onclick={() => onstop(step.chatId!)}>Stop</button>{/if}
					{/if}
				</li>
			{/each}
		</ul>
	{/each}
	{#if editable}
		<footer class="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3 py-2">
			<Button size="sm" onclick={add}><Icon name="plus" size={14} /><span data-step-add>Add a step</span></Button>
			<Button variant="primary" loading={busy} disabled={steps.some((step) => step.state === "proposed" && !step.title.trim())} onclick={onstart}><span data-steps-start>Start {proposed} {proposed === 1 ? "step" : "steps"}</span></Button>
		</footer>
	{/if}
</section>
