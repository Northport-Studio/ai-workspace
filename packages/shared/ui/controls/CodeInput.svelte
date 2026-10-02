<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		/** Digits entered so far, left to right. */
		value: string;
		length?: number;
		error?: string | null;
		/** Accessible name of the group. */
		label?: string;
		disabled?: boolean;
		oninput: (value: string) => void;
		/** Fires once every box is filled. */
		oncomplete?: (value: string) => void;
	}

	let { value, length = 6, error = null, label = "Verification code", disabled = false, oninput, oncomplete }: Props = $props();

	let group = $state<HTMLDivElement>();

	const digits = (text: string) => text.replace(/\D/g, "");

	function focusBox(index: number) {
		const box = group?.querySelectorAll("input")[Math.min(Math.max(index, 0), length - 1)];
		box?.focus();
		box?.select();
	}

	function emit(next: string) {
		const clean = digits(next).slice(0, length);
		if (clean === value) return;
		oninput(clean);
		if (clean.length === length) oncomplete?.(clean);
	}

	/** Writes `text` starting at box `index` (never leaving a gap) and moves focus after it. */
	function write(index: number, text: string) {
		const at = Math.min(index, value.length);
		emit(value.slice(0, at) + text + value.slice(at + text.length));
		focusBox(at + text.length);
	}

	function input(event: Event, index: number) {
		const box = event.currentTarget as HTMLInputElement;
		const old = value[index] ?? "";
		let text = digits(box.value);
		// Typed next to the existing digit instead of over it: keep only the new one.
		if (old && text.length === 2) text = text.replace(old, "") || old;
		box.value = old;
		if (text) write(index, text);
	}

	function keydown(event: KeyboardEvent, index: number) {
		if (event.key === "Backspace") {
			event.preventDefault();
			if (value[index]) {
				emit(value.slice(0, index) + value.slice(index + 1));
				focusBox(index);
			} else {
				emit(value.slice(0, Math.max(0, value.length - 1)));
				focusBox(Math.min(index, value.length) - 1);
			}
		} else if (event.key === "ArrowLeft") {
			event.preventDefault();
			focusBox(index - 1);
		} else if (event.key === "ArrowRight") {
			event.preventDefault();
			focusBox(index + 1);
		}
	}

	function paste(event: ClipboardEvent) {
		event.preventDefault();
		const text = digits(event.clipboardData?.getData("text") ?? "").slice(0, length);
		if (!text) return;
		emit(text);
		focusBox(text.length);
	}
</script>

<div class="inline-flex flex-col gap-[7px]">
	<div bind:this={group} role="group" aria-label={label} class="flex gap-[8px]">
		{#each { length }, i (i)}
			<input
				type="text"
				inputmode="numeric"
				pattern="[0-9]*"
				autocomplete={i === 0 ? "one-time-code" : "off"}
				aria-label="Digit {i + 1} of {length}"
				aria-invalid={error ? true : undefined}
				{disabled}
				value={value[i] ?? ""}
				oninput={(e) => input(e, i)}
				onkeydown={(e) => keydown(e, i)}
				onpaste={paste}
				onfocus={(e) => e.currentTarget.select()}
				class={cx(
					"h-[52px] w-[44px] rounded-[10px] border bg-input p-0 text-center font-mono text-[22px] font-semibold text-fg outline-none transition-colors duration-100 focus:border-accent/70",
					error ? "border-red-tint/60" : "border-line-3",
					disabled && "opacity-60",
				)}
			/>
		{/each}
	</div>
	{#if error}<span class="text-[11.5px] text-red-text" role="alert">{error}</span>{/if}
</div>
