<script lang="ts">
	/*
	 * ⌘/Ctrl+P: jump to a file of the root by typing part of its name. Letters
	 * may be spread out ("tadi" finds TaskDialog.svelte); the file name counts
	 * before the folders. Escape or a click outside closes it.
	 */
	import { onMount } from "svelte";
	import { cx, Icon } from "@yard/shared/ui";
	import { rankFiles } from "./search.ts";

	interface Props {
		files: readonly string[];
		tone?: "paper" | "dark";
		onpick: (path: string) => void;
		onclose: () => void;
	}

	let { files, tone = "paper", onpick, onclose }: Props = $props();

	let query = $state(""); // ui-state: the search field's text
	let selected = $state(0); // ui-state: the row highlighted by the keyboard
	let input = $state<HTMLInputElement>(); // ui-state: the search field's element
	let list = $state<HTMLElement>(); // ui-state: the list's element
	let panel = $state<HTMLElement>(); // ui-state: the panel's element

	const matches = $derived(rankFiles(files, query));
	const paper = $derived(tone === "paper");

	// A new query starts on its best match.
	$effect(() => {
		void matches;
		selected = 0;
	});
	$effect(() => {
		void selected;
		list?.querySelector<HTMLElement>("[data-selected='true']")?.scrollIntoView({ block: "nearest" });
	});

	onMount(() => {
		input?.focus();
		// Before any window or dialog sees it: Escape closes this list, not the window it is in.
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			event.preventDefault();
			event.stopPropagation();
			onclose();
		};
		const onDown = (event: PointerEvent) => {
			if (panel && !panel.contains(event.target as Node)) onclose();
		};
		window.addEventListener("keydown", onKey, true);
		window.addEventListener("pointerdown", onDown, true);
		return () => {
			window.removeEventListener("keydown", onKey, true);
			window.removeEventListener("pointerdown", onDown, true);
		};
	});

	function keydown(event: KeyboardEvent) {
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			if (matches.length) selected = (selected + (event.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
		} else if (event.key === "Enter") {
			event.preventDefault();
			const path = matches[selected];
			if (path) onpick(path);
		}
	}

	const split = (path: string) => {
		const at = path.lastIndexOf("/");
		return { name: path.slice(at + 1), dir: at < 0 ? "" : path.slice(0, at) };
	};
</script>

<div
	bind:this={panel}
	class={cx("absolute left-1/2 top-[10px] z-30 flex max-h-[min(420px,70%)] w-[min(560px,calc(100%-24px))] -translate-x-1/2 flex-col overflow-hidden rounded-(--r-3) border shadow-overlay", paper ? "border-line bg-(--panel)" : "border-line-strong bg-(--panel)")}
	role="dialog"
	aria-label="Go to file"
	data-quick-open
>
	<div data-field="inset" class={cx("flex flex-none items-center gap-[8px] border-b px-[12px] py-[8px]", paper ? "border-line" : "border-line")}>
		<Icon name="search" size={16} class={paper ? "text-(--text-2)" : "text-(--text-2)"} />
		<input
			bind:this={input}
			bind:value={query}
			placeholder="Go to file…"
			aria-label="File name"
			spellcheck="false"
			autocomplete="off"
			class={cx("min-w-0 flex-1 border-none bg-transparent font-mono text-(length:--text-sm)/(--lh) outline-none", paper ? "text-fg placeholder:text-(--text-2)" : "text-fg placeholder:text-(--text-2)")}
			onkeydown={keydown}
		/>
	</div>
	<!-- A listbox while there is something to pick; the line saying there is nothing is not an option. -->
	<div bind:this={list} class="min-h-0 flex-1 overflow-auto py-[4px]" role={matches.length ? "listbox" : undefined} aria-label={matches.length ? "Files" : undefined}>
		{#each matches as path, index (path)}
			{@const { name, dir } = split(path)}
			<button
				type="button"
				role="option"
				aria-selected={index === selected}
				data-selected={index === selected}
				class={cx(
					"flex w-full items-baseline gap-[8px] border-none px-[12px] py-[4px] text-left",
					index === selected ? (paper ? "bg-(--accent-soft)" : "bg-(--press)") : "bg-transparent",
					"text-fg hover:bg-(--hover)",
				)}
				onpointermove={() => (selected = index)}
				onclick={() => onpick(path)}
			>
				<span class="flex-none font-mono text-(length:--text-sm)/(--lh)">{name}</span>
				<span class={cx("min-w-0 truncate font-mono text-(length:--text-sm)/(--lh)", paper ? "text-(--text-2)" : "text-(--text-2)")}>{dir}</span>
			</button>
		{:else}
			<p class={cx("m-0 px-[12px] py-[8px] text-(length:--text-sm)/(--lh)", paper ? "text-(--text-2)" : "text-(--text-2)")}>{files.length ? "No file matches." : "No files here yet."}</p>
		{/each}
	</div>
</div>
