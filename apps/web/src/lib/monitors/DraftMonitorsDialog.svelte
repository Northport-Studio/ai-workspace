<script lang="ts">
	/*
	 * "Draft monitors": which repositories, what to look for, the tab the drafts go on, and one optional line. It starts
	 * a turn of the workspace agent on that tab. The chat shows one sentence (the API writes it: what was asked and
	 * where it goes, with the optional line); the fixed drafting instructions go to the agent with the turn. Nothing
	 * runs until a person turns a draft on. "Set one up by hand" leads to the dialogs that make a live monitor.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { Button, DialogBody, DialogFooter, DialogHeader, DraftMonitorsForm, Menu, MenuItem, Modal, type DraftKind } from "@yard/shared/ui";
	import { api, unwrap } from "#lib/api.ts";
	import { tabName } from "#lib/state/sheets.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import type { DraftMonitorsRequest } from "./ui.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		request: DraftMonitorsRequest;
		/** "Set one up by hand": a flow, an imported flow, a cron monitor or an environment, made live as before. */
		onhand: (kind: "flow" | "import" | "cron" | "environment") => void;
		onclose: () => void;
	}

	let { session, request, onhand, onclose }: Props = $props();

	const FIRST = "first";
	const base = $derived(`/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}`);
	let repos = $state.raw<{ id: string; slug: string; label: string }[]>([]);
	let loading = $state(true);
	let picked = $state.raw<ReadonlySet<string>>(new Set());
	let kinds = $state.raw<ReadonlySet<DraftKind>>(new Set(["flow", "cron", "environment"]));
	let note = $state("");
	let busy = $state(false);
	let error = $state<string | null>(null);
	let handAnchor = $state<HTMLElement | null>(null);

	// The tabs this person may change, as "Dev, tab Monitors".
	const tabs = $derived(
		(session.sheets?.items ?? [])
			.filter((sheet) => sheet.role !== "viewer")
			.map((sheet) => ({ value: sheet.id ?? FIRST, label: `${session.sheets?.boardOf(sheet.id)?.name ?? "Board"}, tab ${tabName(sheet)}` })),
	);
	// The tab asked for, else the open one on a board, else the first tab of the first board.
	const wanted = untrack(() => (request.sheetId !== undefined ? request.sheetId : session.view === "canvas" ? session.sheetId : null));
	let tab = $state(wanted ?? FIRST);
	$effect(() => {
		if (tabs.length && !tabs.some((option) => option.value === tab)) tab = tabs[0]!.value;
	});

	$effect(() => {
		const ws = session.workspace?.id;
		if (!ws) return;
		untrack(() => {
			void unwrap(api.GET("/v1/workspaces/{ws}/repos", { params: { path: { ws } } }))
				.then((result) => {
					repos = result.repos.map((item) => ({ id: item.repo.id, slug: item.repo.slug, label: item.repo.fullName }));
					const asked = request.repoIds?.filter((id) => repos.some((repo) => repo.id === id));
					picked = new Set(asked?.length ? asked : repos.map((repo) => repo.id));
				})
				.catch((err: Error) => (error = `The repositories could not be read: ${err.message}`))
				.finally(() => (loading = false));
		});
	});

	const ready = $derived(picked.size > 0 && kinds.size > 0 && tabs.length > 0);

	async function draft() {
		if (!ready || busy) return;
		busy = true;
		error = null;
		const sheetId = tab === FIRST ? null : tab;
		const place = tabs.find((option) => option.value === tab)?.label ?? "the board";
		try {
			// A normal message in this person's own workspace chat, on the chosen tab.
			const chats = session.chats.tabs(null);
			if (!chats.loaded) await chats.load();
			if (!chats.mineId) throw new Error("Your chat in this workspace could not be opened.");
			chats.select(chats.mineId);
			const chat = session.chats.controller(chats.mineId, null);
			const sent = await chat.send("Draft monitors", { sheetId, draftMonitors: { repos: repos.filter((repo) => picked.has(repo.id)).map((repo) => repo.slug), kinds: [...kinds], ...(note.trim() ? { note: note.trim() } : {}) } });
			if (!sent) throw new Error(chat.problem?.message ?? "The agent could not be asked.");
			onclose();
			session.layout.setRightOpen(true);
			const there = session.view === "canvas" && (session.sheetId ?? null) === sheetId;
			session.toast(`The agent is drafting monitors on ${place}. They show there as drafts.`, "default", there ? undefined : { label: "Open board", run: () => void goto(sheetId ? `${base}?sheet=${sheetId}` : base) });
		} catch (err) {
			error = (err as Error).message || "That did not work.";
		} finally {
			busy = false;
		}
	}

	function hand(kind: "flow" | "import" | "cron" | "environment") {
		handAnchor = null;
		onhand(kind);
	}
</script>

<Modal width={520} label="Draft monitors" sheet {onclose} data-draft-monitors-dialog="open">
	<DialogHeader title="Draft monitors from your repositories" description="The workspace agent reads the code and puts drafts on a board. Nothing runs until you turn a draft on." />
	<DialogBody>
		<DraftMonitorsForm {repos} {picked} {kinds} {tabs} {tab} {note} {loading} disabled={busy} onrepos={(next) => (picked = next)} onkinds={(next) => (kinds = next)} ontab={(value) => (tab = value)} onnote={(value) => (note = value)} onenter={() => void draft()} />
		{#if error}<p class="m-0 text-small text-danger-text" role="alert">{error}</p>{/if}
		{#if !session.runnerOnline}<p class="m-0 text-small text-fg-muted">The runner is offline: the agent starts once it is back.</p>{/if}
	</DialogBody>
	<DialogFooter>
		<Button variant="secondary" disabled={busy} onclick={(event) => (handAnchor = handAnchor ? null : (event.currentTarget as HTMLElement))}>Set one up by hand</Button>
		<Button variant="primary" loading={busy} disabled={!ready || busy || loading} onclick={() => void draft()}>Draft monitors</Button>
	</DialogFooter>
</Modal>

{#if handAnchor}
	<Menu anchor={handAnchor} placement="top-start" width={240} label="Set one up by hand" onclose={() => (handAnchor = null)}>
		<MenuItem onselect={() => hand("flow")}><span data-by-hand="flow">Flow</span></MenuItem>
		<MenuItem onselect={() => hand("import")}><span data-by-hand="import">Flow, imported from curl or OpenAPI</span></MenuItem>
		<MenuItem onselect={() => hand("cron")}><span data-by-hand="cron">Cron monitor</span></MenuItem>
		<MenuItem onselect={() => hand("environment")}><span data-by-hand="environment">Environment</span></MenuItem>
	</Menu>
{/if}
