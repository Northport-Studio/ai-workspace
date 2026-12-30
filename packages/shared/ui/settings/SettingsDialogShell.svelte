<script lang="ts">
	import { onMount, type Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Modal from "../Modal.svelte";
	import Select from "../controls/Select.svelte";
	import Tabs, { type TabsItem } from "../resource/Tabs.svelte";

	interface Props {
		/** Names the dialog and is its heading: "Workspace settings", "Organization settings". */
		title: string;
		/** Whose settings these are, under the title: the workspace's or the organization's name, or a line with a status in it. */
		subtitle?: string | Snippet;
		items: TabsItem[];
		/** The tab on screen. */
		value: string;
		onchange: (value: string) => void;
		/** Accessible name of the tabs. */
		tabsLabel?: string;
		/** Tabs get the id `<idPrefix>-tab-<value>`, the panel `<idPrefix>-panel`. Two settings dialogs can be open over each other, so each has its own. */
		idPrefix?: string;
		closeLabel?: string;
		/** Tabs made of several titled sections get more room between them; a tab that is one list of rows gets less. */
		spacing?: "rows" | "sections";
		/**
		 * `tabs`: the subtitle under the title, a rail that becomes a strip of tabs on a phone. `picker`: the subtitle at the
		 * end of the title's line, a 200px rail on the subtle ground, and on a phone a section picker that lines up with the content.
		 */
		nav?: "tabs" | "picker";
		onclose: () => void;
		/** The open tab. */
		children: Snippet;
		/** Under the tabs: what is unsaved on the left, the dialog's button on the right. */
		footer?: Snippet;
		/** Buttons before Close in the top corner (Feedback). */
		headerTools?: Snippet;
		/** `data-*` attributes for the tab's panel, for tests. */
		panelData?: Record<string, string>;
		/** `data-*` attributes for the dialog's content (`data-dialog`, the open tab). */
		[data: `data-${string}`]: string | undefined;
	}

	let { title, subtitle, items, value, onchange, tabsLabel = "Settings", idPrefix = "settings", closeLabel = "Close settings", spacing = "rows", nav = "tabs", onclose, children, footer, headerTools, panelData = {}, ...data }: Props = $props();
	const picker = $derived(nav === "picker");
	const sections = $derived(items.map((item) => ({ value: item.value, label: `${item.label ?? item.ref?.label ?? item.value}${item.count !== undefined && item.count !== "" ? ` (${item.count})` : ""}` })));

	// The dialog opens with the tab that is on focused (the shell focuses the first control, which is the first tab).
	onMount(() => {
		const timer = setTimeout(() => document.getElementById(`${idPrefix}-tab-${value}`)?.focus({ preventScroll: true }), 0);
		return () => clearTimeout(timer);
	});
</script>

<!-- A wide dialog with a tab per subject: a rail on the left, a strip on top (or a picker) and the whole window on a phone. -->
<Modal width={880} height={620} sheet label={title} {onclose}>
	<div class="relative flex min-h-0 flex-1 flex-col" {...data}>
		{#if picker}
			<div class="flex flex-none items-center gap-3 border-b border-line py-3 pl-6 pr-[56px] max-sm:pl-4">
				<h2 class="m-0 min-w-0 flex-1 truncate text-h3 font-bold">{title}</h2>
				{#if typeof subtitle === "string"}<p class="m-0 min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{subtitle}</p>
				{:else if subtitle}<div class="flex min-w-0 items-center gap-[6px] text-(length:--text-sm)/(--lh) text-(--text-2)">{@render subtitle()}</div>{/if}
			</div>
			<div class="hidden flex-none border-b border-line px-4 py-2 max-sm:block" data-settings-picker>
				<Select label="Section" hideLabel full size="sm" {value} options={sections} {onchange} />
			</div>
		{:else}
			<div class="flex flex-none flex-col gap-[2px] border-b border-line py-[14px] pl-[20px] pr-[56px]">
				<h2 class="m-0 text-(length:--text-md)/(--lh) font-semibold">{title}</h2>
				{#if typeof subtitle === "string"}<p class="m-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{subtitle}</p>
				{:else if subtitle}<div class="flex min-w-0 items-center gap-[6px] text-(length:--text-sm)/(--lh) text-(--text-2)">{@render subtitle()}</div>{/if}
			</div>
		{/if}
		<div class="flex min-h-0 flex-1 max-sm:flex-col">
			{#if picker}
				<Tabs variant="rail" layout="rail" {items} {value} label={tabsLabel} {idPrefix} {onchange} class="!w-[200px] !bg-bg-subtle max-sm:!hidden" />
			{:else}
				<Tabs variant="rail" layout="auto" {items} {value} label={tabsLabel} {idPrefix} {onchange} />
			{/if}
			<div id="{idPrefix}-panel" role="tabpanel" aria-labelledby="{idPrefix}-tab-{value}" class={cx("flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto", picker ? "px-6 py-5 max-sm:px-4" : "px-[20px] py-[16px]", spacing === "sections" ? "gap-[20px]" : "gap-3")} data-settings-panel={value} {...panelData}>
				{@render children()}
			</div>
		</div>
		{@render footer?.()}
		<!-- Last in the document, so the dialog opens with the tabs focused, not this. -->
		<div class={cx("absolute right-[14px] flex items-center gap-1", picker ? "top-[12px]" : "top-[14px]")}>{@render headerTools?.()}<IconButton label={closeLabel} shortcut={picker ? "Esc" : undefined} variant="bare" onclick={onclose}><Icon name="x" size={picker ? 16 : 14} /></IconButton></div>
	</div>
</Modal>
