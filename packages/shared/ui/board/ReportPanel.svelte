<script lang="ts" module>
	export type ReportPanelTab = "report" | "changes" | "chat";
	export interface ReportPanelPicture {
		src: string;
		name: string;
		href?: string;
	}
</script>

<script lang="ts">
	/*
	 * A card's work beside the board: its report.md, screenshots and checks, its changes and its chat, during the work too.
	 * Stateless: what it shows comes in, the tab is the caller's; Changes and Chat are the caller's snippets.
	 */
	import type { Snippet } from "svelte";
	import Button from "../Button.svelte";
	import ProofChecks, { type ProofCheck } from "../container/ProofChecks.svelte";
	import EmptyState from "../controls/EmptyState.svelte";
	import Skeleton from "../controls/Skeleton.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Tabs from "../resource/Tabs.svelte";
	import Status, { type StatusTone } from "../Status.svelte";

	interface Props {
		title: string;
		status?: { label: string; tone: StatusTone };
		tab?: ReportPanelTab;
		/** The report as HTML, already made safe. Null: none yet, or not read. */
		html?: string | null;
		reportState?: "loading" | "read" | "none" | "error";
		pictures?: ReportPanelPicture[];
		checks?: ProofCheck[];
		/** "3 of 5 criteria". */
		criteria?: string;
		/** The project's page. */
		href?: string;
		ontab?: (tab: ReportPanelTab) => void;
		onclose?: () => void;
		onpicture?: (index: number) => void;
		changes?: Snippet;
		chat?: Snippet;
		class?: string;
	}

	let { title, status, tab = "report", html = null, reportState = "none", pictures = [], checks = [], criteria, href, ontab, onclose, onpicture, changes, chat, class: klass = "" }: Props = $props();
</script>

<aside class={cx("flex min-h-0 min-w-0 flex-col border-l border-line bg-(--panel)", klass)} aria-label={title} data-report-panel={tab}>
	<header class="flex min-w-0 flex-none items-start gap-2 px-4 pb-2 pt-3">
		<div class="flex min-w-0 flex-1 flex-col gap-1">
			<h2 class="m-0 text-(length:--text-md)/(--lh) font-semibold text-fg [overflow-wrap:anywhere]" data-report-title>{title}</h2>
			{#if status}<Status variant="plain" label={status.label} tone={status.tone} />{/if}
		</div>
		{#if href}<span data-report-open><Button variant="secondary" size="sm" {href}>Open project</Button></span>{/if}
		<IconButton label="Close" size={32} onclick={() => onclose?.()}><Icon name="x" size={16} /></IconButton>
	</header>
	<Tabs
		variant="underline"
		label="This card's work"
		class="flex-none px-4"
		value={tab}
		items={[{ value: "report", label: "report.md", icon: "file-text" }, { value: "changes", label: "Changes", icon: "git-branch" }, { value: "chat", label: "Chat", icon: "message-square" }]}
		onchange={(value) => ontab?.(value as ReportPanelTab)}
	/>
	<div class="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto p-4" data-scroll data-report-body>
		{#if tab === "changes"}
			{@render changes?.()}
		{:else if tab === "chat"}
			{@render chat?.()}
		{:else}
			{#if reportState === "loading"}
				<Skeleton />
			{:else if reportState === "error"}
				<EmptyState>The report could not be read. It is tried again when it changes.</EmptyState>
			{:else if html}
				<!-- eslint-disable-next-line svelte/no-at-html-tags -->
				<div class="prose-chat min-w-0 text-(length:--text-sm)/(--lh) text-fg [overflow-wrap:anywhere]" data-report-text>{@html html}</div>
			{:else}
				<EmptyState>No report yet. The agent writes report.md as the work goes on.</EmptyState>
			{/if}
			{#if pictures.length}
				<section class="flex min-w-0 flex-col gap-2" aria-label="Screenshots" data-report-pictures={pictures.length}>
					<h3 class="m-0 text-(length:--text-sm)/(--lh) font-semibold text-fg">Screenshots</h3>
					<div class="grid min-w-0 grid-cols-2 gap-2">
						{#each pictures as picture, index (picture.src)}
							<button type="button" class="min-w-0 border-none bg-transparent p-0 text-left" title={picture.name} onclick={() => onpicture?.(index)}>
								<img src={picture.src} alt={picture.name} loading="lazy" class="aspect-[16/10] w-full rounded-(--r-2) border border-line bg-bg-subtle object-cover object-top" />
							</button>
						{/each}
					</div>
				</section>
			{/if}
			{#if checks.length || criteria}
				<section class="flex min-w-0 flex-col gap-2" aria-label="Checks" data-report-checks>
					<h3 class="m-0 flex items-baseline justify-between gap-2 text-(length:--text-sm)/(--lh) font-semibold text-fg">Checks{#if criteria}<span class="font-normal text-(--text-2)">{criteria}</span>{/if}</h3>
					<ProofChecks {checks} />
				</section>
			{/if}
		{/if}
	</div>
</aside>
