<script lang="ts">
	/*
	 * The doc's formatting bar (Pane's `.p-edtoolbar`), sticky over the text, on one row. It leads with one compact
	 * block control (a `.p-select` button opening a Pane menu): the block kinds, and only in a callout its tone, only in
	 * a code block its language. Then undo and redo, the marks, the lists, table and divider; at the end the shortcuts
	 * sheet (?) and Ask about this doc (⌘J). Quote, callout and code block are in the block control (and the / menu).
	 * At 1024px and up the bar fits its column: when the column is narrow, undo, redo, table and divider step out (⌘Z,
	 * the / menu). Below 1024px every button stays and the bar scrolls sideways.
	 */
	import { Icon, Menu, MenuDivider, MenuItem, toolbarMove } from "@yard/shared/ui";
	import { BLOCK_COMMANDS, CALLOUT_LABEL, CALLOUT_TONES, CODE_LANGUAGES, docCommand, type DocCommandId, type DocEditorState } from "#lib/editor/doc-commands.ts";

	interface Props {
		state: DocEditorState | null;
		editable: boolean;
		oncommand: (id: DocCommandId, arg?: string) => void;
		onshortcuts: () => void;
		onask?: (() => void) | null;
		/** Esc in the bar: back to the text. */
		onescape?: () => void;
	}

	let { state: editor, editable, oncommand, onshortcuts, onask = null, onescape }: Props = $props();

	const BUTTONS: DocCommandId[] = ["undo", "redo", "bold", "italic", "strike", "code", "link", "bulletList", "orderedList", "taskList", "table", "divider"];
	const GROUP: Partial<Record<DocCommandId, string>> = { bulletList: "list", orderedList: "list", taskList: "list" };
	/** Step out of a narrow bar on a wide screen: each has a key or a / menu row. */
	const SPARE = new Set<DocCommandId>(["undo", "redo", "table", "divider"]);

	const buttons = $derived(
		BUTTONS.map((id) => {
			const command = docCommand(id);
			return {
				id,
				label: command.label,
				icon: command.icon,
				group: GROUP[id] ?? command.group,
				tip: command.shortcut ? `${command.label} (${command.shortcut})` : command.label,
				pressed: command.group === "history" || command.group === "insert" ? undefined : !!editor?.active.has(id),
				disabled: !editable || (id === "table" && !!editor?.active.has("table")) || (id === "link" && !editor?.selection && !editor?.active.has("link")),
			};
		}),
	);

	const block = $derived(editor?.block ?? "paragraph");
	const language = $derived(editor?.language ?? null);
	const tone = $derived(editor?.tone ?? null);
	/** What the control reads: the block, and its tone or language when it has one ("Callout · Warning"). */
	const detail = $derived(tone ? CALLOUT_LABEL[tone] : language !== null ? language || "Plain text" : null);

	let menuOpen = $state(false); // ui-state: the block menu is open
	let trigger = $state<HTMLButtonElement | null>(null); // ui-state: the control the menu hangs off
	let bar = $state<HTMLElement>(); // ui-state: the bar, for roving focus

	const controls = () => [...(bar?.querySelectorAll<HTMLElement>("[data-tb]") ?? [])].filter((el) => el.offsetParent !== null);

	function keydown(event: KeyboardEvent) {
		if (event.key === "Escape" && onescape) {
			event.preventDefault();
			onescape();
			return;
		}
		const list = controls();
		const from = list.indexOf(document.activeElement as HTMLElement);
		if (from < 0) return;
		const next = toolbarMove(event.key, from, list.length);
		if (next < 0) return;
		event.preventDefault();
		list[next]?.focus();
	}
</script>

