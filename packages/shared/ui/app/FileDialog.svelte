<script lang="ts" module>
	import type { IconName } from "../icons.ts";
	import type { FileReference } from "./FilePeek.svelte";

	/** One "Use it:" action, offered only while its target is open: the chat, the Start work composer, the doc. */
	export interface FileDialogUse {
		id: string;
		label: string;
		/** After the label, quieter: the chat's name. */
		detail?: string;
		icon: IconName;
	}

	/** What the side of the dialog says about the file. */
	export interface FileDialogFacts {
		/** `Development board · doc “Design 2”`, `ai-workspace · read-only`. */
		where: string;
		/** `2 h ago by Henrik · now by you`. */
		edited?: string;
		refs?: FileReference[];
		/** What is open now that the file could go to: `Doc “Rethinking the board”, its chat “Pain points”`. */
		openNow?: string;
	}

	export interface FileDialogMenuItem {
		id: string;
		label: string;
		icon?: IconName;
	}
</script>

<script lang="ts">
	/*
	 * A file opened over the page, which stays as it was beneath: its name, where it is and what kind; Preview or Edit
	 * (a repository's files have no Edit), "Unsaved" and Save (⌘S); open beside, ⋯ and close. The body is what the
	 * caller shows the file with (an editor); the side says where it is, who edited it, what refers to it and what is
	 * open now. "Use it:" sends it to what is open, then Copy path and Download.
	 */
	import type { Snippet } from "svelte";
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Modal from "../Modal.svelte";
	import Kbd from "../controls/Kbd.svelte";
	import Menu from "../controls/Menu.svelte";
	import MenuItem from "../controls/MenuItem.svelte";
	import Segmented from "../controls/Segmented.svelte";

	interface Props {
		name: string;
		/** Where it is, as a terminal shows it: `~/workspace/docs`. */
		location: string;
		/** `Markdown`, `PNG image`, `Repository file`. */
		kind?: string;
		mode: "preview" | "edit";
		/** Preview/Edit: absent where the file cannot be edited (a repository's files, a viewer). */
		onmode?: (mode: "preview" | "edit") => void;
		dirty?: boolean;
		saving?: boolean;
		/** "Save ⌘S": absent where nothing can be saved. */
		onsave?: () => void;
		/** "Open beside": the file in the full Files editor. */
		onbeside?: () => void;
		/** The ⋯ menu. */
		more?: FileDialogMenuItem[];
		onmore?: (id: string) => void;
		onclose: () => void;
		facts: FileDialogFacts;
		uses?: FileDialogUse[];
		onuse?: (id: string) => void;
		oncopy?: () => void;
		download?: { href: string; name: string };
		/** The file itself: an editor, a preview. */
		children: Snippet;
	}

	let { name, location, kind, mode, onmode, dirty = false, saving = false, onsave, onbeside, more = [], onmore, onclose, facts, uses = [], onuse, oncopy, download, children }: Props = $props();

	let moreButton = $state<HTMLElement>();
	let menuOpen = $state(false);

	function keydown(event: KeyboardEvent) {
		if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "s") return;
		event.preventDefault();
		if (onsave && dirty && !saving) onsave();
	}
</script>

