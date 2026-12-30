<script lang="ts" module>
	export interface RadioOption {
		value: string;
		label: string;
		/** A line of muted text under the label. */
		sub?: string;
		disabled?: boolean;
	}
</script>

<script lang="ts">
	import Radio from "./Radio.svelte";
	import { rovingNext } from "./keys.ts";

	interface Props {
		options: RadioOption[];
		value: string;
		onchange: (value: string) => void;
		/** `row` lays the choices out inline. */
		direction?: "column" | "row";
		/** The group's accessible name (show a heading or legend next to it yourself). */
		label: string;
		/** The radios' shared `name`; one is made up when left out. */
		name?: string;
		disabled?: boolean;
		class?: string;
	}

	let { options, value, onchange, direction = "column", label, name, disabled = false, class: klass = "" }: Props = $props();

	const uid = $props.id();
	const group = $derived(name ?? `radio-${uid}`);
	const off = $derived(options.map((o) => disabled || !!o.disabled));
	// One Tab stop: the chosen radio, or the first that can be chosen.
	const stop = $derived.by(() => {
		const at = options.findIndex((o, i) => o.value === value && !off[i]);
		return at > -1 ? at : off.findIndex((d) => !d);
	});

	// The browser's own arrows stop at the ends and skip nothing it can't see; these wrap and step over disabled choices.
	function keydown(event: KeyboardEvent, index: number) {
		const next = rovingNext(event.key, index, options.length, off);
		if (next < 0 || next === index) return;
		event.preventDefault();
		const radios = (event.currentTarget as HTMLElement).closest('[role="radiogroup"]')?.querySelectorAll<HTMLInputElement>('input[type="radio"]');
		radios?.[next]?.focus();
		onchange(options[next]!.value);
	}
</script>

<div role="radiogroup" aria-label={label} aria-disabled={disabled || undefined} class={["p-radios", direction === "row" && "row", klass]}>
	{#each options as option, i (option.value)}
		<Radio
			name={group}
			value={option.value}
			label={option.label}
			sub={option.sub}
			checked={option.value === value}
			disabled={off[i]}
			tabindex={i === stop ? 0 : -1}
			onchange={(v) => v !== value && onchange(v)}
			onkeydown={(e) => keydown(e, i)}
		/>
	{/each}
</div>
