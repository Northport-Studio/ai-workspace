<script lang="ts" module>
	/** A block a spec is about, as a chip under its text. */
	export interface SpecLink {
		id: string;
		/** "Note", "Link", "Prototype": said before the title. Left out for a file, whose name says it. */
		kind?: string;
		title: string;
		/** The title is a path or a file name. */
		mono?: boolean;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import { trapTab } from "../dialog-stack.ts";
	import Icon from "../Icon.svelte";
	import Skeleton from "../controls/Skeleton.svelte";
	import Status, { type StatusTone } from "../Status.svelte";
	import Tag from "../Tag.svelte";

	interface Props {
		/** The project made from the spec and its status word; null while it is a draft with no project. */
		project?: { label: string; tone: StatusTone } | null;
		/** Where the spec is: "On Dev, tab Context", or the project's name. */
		where?: string;
		/** `side`: a panel along the right of the board. `full`: the whole area (a phone). */
		variant?: "side" | "full";
		/** The document is still being read. */
		loading?: boolean;
		/** Why it cannot be shown. */
		error?: string | null;
		/** The blocks the spec is about. Not drawn at all when `links` is undefined (a project's spec lists its context elsewhere). */
		links?: SpecLink[];
		/** A chip was pressed: the block is brought into view. */
		onlink?: (id: string) => void;
		/** The "x" of a chip: the connector goes, the block stays. Absent: chips cannot be removed. */
		onunlink?: (id: string) => void;
		/** "Link a block" was pressed. Absent: not offered. */
		onpick?: () => void;
		/** The next block pressed on the board is linked: the button says so and cancels. */
		picking?: boolean;
		onclose: () => void;
		/** The spec itself: the editor. */
		children: Snippet;
		/** Under the text and the links: a project's plan and progress. */
		extra?: Snippet;
		/** The actions along the bottom, with the sentence that says what the primary one does. */
		footer?: Snippet;
		class?: string;
	}

	/** On a phone it is the whole view: Tab stays inside it, as in every full-screen view. */
	let panel = $state<HTMLDivElement>();
	let { project = null, where, variant = "side", loading = false, error = null, links, onlink, onunlink, onpick, picking = false, onclose, children, extra, footer, class: klass = "" }: Props = $props();

</script>

<!-- Not modal: the board beside it stays usable (a block is pressed there to link it). The host closes it on Esc, as it does its other panes. -->
<div
	role="dialog"
	aria-modal="false"
	aria-label="Spec"
	tabindex="-1"
	data-spec-panel={variant}
	data-nodrag="1"
	class={cx("paper flex min-h-0 min-w-0 flex-col bg-(--panel) text-fg", variant === "side" ? "h-full border-l border-line shadow-overlay" : "h-full w-full", klass)}
	bind:this={panel}
	onkeydown={(event) => variant === "full" && panel && trapTab(event, panel)}
>
	<header class={cx("flex flex-none items-center gap-2 border-b border-line px-4", variant === "full" ? "min-h-14" : "min-h-12")}>
		<Icon name="file-text" size={16} class="flex-none text-(--text-2)" />
		<Tag>Spec</Tag>
		{#if project}<Status label={project.label} tone={project.tone} />{:else}<Status label="Draft" tone="neutral" />{/if}
		<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) text-(--text-2)" data-spec-where>{where ?? ""}</span>
		<button
			type="button"
			class={cx("grid flex-none place-items-center rounded-(--r-2) border-none bg-transparent text-(--text-2) hover:bg-(--hover) hover:text-fg", variant === "full" ? "size-11" : "size-8")}
			aria-label="Close the spec"
			title="Close (Esc)"
			data-spec-close
			onclick={() => onclose()}
		>
			<Icon name="x" size={16} />
		</button>
	</header>
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div class="flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden" role="region" aria-label="Spec text" tabindex="0" data-spec-body>
		<div class="flex flex-1 flex-col gap-5 px-5 py-5 sm:px-7">
			{#if loading}
				<div class="flex flex-col gap-2.5" aria-busy="true" data-spec-loading>
					{#each [46, 92, 78, 60] as width (width)}<Skeleton tone="paper" width="{width}%" />{/each}
				</div>
			{:else if error}
				<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)" data-spec-error>{error}</p>
			{:else}
				{@render children()}
			{/if}
			{#if links}
				<section class="flex flex-col gap-2" aria-label="Linked blocks" data-spec-links={links.length}>
					<h3 class="m-0 text-(length:--text-md)/(--lh) font-semibold text-fg">Linked blocks</h3>
					{#if links.length === 0 && !onpick}
						<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">No blocks are linked to this spec.</p>
					{:else if links.length === 0}
						<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Link the notes, files and repositories this spec is about. They become the project's context.</p>
					{/if}
					<div class="flex flex-wrap items-center gap-1.5">
						{#each links as link (link.id)}
							<span class="inline-flex h-7 max-w-full items-center rounded-(--r-2) border border-line bg-(--panel) text-(length:--text-sm)/(--lh) text-fg" data-spec-link={link.id}>
								<button type="button" class={cx("h-full min-w-0 truncate rounded-(--r-2) border-none bg-transparent px-2 text-left text-fg hover:bg-(--hover)", onunlink && "pr-1")} title="Show on the board" onclick={() => onlink?.(link.id)}>
									{#if link.kind}<span class="mr-1 text-(--text-2)">{link.kind}:</span>{/if}<span class={cx(link.mono && "font-mono")}>{link.title}</span>
								</button>
								{#if onunlink}
									<button type="button" class="grid h-full w-6 flex-none place-items-center rounded-(--r-2) border-none bg-transparent text-(--text-2) hover:bg-(--hover) hover:text-fg" aria-label="Unlink {link.title}" title="Unlink" data-spec-unlink={link.id} onclick={() => onunlink(link.id)}>
										<Icon name="x" size={14} />
									</button>
								{/if}
							</span>
						{/each}
						{#if onpick}
							<button
								type="button"
								class={cx("inline-flex h-7 items-center gap-1.5 rounded-(--r-2) border border-line px-2 text-(length:--text-sm)/(--lh) text-fg transition-colors duration-150 hover:bg-(--hover)", picking ? "bg-(--press)" : "bg-(--panel)")}
								aria-pressed={picking}
								data-spec-link-add
								onclick={() => onpick()}
							>
								<Icon name={picking ? "close" : "plus"} size={14} class="text-(--text-2)" />{picking ? "Press a block on the board, or cancel" : "Link a block"}
							</button>
						{/if}
					</div>
				</section>
			{/if}
			{#if extra}{@render extra()}{/if}
		</div>
	</div>
	{#if footer}
		<footer class="flex-none border-t border-line bg-(--panel) px-4 py-3" data-spec-panel-footer>{@render footer()}</footer>
	{/if}
</div>
