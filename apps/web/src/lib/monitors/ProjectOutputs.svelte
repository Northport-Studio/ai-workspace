<script lang="ts">
	/*
	 * "Made by this project", for the project page: the monitors the project's agent made that are not merged yet,
	 * with the files each came from, and "Merge N into the workspace" onto a board tab (a secondary button: the page's
	 * one primary is in the Spec section's footer). `MonitorOutputs` draws it;
	 * the state is `ProjectOutputs` (`outputs.svelte.ts`).
	 *
	 * Mount it under the section's heading: <ProjectOutputs {session} outputs={project.outputs} />; the project page
	 * makes the state (one per workspace and project).
	 */
	import { goto } from "$app/navigation";
	import { MonitorOutputs } from "@yard/shared/ui";
	import { placeName } from "#lib/format/sheets.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { tabHref } from "#lib/workspace/places.ts";
	import { sourcesPhrase } from "./draft-text.ts";
	import type { ProjectOutputs as OutputsState } from "./outputs.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		/** The project's monitors waiting to be merged. */
		outputs: OutputsState | null;
	}

	let { session, outputs: outputsState }: Props = $props();

	const FIRST = "first";
	const KIND = { flow: "Flow", cron: "Cron", environment: "Environment" } as const;

	const canEdit = $derived(session.workspace?.role !== "viewer");
	const base = $derived(`/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}`);
	// The documents this person may change (the workspace's own, its canvases); the project's own target first in the words of the button.
	const tabs = $derived((session.sheets?.items ?? []).filter((sheet) => sheet.role !== "viewer" && (sheet.id === null || sheet.kind === "canvas")).map((sheet) => ({ value: sheet.id ?? FIRST, label: sheet.id ? sheet.name : "Docs" })));
	/** A document as the rest of the app names it: "the docs", "the canvas Monitoring". */
	const placeOf = (place: { sheetId: string | null; docId: string; name: string }) => {
		const sheet = session.sheets?.byDoc(place.docId);
		return sheet ? placeName(sheet) : place.sheetId ? `the canvas ${place.name}` : "the docs";
	};
	const target = $derived(outputsState?.target ? placeOf(outputsState.target) : undefined);
	/** The tab picked instead of the target; null: the target. */
	let picked = $state<string | null>(null); // ui-state: the tab picked in the form
	const tab = $derived(picked ?? (outputsState?.target ? (outputsState.target.sheetId ?? FIRST) : ""));

	async function merge() {
		if (!outputsState) return;
		try {
			const result = await outputsState.merge(picked === null ? undefined : picked === FIRST ? null : picked);
			const n = result.merged.length;
			const place = placeOf(result.target);
			session.toast(n ? `Merged ${n} ${n === 1 ? "monitor" : "monitors"} onto ${place}. ${n === 1 ? "It runs" : "They run"} in the workspace now.` : "Nothing was ready to merge.", "default", n ? { label: "Open canvas", run: () => void goto(tabHref(base, result.target.sheetId)) } : undefined);
		} catch (err) {
			session.toast(`The monitors were not merged: ${(err as Error).message}`, "error");
		}
	}
</script>

{#if outputsState}
	{@const outputs = outputsState}
	<MonitorOutputs
		items={outputs.outputs.map((output) => ({ id: output.id, kind: KIND[output.kind], name: output.name, files: sourcesPhrase(output.sources) ? `From ${sourcesPhrase(output.sources)}` : undefined, missing: output.missing.length }))}
		picked={outputs.picked}
		loading={outputs.loading}
		error={outputs.outputs.length ? null : outputs.error}
		{canEdit}
		busy={outputs.merging}
		variant="secondary"
		{target}
		{tabs}
		{tab}
		onpick={(next) => (outputs.picked = next)}
		onopen={(id) => {
			const output = outputs.outputs.find((item) => item.id === id);
			if (output) session.openMonitorDraft(output.kind, output.id);
		}}
		onmerge={() => void merge()}
		ontab={(value) => (picked = value)}
		onretry={() => void outputs.load()}
	/>
{/if}
