<script lang="ts">
	/* Open files as tabs above the editor. A tab opens on click; ×, a middle click or Delete closes it. */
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
	<div bind:this={strip} class="flex flex-none overflow-x-auto border-b border-line bg-surface [scrollbar-width:thin]" role="tablist" aria-label="Open files" data-editor-tabs>
		{#each tabs as path (path)}
			{@const on = path === active}
			<div
				class={cx("group flex flex-none items-center border-r border-line", on ? "bg-surface" : "bg-transparent hover:bg-surface-hover")}
				onauxclick={(event) => {
					if (event.button === 1) {
						event.preventDefault();
						onclose(path);
					}
				}}
				role="presentation"
			>
				<button
					type="button"
					role="tab"
					aria-selected={on}
					aria-keyshortcuts="Delete"
					title={path}
					class={cx("max-w-[220px] truncate border-none bg-transparent py-[6px] pl-[12px] pr-[4px] font-mono text-small", on ? "text-fg" : "text-fg-muted")}
					onclick={() => onselect(path)}
					onkeydown={(event) => {
						if (event.key !== "Delete" && event.key !== "Backspace") return;
						event.preventDefault();
						onclose(path);
					}}
				>
					{label(path)}
				</button>
				<!-- A tab list holds only tabs: the × is for the pointer, the keyboard closes the focused tab with Delete. -->
				<button
					type="button"
					aria-label={`Close ${nameOf(path)}`}
					aria-hidden="true"
					tabindex="-1"
					title={on && dirty ? "Unsaved changes. Close" : "Close"}
					class={cx("mr-[4px] grid h-6 w-6 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg", !on && "opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100", on && dirty && "opacity-100")}
					onclick={() => onclose(path)}
				>
					{#if on && dirty}
						<span class="h-[7px] w-[7px] rounded-full bg-warn group-hover:hidden"></span>
						<Icon name="close" size={14} class="hidden group-hover:block" />
					{:else}
						<Icon name="close" size={14} />
					{/if}
				</button>
			</div>
		{/each}
	</div>
{/if}
