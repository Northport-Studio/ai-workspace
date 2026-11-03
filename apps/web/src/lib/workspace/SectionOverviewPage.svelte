<script lang="ts">
	import { newDoc } from "./new-doc.ts";
	/*
	 * The overview page of a sidebar section (Docs, Prototypes, Canvases): its items as cards with a preview, a
	 * search field, "New …" which starts the composer in the section's mode (a doc: a new doc of the workspace),
	 * and each card's ⋯ menu, the same as the sidebar row's.
	 */
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Button, DialogFooter, Modal, NavItemMenu, SectionOverview, TextField, type IconName } from "@yard/shared/ui";
	import { untrack } from "svelte";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { canvasRows, docRows, prototypeRows, type OverviewRow } from "./overview-items.ts";
	import { NavItemActions } from "./nav-items.svelte.ts";
	import { tabHref } from "./places.ts";

	interface Props {
		kind: "docs" | "prototypes" | "canvases";
		session: WorkspaceSession;
	}
	let { kind, session }: Props = $props();

	const COPY: Record<Props["kind"], { title: string; icon: IconName; lead: string; newLabel: string; empty: string }> = {
		docs: { title: "Docs", icon: "file-text", lead: "Write things down with the agent: every doc of the workspace.", newLabel: "New doc", empty: "No docs yet. A doc is a page you and the agent write together." },
		prototypes: { title: "Prototypes", icon: "monitor", lead: "Mock-ups of a change on your product's own pages, refined round by round.", newLabel: "New prototype", empty: "No prototypes yet. Describe a page or a change and the agent mocks it up." },
		canvases: { title: "Canvases", icon: "grid", lead: "Free-form spaces of blocks you and the agent arrange: every canvas of the workspace.", newLabel: "New canvas", empty: "No canvases yet. A canvas is an open surface for blocks, notes and sketches." },
	};

	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const workspace = $derived(session.workspace!);
	const copy = $derived(COPY[kind]);
	const items = $derived(new NavItemActions(session, base, (href) => goto(href)));
	const rows = $derived<OverviewRow[]>(kind === "docs" ? docRows(session, base) : kind === "prototypes" ? prototypeRows(session, base) : canvasRows(session, base));
	const byId = $derived(new Map(rows.map((row) => [row.card.id, row])));
	let query = $state("");
	/** The card whose Rename was chosen: a card has no field to type in, so a small dialog asks for the name. */
	let renaming = $state.raw<{ row: OverviewRow; title: string } | null>(null);

	function saveRename() {
		const title = renaming?.title.trim();
		if (renaming && title && title !== renaming.row.nav.title) items.rename(renaming.row.nav, title);
		if (title) renaming = null;
	}

	$effect(() => {
		kind;
		untrack(() => {
			session.setView(kind);
			void session.sheets?.loadLibrary();
		});
	});

	/** A canvas is added and opened at once. */
	async function newCanvas() {
		if (!session.sheets) return;
		try {
			const made = await session.sheets.create("Canvas");
			await goto(tabHref(base, made.id));
		} catch (error) {
			session.toast(error instanceof Error ? error.message : "The canvas could not be created", "error");
		}
	}
	const onnew = $derived(!session.canEdit ? undefined : kind === "docs" ? () => void newDoc(session, base) : kind === "canvases" ? () => void newCanvas() : () => session.work?.start({ mode: "prototype" }));
</script>

<svelte:head><title>{copy.title} · {workspace.name} · Yard</title></svelte:head>

<SectionOverview
	kind={kind}
	title={copy.title}
	icon={copy.icon}
	lead={copy.lead}
	items={rows.map((row) => row.card)}
	newLabel={copy.newLabel}
	{onnew}
	empty={copy.empty}
	loading={!session.sheets?.loaded}
	bind:query
	imageSrc={(path) => session.fileUrl(path)}
	onopen={(href) => void goto(href)}
>
	{#snippet itemMenu({ item, anchor, point, onclose })}
		{@const row = byId.get(item.id)}
		{#if row}
			{@const model = items.menu(row.nav, () => (renaming = { row, title: row.nav.untitled ? "" : row.nav.title }))}
			<NavItemMenu {anchor} {point} href={row.nav.href} title={row.nav.title} icon={row.nav.icon} {onclose} {...model} />
		{/if}
	{/snippet}
</SectionOverview>

{#if renaming}
	<Modal width={420} label="Rename" onclose={() => (renaming = null)}>
		<div class="flex flex-col gap-[14px] p-[20px]" data-dialog="overview-rename">
			<h2 class="m-0 text-body font-semibold">Rename</h2>
			<TextField value={renaming.title} name="overview-rename" label="Name" autofocus oninput={(title) => renaming && (renaming = { ...renaming, title })} onenter={saveRename} />
			<DialogFooter>
				<Button variant="ghost" onclick={() => (renaming = null)}>Cancel</Button>
				<Button variant="primary" disabled={!renaming.title.trim()} onclick={saveRename}>Rename</Button>
			</DialogFooter>
		</div>
	</Modal>
{/if}
