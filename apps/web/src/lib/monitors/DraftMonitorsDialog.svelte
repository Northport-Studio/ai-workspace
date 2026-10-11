<script lang="ts">
	/*
	 * "Set up monitors": which repositories, what to look for, the tab the drafts go on, and one optional line. It starts
	 * a turn of the workspace agent on that tab. The chat shows one sentence (the API writes it: what was asked and
	 * where it goes, with the optional line); the fixed drafting instructions go to the agent with the turn, with the
	 * monitors the workspace already has, so it drafts only what is missing. Each repository says here what was already
	 * written from it. Nothing runs until a person turns a draft on.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { Button, DialogBody, DialogFooter, DialogHeader, DraftMonitorsForm, Modal, type DraftKind } from "@yard/shared/ui";
	import { api, unwrap } from "#lib/api.ts";
	import { tabName } from "#lib/state/sheets.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { kindCounts } from "./draft-text.ts";
	import { monitorsOf } from "./store.svelte.ts";
	import type { DraftMonitorsRequest } from "./ui.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		request: DraftMonitorsRequest;
		onclose: () => void;
	}

	let { session, request, onclose }: Props = $props();

	const FIRST = "first";
	const base = $derived(`/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}`);
	let repos = $state.raw<{ id: string; slug: string; label: string }[]>([]);
	let loading = $state(true);
	let picked = $state.raw<ReadonlySet<string>>(new Set());
	let kinds = $state.raw<ReadonlySet<DraftKind>>(new Set(["flow", "cron", "environment"]));
	let note = $state("");
	let busy = $state(false);
	let error = $state<string | null>(null);

	// What the workspace already has, drafts included: each repository says what was written from it.
	const store = $derived(session.workspace ? monitorsOf(session.workspace.id) : null);
	$effect(() => store?.use(["flows", "cron", "environments"]));
	const existing = $derived([
		...(store?.flows ?? []).map((m) => ({ kind: "flow" as const, sources: m.sources })),
		...(store?.cron ?? []).map((m) => ({ kind: "cron" as const, sources: m.sources })),
		...(store?.environments ?? []).map((m) => ({ kind: "environment" as const, sources: m.sources })),
	]);
	const listed = $derived(repos.map((repo) => ({ ...repo, has: kindCounts(existing.filter((m) => m.sources.some((source) => source.repoId === repo.id))) })));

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
</script>

<Modal width={520} label="Set up monitors" sheet {onclose} data-draft-monitors-dialog="open">
	<DialogHeader title="Set up monitors from your repositories" description={`The workspace agent reads the code and ${existing.length ? `the ${existing.length === 1 ? "monitor" : `${existing.length} monitors`} you already have` : "what you already have"}, then puts drafts of what is missing on a board. You review and edit them there; nothing runs until you turn a draft on.`} />
	<DialogBody>
		<DraftMonitorsForm repos={listed} {picked} {kinds} {tabs} {tab} {note} {loading} disabled={busy} onrepos={(next) => (picked = next)} onkinds={(next) => (kinds = next)} ontab={(value) => (tab = value)} onnote={(value) => (note = value)} onenter={() => void draft()} />
		{#if error}<p class="m-0 text-small text-danger-text" role="alert">{error}</p>{/if}
		{#if !session.runnerOnline}<p class="m-0 text-small text-fg-muted">The runner is offline: the agent starts once it is back.</p>{/if}
	</DialogBody>
	<DialogFooter>
		<Button variant="secondary" disabled={busy} onclick={onclose}>Cancel</Button>
		<Button variant="primary" loading={busy} disabled={!ready || busy || loading} onclick={() => void draft()}>Draft monitors</Button>
	</DialogFooter>
</Modal>