{#snippet label(text: string)}
	<h3 class="m-0 text-small font-semibold text-fg">{text}</h3>
{/snippet}

<Modal label={name} width={860} height={760} sheet {onclose} data-file-dialog={location}>
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="flex min-h-0 flex-1 flex-col" onkeydown={keydown}>
		<header class="flex flex-none items-center gap-2 border-b border-line py-2 pl-4 pr-2 max-sm:flex-wrap" data-window-handle>
			<Icon name="file" size={18} class="flex-none text-fg-muted" />
			<div class="flex min-w-0 flex-1 flex-col">
				<h2 class="m-0 truncate text-body font-semibold" data-file-dialog-name>{name}</h2>
				<span class="truncate font-mono text-small text-fg-muted" data-file-dialog-where>{location}{kind ? ` · ${kind}` : ""}</span>
			</div>
			{#if onmode}
				<span class="flex flex-none" data-file-dialog-mode={mode}>
					<Segmented label="Preview or edit" items={[{ value: "preview", label: "Preview" }, { value: "edit", label: "Edit" }]} value={mode} onchange={(value) => onmode(value as "preview" | "edit")} />
				</span>
			{/if}
			{#if dirty}<span class="inline-flex flex-none items-center gap-1 text-small font-medium text-warn-text" data-file-dialog-unsaved><span class="size-1.5 rounded-full bg-warn-text"></span>Unsaved</span>{/if}
			{#if onsave}
				<Button size="sm" variant="secondary" class="flex-none" loading={saving} disabled={!dirty} label="Save (⌘S)" onclick={onsave}>
					{#if !saving}<Icon name="check" size={14} />{/if}Save<Kbd>⌘S</Kbd>
				</Button>
			{/if}
			{#if onbeside}<span class="flex flex-none" data-file-dialog-beside><IconButton label="Open beside" onclick={onbeside}><Icon name="panel-right" size={16} /></IconButton></span>{/if}
			{#if more.length && onmore}
				<span class="flex flex-none" bind:this={moreButton} data-file-dialog-more><IconButton label="More" active={menuOpen} onclick={() => (menuOpen = !menuOpen)}><Icon name="dots" size={16} /></IconButton></span>
			{/if}
			<span class="flex flex-none" data-file-dialog-close><IconButton label="Close" onclick={onclose}><Icon name="close" size={16} /></IconButton></span>
		</header>

		<div class="flex min-h-0 flex-1 max-sm:flex-col">
			<div class="relative flex min-h-0 min-w-0 flex-1 flex-col" data-file-dialog-body>{@render children()}</div>
			<aside class="flex w-[230px] flex-none flex-col gap-4 overflow-y-auto border-l border-line bg-surface p-4 text-small max-sm:w-auto max-sm:border-l-0 max-sm:border-t" aria-label="About the file" data-file-dialog-aside>
				<section class="flex flex-col gap-1">{@render label("Where")}<p class="m-0 text-fg-muted" data-file-dialog-fact="where">{facts.where}</p></section>
				{#if facts.edited}<section class="flex flex-col gap-1">{@render label("Edited")}<p class="m-0 text-fg-muted" data-file-dialog-fact="edited">{facts.edited}</p></section>{/if}
				{#if facts.refs?.length}
					<section class="flex flex-col items-start gap-1.5" data-file-dialog-fact="refs">
						{@render label("Referenced in")}
						{#each facts.refs as ref (ref.id)}
							<span class="inline-flex h-6 min-w-0 max-w-full items-center gap-1.5 rounded-full border border-line bg-bg px-2 text-fg"><Icon name={ref.icon} size={12} class="flex-none text-fg-muted" /><span class="truncate">{ref.label}</span></span>
						{/each}
					</section>
				{/if}
				{#if facts.openNow}<section class="flex flex-col gap-1">{@render label("Open now")}<p class="m-0 text-fg-muted" data-file-dialog-fact="open-now">{facts.openNow}</p></section>{/if}
			</aside>
		</div>

		<footer class="flex flex-none flex-wrap items-center gap-2 border-t border-line px-4 py-2.5" data-file-dialog-foot>
			{#if uses.length && onuse}
				<span class="text-small text-fg-muted">Use it:</span>
				{#each uses as use, i (use.id)}
					<span class="flex" data-file-use={use.id}>
						<Button size="sm" variant={i === 0 ? "primary" : "secondary"} onclick={() => onuse(use.id)}>
							<Icon name={use.icon} size={14} />{use.label}{#if use.detail}<span class="font-normal opacity-80">· {use.detail}</span>{/if}
						</Button>
					</span>
				{/each}
			{/if}
			<span class="ml-auto flex items-center gap-1">
				{#if oncopy}<span class="flex" data-file-copy-path><IconButton label="Copy path" onclick={oncopy}><Icon name="copy" size={16} /></IconButton></span>{/if}
				{#if download}
					<a class="grid size-8 place-items-center rounded-control text-fg-muted hover:bg-surface-hover hover:text-fg" href={download.href} download={download.name} aria-label="Download" title="Download" data-file-download><Icon name="download" size={16} /></a>
				{/if}
			</span>
		</footer>
	</div>
</Modal>

{#if menuOpen && onmore}
	<Menu anchor={moreButton ?? null} placement="bottom-end" label="More for the file" onclose={() => (menuOpen = false)}>
		{#each more as item (item.id)}
			<MenuItem
				onselect={() => {
					menuOpen = false;
					onmore(item.id);
				}}
			>
				{#snippet leading()}{#if item.icon}<Icon name={item.icon} size={14} />{/if}{/snippet}
				{item.label}
			</MenuItem>
		{/each}
	</Menu>
{/if}
