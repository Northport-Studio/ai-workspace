<script lang="ts">
	/*
	 * The overview page of a sidebar section (Docs, Prototypes, Investigate): its items as cards with a preview, a
	 * search field, "New …" which starts the composer in the section's mode (a doc: a new doc on the first board),
	 * and each card's ⋯ menu, the same as the sidebar row's.
	 */
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { NavItemMenu, SectionOverview, type IconName } from "@yard/shared/ui";
	import { untrack } from "svelte";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { canvasRows, docRows, investigationRows, prototypeRows, type OverviewRow } from "./overview-items.ts";
	import { NavItemActions } from "./nav-items.svelte.ts";
	import { tabHref } from "./places.ts";

	interface Props {
		kind: "docs" | "prototypes" | "canvases" | "investigate";
	}
	let { kind }: Props = $props();

	const COPY: Record<Props["kind"], { title: string; icon: IconName; lead: string; newLabel: string; empty: string }> = {
		docs: { title: "Docs", icon: "file-text", lead: "Write things down with the agent: every doc of the workspace, across boards.", newLabel: "New doc", empty: "No docs yet. A doc is a page you and the agent write together." },
		prototypes: { title: "Prototypes", icon: "monitor", lead: "Mock-ups of a change on your product's own pages, refined round by round.", newLabel: "New prototype", empty: "No prototypes yet. Describe a page or a change and the agent mocks it up." },
		canvases: { title: "Canvases", icon: "grid", lead: "Free-form boards of blocks you and the agent arrange: every canvas of the workspace.", newLabel: "New canvas", empty: "No canvases yet. A canvas is an open surface for blocks, notes and sketches." },
		investigate: { title: "Investigate", icon: "search", lead: "Questions the agent looks into for you, with what it found.", newLabel: "New investigation", empty: "No investigations yet. Ask a question and the agent looks into it." },
	};

	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const workspace = $derived(session.workspace!);
	const copy = $derived(COPY[kind]);
	const items = $derived(new NavItemActions(session, base, (href) => goto(href)));
	const rows = $derived<OverviewRow[]>(kind === "docs" ? docRows(session, base) : kind === "prototypes" ? prototypeRows(session, base) : kind === "canvases" ? canvasRows(session, base) : investigationRows(session, base));
	const byId = $derived(new Map(rows.map((row) => [row.card.id, row])));
	let query = $state("");

	$effect(() => {
		kind;
		untrack(() => {
			session.setView(kind);
			void session.sheets?.loadItems();
		});
	});

	/** A doc is added on the first board: it is opened, the doc made, then shown. */
	async function newDoc() {
		const first = session.sheets?.firstBoard;
		const tab = first ? session.sheets?.tabsOf(first.id)[0] : undefined;
		await goto(tab?.id ? `${base}?sheet=${encodeURIComponent(tab.id)}` : base);
		for (let i = 0; i < 80; i++) {
			const screen = session.board;
			if (screen && !screen.board.readOnly) {
				const made = screen.board.addDoc();
				if (made) screen.board.open(made.id);
				return;
			}
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		session.toast("The board did not open, so the doc was not made.", "error");
	}
	/** A canvas is added on the first board and opened at once. */
	async function newCanvas() {
		const first = session.sheets?.firstBoard;
		if (!first || !session.sheets) return;
		try {
			const made = await session.sheets.create("Canvas", first.id, "canvas");
			await goto(tabHref(base, made.id));
		} catch (error) {
			session.toast(error instanceof Error ? error.message : "The canvas could not be created", "error");
		}
	}
	const onnew = $derived(!session.canEdit ? undefined : kind === "docs" ? () => void newDoc() : kind === "canvases" ? () => void newCanvas() : () => session.work?.start({ mode: kind === "prototypes" ? "prototype" : "investigate" }));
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
	{#snippet itemMenu({ item, anchor, onclose })}
		{@const row = byId.get(item.id)}
		{#if row}
			{@const model = items.menu(row.board, row.nav)}
			<NavItemMenu {anchor} title={row.nav.title} icon={row.nav.icon} {onclose} {...model} />
		{/if}
	{/snippet}
</SectionOverview>
