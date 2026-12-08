<script lang="ts">
	/*
	 * "Set up monitors": which repositories, what to look for, the tab the drafts go on, and one optional line. It starts
	 * a turn of the workspace agent on that tab, in a chat of its own. The chat shows one sentence (the API writes it:
	 * what was asked and where it goes, with the optional line); the fixed drafting instructions go to the agent with
	 * the turn, with the monitors the workspace already has, so it drafts only what is missing. Each repository says
	 * here what was already written from it. Nothing runs until a person turns a draft on.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { Button, DialogBody, DialogFooter, DialogHeader, DraftMonitorsForm, Modal, type DraftKind } from "@yard/shared/ui";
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
	// The workspace's repositories, kept by the session.
	const sources = $derived(session.sources);
	$effect(() => sources?.use());
	const repos = $derived((sources?.repos ?? []).map((item) => ({ id: item.repo.id, slug: item.repo.slug, label: item.repo.fullName })));
	const loading = $derived(!sources?.loaded);
	const loadError = $derived(sources?.error ? `The repositories could not be read: ${sources.error}` : null);
	let picked = $state.raw<ReadonlySet<string>>(new Set()); // ui-state: the form's choice
	let kinds = $state.raw<ReadonlySet<DraftKind>>(new Set(["flow", "cron", "environment"])); // ui-state: the form's choice
	let note = $state(""); // ui-state: the form's draft
	let busy = $state(false); // ui-state: the request is under way
	let error = $state<string | null>(null); // ui-state: why the last submit failed

	// What the workspace already has, drafts included: each repository says what was written from it.
	const store = $derived(session.workspace ? monitorsOf(session.workspace.id) : null);
	$effect(() => store?.use(["flows", "cron", "environments"]));
	const existing = $derived([
		...(store?.flows ?? []).map((m) => ({ kind: "flow" as const, sources: m.sources })),
		...(store?.cron ?? []).map((m) => ({ kind: "cron" as const, sources: m.sources })),
		...(store?.environments ?? []).map((m) => ({ kind: "environment" as const, sources: m.sources })),
	]);
	const listed = $derived(repos.map((repo) => ({ ...repo, has: kindCounts(existing.filter((m) => m.sources.some((source) => source.repoId === repo.id))) })));

	// The documents this person may change: the workspace's own ("Docs") and its canvases.
	const tabs = $derived(
		(session.sheets?.items ?? [])
			.filter((sheet) => sheet.role !== "viewer" && (sheet.id === null || sheet.kind === "canvas"))
			.map((sheet) => ({ value: sheet.id ?? FIRST, label: sheet.id ? sheet.name : "Docs" })),
	);
	// The one asked for, else the canvas on screen, else the workspace's own.
	const wanted = untrack(() => (request.sheetId !== undefined ? request.sheetId : session.view === "canvas" ? session.sheetId : null));
	let tab = $state(wanted ?? FIRST); // ui-state: the form's choice, from where the dialog opened
	$effect(() => {
		if (tabs.length && !tabs.some((option) => option.value === tab)) tab = tabs[0]!.value;
	});

	// Once the repositories are known: the ones asked for, else all of them.
	let seeded = false;
	$effect(() => {
		if (loading || seeded) return;
		seeded = true;
		untrack(() => {
			const asked = request.repoIds?.filter((id) => repos.some((repo) => repo.id === id));
			picked = new Set(asked?.length ? asked : repos.map((repo) => repo.id));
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
			// A project of its own, reading the repositories chosen; the drafts land on the chosen tab.
			const chosen = repos.filter((repo) => picked.has(repo.id));
			const made = await session.askNewProject("Draft monitors", { title: "Draft monitors", open: false, repos: chosen.map((repo) => ({ repoId: repo.id, mode: "readonly" as const })), send: { sheetId, draftMonitors: { repos: chosen.map((repo) => repo.slug), kinds: [...kinds], ...(note.trim() ? { note: note.trim() } : {}) } } });
			if (!made) throw new Error("The agent could not be asked.");
			onclose();
			const there = session.view === "canvas" && (session.sheetId ?? null) === sheetId;
			session.toast(`The agent is drafting monitors on ${place}. They show there as drafts.`, "default", there ? undefined : { label: "Open canvas", run: () => void goto(sheetId ? `${base}?sheet=${sheetId}` : base) });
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
		{#if error ?? loadError}<p class="m-0 text-small text-danger-text" role="alert">{error ?? loadError}</p>{/if}
		{#if !session.runnerOnline}<p class="m-0 text-small text-fg-muted">The computer is offline: the agent starts once it is back.</p>{/if}
	</DialogBody>
	<DialogFooter>
		<Button variant="secondary" disabled={busy} onclick={onclose}>Cancel</Button>
		<Button variant="primary" loading={busy} disabled={!ready || busy || loading} onclick={() => void draft()}>Draft monitors</Button>
	</DialogFooter>
</Modal>