<div class="bar" data-doc-toolbar>
	<div class="p-edtoolbar" role="toolbar" aria-label="Doc formatting" tabindex="-1" bind:this={bar} onkeydown={keydown}>
		<button
			bind:this={trigger}
			type="button"
			class="p-select kind"
			data-tb
			tabindex="0"
			aria-haspopup="menu"
			aria-expanded={menuOpen}
			aria-label="Block type: {docCommand(block).label}{detail ? `, ${detail}` : ''}"
			disabled={!editable}
			data-doc-block={block}
			onclick={() => (menuOpen = !menuOpen)}
		>
			<Icon name={docCommand(block).icon} size={14} class="p-i" />
			<span class="p-select-value">{docCommand(block).label}{#if detail}<span class="detail">· {detail}</span>{/if}</span>
			<Icon name="chevron-down" size={14} class="p-i" />
		</button>
		<span class="p-vsep"></span>
		{#each buttons as button, i (button.id)}
			{#if i > 0 && button.group !== buttons[i - 1]?.group}<span class={["p-vsep", { spare: button.id === "table" || button.id === "bold" }]}></span>{/if}
			<button
				type="button"
				class={["p-ib", { spare: SPARE.has(button.id) }]}
				data-tb
				tabindex="-1"
				aria-label={button.label}
				aria-pressed={button.pressed}
				data-tip={button.tip}
				disabled={button.disabled}
				onclick={() => oncommand(button.id)}><Icon name={button.icon} size={15} class="p-i" /></button
			>
		{/each}
		<span class="p-right">
			<button type="button" class="p-ib" data-tb tabindex="-1" aria-label="Keyboard shortcuts" data-tip="Keyboard shortcuts (?)" data-doc-shortcuts onclick={onshortcuts}><Icon name="keyboard" size={15} class="p-i" /></button>
			{#if onask}
				<button type="button" class="p-tbtn agent" data-tb tabindex="-1" data-doc-ask onclick={onask}><Icon name="bot" class="p-i" />Ask<span class="p-shortcut">⌘J</span></button>
			{/if}
		</span>
	</div>
</div>

{#if menuOpen}
	<Menu anchor={trigger} label="Block type" onclose={() => (menuOpen = false)} data={{ "data-doc-block-menu": "" }}>
		{#each BLOCK_COMMANDS as id (id)}
			<MenuItem icon={docCommand(id).icon} checked={block === id} shortcut={docCommand(id).shortcut} onselect={() => oncommand(id)}>{docCommand(id).label}</MenuItem>
		{/each}
		{#if tone}
			<MenuDivider />
			<div class="p-mhead">Callout tone</div>
			{#each CALLOUT_TONES as each (each)}
				<MenuItem checked={tone === each} onselect={() => oncommand("callout", each)}>
					{#snippet leading()}<span class={["swatch", each]} aria-hidden="true"></span>{/snippet}
					{CALLOUT_LABEL[each]}
				</MenuItem>
			{/each}
		{/if}
		{#if language !== null}
			<MenuDivider />
			<MenuItem icon="code-xml" hint={language || "Plain text"} submenuLabel="Code language">
				Language
				{#snippet submenu()}
					{#if !(CODE_LANGUAGES as readonly string[]).includes(language)}<MenuItem checked onselect={() => oncommand("codeBlock", language)}>{language}</MenuItem>{/if}
					{#each CODE_LANGUAGES as each (each)}
						<MenuItem checked={language === each} onselect={() => oncommand("codeBlock", each)}>{each || "Plain text"}</MenuItem>
					{/each}
				{/snippet}
			</MenuItem>
		{/if}
	</Menu>
{/if}

<style>
	/* It stays over the text as the doc scrolls under it. */
	.bar {
		position: sticky;
		top: calc(-1 * var(--s5));
		z-index: 3;
		margin: 0 calc(-1 * var(--s2)) var(--s4);
		background: var(--bg);
		container-type: inline-size;
	}
	/* One row, always: what does not fit scrolls sideways (below 1024px) rather than taking a second row. */
	.bar .p-edtoolbar {
		border-radius: 0;
		flex-wrap: nowrap;
		overflow-x: auto;
		scrollbar-width: none;
	}
	.bar .p-edtoolbar > :global(*) {
		flex: none;
	}
	/* The block control: as Pane's toolbar select, sized to what it reads. */
	.kind {
		min-width: 96px;
		max-width: 180px;
		color: var(--text);
		cursor: default;
	}
	.kind .detail {
		margin-left: 4px;
		color: var(--text-3);
	}
	.bar .p-edtoolbar :global(.p-right) {
		padding-left: var(--s2);
	}
	.kind:disabled {
		opacity: 0.55;
	}
	.swatch {
		width: 10px;
		height: 10px;
		flex: none;
		border-radius: var(--r-1);
		background: var(--info-soft);
		box-shadow: inset 0 0 0 1px var(--info);
	}
	.swatch.tip {
		background: var(--success-soft);
		box-shadow: inset 0 0 0 1px var(--success);
	}
	.swatch.important {
		background: var(--accent-soft);
		box-shadow: inset 0 0 0 1px var(--accent);
	}
	.swatch.warning {
		background: var(--warning-soft);
		box-shadow: inset 0 0 0 1px var(--warning);
	}
	.swatch.caution {
		background: var(--danger-soft);
		box-shadow: inset 0 0 0 1px var(--danger);
	}
	/* A wide screen keeps the bar to its column: a narrow column lets the spare buttons go. */
	@media (min-width: 1024px) {
		@container (max-width: 620px) {
			.spare {
				display: none;
			}
		}
	}
	@media (max-width: 640px) {
		.bar {
			top: calc(-1 * var(--s4));
			margin: 0 calc(-1 * var(--s3)) var(--s3);
		}
		/* A phone keeps its thumb-sized buttons, and the bar its height. */
		.bar .p-edtoolbar {
			height: 44px;
		}
		.bar .p-edtoolbar :global(.p-ib) {
			width: 34px;
			height: 34px;
		}
		.bar .p-edtoolbar :global(.p-right) {
			margin-left: var(--s2);
		}
	}
</style>
