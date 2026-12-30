<script lang="ts">
	/*
	 * "Configure apps": every app an agent proposed in one reply, in one dialog. The list names each app and says
	 * whether it waits, was saved or was skipped; the app picked is shown beside it as the card it is edited on, and
	 * saved to a layer only on Confirm. Confirming or skipping one moves on to the next that waits; "Confirm all"
	 * saves those left as they stand, and stops at one that is refused.
	 */
	import { AppProposalCard, Button, DialogBody, DialogFooter, DialogHeader, Icon, Modal, Select, cx, type AppProposalState } from "@yard/shared/ui";
	import type { AppProposals } from "./app-proposals.svelte.ts";
	import type { ChatMessageDto } from "./chat.svelte.ts";

	interface Props {
		apps: AppProposals;
		message: ChatMessageDto;
		/** The app shown: its place among the message's actions. */
		index: number;
		/** False for viewers: the apps are shown without buttons. */
		canAct: boolean;
	}

	let { apps, message, index, canAct }: Props = $props();

	const KINDS = { service: "Service", static: "Static", dockerfile: "Dockerfile", database: "Database" } as const;
	const WORDS: Record<AppProposalState, string> = { proposed: "Waiting", error: "Not saved", saving: "Saving", saved: "Saved", skipped: "Skipped" };

	const rows = $derived(
		message.actions.flatMap((action, at) => {
			if (action.kind !== "app") return [];
			const draft = apps.draft(message, at, action);
			return [{ at, action, draft, state: apps.state(message, at, action), name: draft.name.trim() || action.name }];
		}),
	);
	const row = $derived(rows.find((entry) => entry.at === index) ?? rows[0]);
	const counts = $derived(apps.counts(message));
	const pending = $derived(apps.pending(message));
	const busy = $derived(!!apps.saving || apps.confirmingAll === message.id);
	const summary = $derived([counts.saved ? `${counts.saved} saved` : "", counts.skipped ? `${counts.skipped} skipped` : "", counts.waiting ? `${counts.waiting} waiting` : ""].filter(Boolean).join(", "));

	// Another app is shown: from its top, not from where the last one was scrolled to.
	let detail = $state<HTMLDivElement>(); // ui-state: the detail pane's element
	$effect(() => {
		void row?.at;
		if (detail) detail.scrollTop = 0;
	});
</script>

<Modal width={920} height={680} label="Configure apps" sheet onclose={() => apps.closeReview()} data-app-proposals-dialog="open">
	<DialogHeader title="Configure apps" description="The agent proposed these from the repositories. Check each one and change what is wrong. Nothing is saved before you confirm it." />
	<DialogBody class="gap-3 py-3 sm:flex-row sm:gap-4 sm:overflow-hidden">
		<!-- A phone picks the app from a select; wider, the list stays beside the app. -->
		<div class="sm:hidden">
			<Select full label="App" value={String(row?.at ?? "")} options={rows.map((entry) => ({ value: String(entry.at), label: `${entry.name} (${WORDS[entry.state]})` }))} onchange={(value) => apps.show(message, Number(value))} />
		</div>
		<nav class="hidden w-[232px] flex-none flex-col gap-0.5 overflow-y-auto sm:flex" aria-label="Proposed apps" data-app-proposals-list>
			{#each rows as entry (entry.at)}
				{@const current = entry.at === row?.at}
				<button
					type="button"
					aria-current={current ? "true" : undefined}
					data-app-proposals-item={entry.name}
					data-app-proposals-item-state={entry.state}
					class={cx("flex min-h-11 w-full items-center gap-2 rounded-(--r-2) px-2 py-1.5 text-left transition-colors duration-150", current ? "bg-(--press) text-fg" : "text-fg hover:bg-(--hover)")}
					onclick={() => apps.show(message, entry.at)}
				>
					<span class="flex min-w-0 flex-1 flex-col">
						<span class="truncate font-mono text-(length:--text-md)/(--lh) font-medium">{entry.name}</span>
						<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{KINDS[entry.action.spec.kind]}, {entry.action.repo}</span>
					</span>
					<span class={cx("flex flex-none items-center gap-1 text-(length:--text-sm)/(--lh)", entry.state === "saved" ? "text-ok-text" : entry.state === "error" ? "text-danger-text" : "text-(--text-2)")}>
						{#if entry.state === "saved"}<Icon name="check" size={12} class="flex-none" />{/if}{WORDS[entry.state]}
					</span>
				</button>
			{/each}
		</nav>
		<div bind:this={detail} class="min-w-0 flex-1 sm:overflow-y-auto" data-app-proposals-detail>
			{#if row}
				{@const project = apps.project(row.action)}
				{#key row.at}
					<AppProposalCard
						name={row.draft.name}
						repo={row.action.repo}
						spec={row.draft.spec}
						why={row.action.why}
						state={row.state}
						error={apps.error(message, row.at)}
						siblings={apps.siblings(message, row.action)}
						secrets={row.draft.secrets}
						layer={project ? row.draft.layer : "workspace"}
						projectName={project?.title ?? null}
						savedText={apps.savedText(message, row.at)}
						json={row.draft.json}
						readOnly={!canAct}
						onname={(name) => apps.setName(message, row.at, row.action, name)}
						onchange={(spec) => apps.setSpec(message, row.at, row.action, spec)}
						onsecrets={(secrets) => apps.setSecrets(message, row.at, row.action, secrets)}
						onlayer={(layer) => apps.setLayer(message, row.at, row.action, layer)}
						onjson={(open) => apps.toggleJson(message, row.at, row.action, open)}
						onjsontext={(text) => apps.setJson(message, row.at, row.action, text)}
						onconfirm={() => void apps.confirmAndNext(message, row.at, row.action)}
						onskip={() => void apps.skipAndNext(message, row.at, row.action)}
						onopen={() => (apps.closeReview(), apps.openApps(message, row.at))}
						onreopen={() => apps.reopen(message, row.at, row.action)}
					/>
				{/key}
			{/if}
		</div>
	</DialogBody>
	<DialogFooter justify="between">
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" role="status" data-app-proposals-summary>{summary}</span>
		<span class="flex flex-wrap items-center gap-2">
			<Button variant="secondary" size="md" disabled={apps.confirmingAll === message.id} onclick={() => apps.closeReview()}>{pending.length ? "Close" : "Done"}</Button>
			{#if canAct && pending.length > 1}
				<Button variant="primary" size="md" loading={apps.confirmingAll === message.id} disabled={busy} onclick={() => void apps.confirmAll(message)}>Confirm all {pending.length}</Button>
			{/if}
		</span>
	</DialogFooter>
</Modal>
