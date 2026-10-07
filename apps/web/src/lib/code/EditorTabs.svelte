<script lang="ts">
	/* Open files as tabs above the editor. A tab opens on click; ×, or a middle click, closes it. */
	import { cx, Icon } from "@yard/shared/ui";

	interface Props {
		tabs: readonly string[];
		/** The file on screen. */
		active: string | null;
		/** The file on screen has unsaved changes. */
		dirty?: boolean;
		onselect: (path: string) => void;
		onclose: (path: string) => void;
	}

	let { tabs, active, dirty = false, onselect, onclose }: Props = $props();

	let strip = $state<HTMLElement>();
	// The tab on screen is never scrolled out of sight.
	$effect(() => {
		void active;
		void tabs;
		strip?.querySelector<HTMLElement>("[aria-selected='true']")?.scrollIntoView({ block: "nearest", inline: "nearest" });
	});

	const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
	/** Two open files with one name tell themselves apart by their folder. */
	const label = (path: string) => {
		const name = nameOf(path);
		if (tabs.filter((tab) => nameOf(tab) === name).length < 2) return name;
		const parts = path.split("/");
		return parts.length > 1 ? `${parts[parts.length - 2]}/${name}` : name;
	};
</script>

{#if tabs.length}
	<div bind:this={strip} class="flex flex-none overflow-x-auto border-b border-paper-line bg-paper [scrollbar-width:thin]" role="tablist" aria-label="Open files" data-editor-tabs>
		{#each tabs as path (path)}
			{@const on = path === active}
			<div
				class={cx("group flex flex-none items-center border-r border-paper-line", on ? "bg-paper-white" : "bg-transparent hover:bg-paper-fill/60")}
				onauxclick={(event) => {
					if (event.button === 1) {
						event.preventDefault();
						onclose(path);
					}
				}}
				role="presentation"
			>
				<button type="button" role="tab" aria-selected={on} title={path} class={cx("max-w-[220px] truncate border-none bg-transparent py-[6px] pl-[12px] pr-[4px] font-mono text-[11.5px]", on ? "text-ink" : "text-ink-4")} onclick={() => onselect(path)}>
					{label(path)}
				</button>
				<button
					type="button"
					aria-label={`Close ${nameOf(path)}`}
					title={on && dirty ? "Unsaved changes · close" : "Close"}
					class={cx("mr-[6px] grid h-[18px] w-[18px] flex-none place-items-center rounded-[4px] border-none bg-transparent text-ink-5 hover:bg-paper-fill hover:text-ink-2", !on && "opacity-0 focus-visible:opacity-100 group-hover:opacity-100", on && dirty && "opacity-100")}
					onclick={() => onclose(path)}
				>
					{#if on && dirty}
						<span class="h-[7px] w-[7px] rounded-full bg-paper-amber group-hover:hidden"></span>
						<Icon name="close" size={10} class="hidden group-hover:block" />
					{:else}
						<Icon name="close" size={10} />
					{/if}
				</button>
			</div>
		{/each}
	</div>
{/if}
