<script lang="ts" module>
	export interface PickerModel {
		id: string;
		label: string;
		/** Short note on the right: `Fast`, `Default`. */
		hint?: string;
	}

	export interface PickerAgent {
		id: string;
		/** Agent product name: Claude Code, Codex, Cursor. */
		label: string;
		/** The user has linked an account for this agent. */
		connected: boolean;
		models: PickerModel[];
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		agents: PickerAgent[];
		/** Selected agent id. */
		agent: string;
		/** Selected model id. */
		model: string;
		effort: string;
		efforts: string[];
		onselect: (agent: string, model: string) => void;
		oneffort: (effort: string) => void;
		onconnect: (agent: string) => void;
	}

	let { agents, agent, model, effort, efforts, onselect, oneffort, onconnect }: Props = $props();
	const uid = $props.id();

	/** Arrow keys move between the enabled model rows. */
	function listKeydown(event: KeyboardEvent & { currentTarget: HTMLElement }) {
		if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
		const rows = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-model-row]:not(:disabled)")];
		if (rows.length === 0) return;
		event.preventDefault();
		const at = rows.indexOf(document.activeElement as HTMLButtonElement);
		const next = event.key === "Home" ? 0 : event.key === "End" ? rows.length - 1 : event.key === "ArrowDown" ? (at + 1) % rows.length : (at - 1 + rows.length) % rows.length;
		rows[next]?.focus();
	}

	function effortKeydown(event: KeyboardEvent & { currentTarget: HTMLElement }) {
		const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
		if (step === 0 || efforts.length === 0) return;
		event.preventDefault();
		const next = (Math.max(0, efforts.indexOf(effort)) + step + efforts.length) % efforts.length;
		oneffort(efforts[next]!);
		event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=radio]")[next]?.focus();
	}
</script>

<div class="flex flex-col text-fg">
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="flex flex-col gap-[2px] p-[5px]" onkeydown={listKeydown}>
		{#each agents as a, i (a.id)}
			<div role="radiogroup" aria-label="{a.label} models" class={cx("flex flex-col", i > 0 && "mt-[4px] border-t border-line pt-[4px]")}>
				<div class="flex items-center gap-2 px-2 pb-1 pt-1.5">
					<span class="text-small font-medium text-fg-muted">{a.label}</span>
					<span class="flex-1"></span>
					{#if !a.connected}
						<span class="text-small text-fg-muted">Not connected</span>
						<button type="button" onclick={() => onconnect(a.id)} class="min-h-6 rounded-control border-none bg-transparent px-1 text-small font-medium text-accent-text hover:bg-surface-hover">Connect</button>
					{/if}
				</div>
				{#each a.models as m (m.id)}
					{@const selected = a.id === agent && m.id === model}
					<button
						type="button"
						role="radio"
						aria-checked={selected}
						data-model-row
						disabled={!a.connected}
						onclick={() => onselect(a.id, m.id)}
						class={cx(
							"flex min-h-8 items-center gap-2 rounded-control border-none px-2 py-1.5 text-left text-body transition-colors duration-150",
							a.connected ? "text-fg hover:bg-surface-hover" : "cursor-not-allowed text-fg-muted",
							selected ? "bg-surface-active" : "bg-transparent",
						)}
					>
						<span class="min-w-0 flex-1 truncate">{m.label}</span>
						{#if m.hint}<span class="flex-none text-small text-fg-muted">{m.hint}</span>{/if}
						<span class="grid w-4 flex-none place-items-center text-accent-text" aria-hidden="true">{#if selected}<Icon name="check" size={16} />{/if}</span>
					</button>
				{/each}
			</div>
		{/each}
	</div>
	<!-- Agents without effort levels (Cursor) have no such row. -->
	{#if efforts.length > 0}
		<div class="flex items-center gap-2.5 border-t border-line px-3 py-2">
			<span id="{uid}-effort" class="flex-1 text-small text-fg-muted">Effort</span>
			<div role="radiogroup" tabindex="-1" aria-labelledby="{uid}-effort" onkeydown={effortKeydown} class="flex gap-0.5 rounded-control bg-surface-active p-0.5">
				{#each efforts as e, i (e)}
					<button
						type="button"
						role="radio"
						aria-checked={e === effort}
						tabindex={e === effort || (!efforts.includes(effort) && i === 0) ? 0 : -1}
						onclick={() => oneffort(e)}
						class={cx(
							"h-7 rounded-control border-none px-2.5 text-small capitalize transition-colors duration-150",
							e === effort ? "bg-surface text-fg" : "bg-transparent text-fg-muted hover:text-fg",
						)}
					>
						{e}
					</button>
				{/each}
			</div>
		</div>
	{/if}
</div>
