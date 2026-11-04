<script lang="ts">
	import { onMount, type Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Modal from "../Modal.svelte";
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

	let { title, subtitle, items, value, onchange, tabsLabel = "Settings", idPrefix = "settings", closeLabel = "Close settings", spacing = "rows", onclose, children, footer, headerTools, panelData = {}, ...data }: Props = $props();

	// The dialog opens with the tab that is on focused (the shell focuses the first control, which is the first tab).
	onMount(() => {
		const timer = setTimeout(() => document.getElementById(`${idPrefix}-tab-${value}`)?.focus({ preventScroll: true }), 0);
		return () => clearTimeout(timer);
	});
</script>

<!-- A wide dialog with a tab per subject: a rail on the left, a strip on top and the whole window on a phone. -->
<Modal width={880} height={620} sheet label={title} {onclose}>
	<div class="relative flex min-h-0 flex-1 flex-col" {...data}>
		<div class="flex flex-none flex-col gap-[2px] border-b border-line py-[14px] pl-[20px] pr-[56px]">
			<h2 class="m-0 text-body font-semibold">{title}</h2>
			{#if typeof subtitle === "string"}<p class="m-0 truncate text-small text-fg-muted">{subtitle}</p>
			{:else if subtitle}<div class="flex min-w-0 items-center gap-[6px] text-small text-fg-muted">{@render subtitle()}</div>{/if}
		</div>
		<div class="flex min-h-0 flex-1 max-sm:flex-col">
			<Tabs variant="rail" layout="auto" {items} {value} label={tabsLabel} {idPrefix} {onchange} />
			<div id="{idPrefix}-panel" role="tabpanel" aria-labelledby="{idPrefix}-tab-{value}" class={cx("flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto px-[20px] py-[16px]", spacing === "sections" ? "gap-[20px]" : "gap-3")} data-settings-panel={value} {...panelData}>
				{@render children()}
			</div>
		</div>
		{@render footer?.()}
		<!-- Last in the document, so the dialog opens with the tabs focused, not this. -->
		<div class="absolute right-[14px] top-[14px] flex items-center gap-1">{@render headerTools?.()}<IconButton label={closeLabel} variant="bare" onclick={onclose}><Icon name="close" size={14} /></IconButton></div>
	</div>
</Modal>
