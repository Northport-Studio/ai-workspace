<script lang="ts">
	/*
	 * Share "<page>": a private link to the rendered page that opens only behind Yard's sign-in. Who can open it: people
	 * in this workspace, only the people picked (members of the organization, workspace or not), or only this project
	 * (no link). Which version: always the latest, or kept at one. Viewers read it and change nothing.
	 */
	import { Button, DialogBody, DialogFooter, DialogHeader, Icon, Modal, RadioCard, Segmented } from "@yard/shared/ui";
	import type { PageShareDto, PageVersion, PageVisibility } from "./pages.svelte.ts";

	interface Props {
		share: PageShareDto;
		draft: { visibility: PageVisibility; pinnedSha: string | null; members: string[] };
		versions: PageVersion[];
		people: { id: string; name: string; email: string }[];
		busy: boolean;
		onchange: (draft: { visibility: PageVisibility; pinnedSha: string | null; members: string[] }) => void;
		oncopy: (link: string) => void;
		onsave: () => void;
		onclose: () => void;
	}

	let { share, draft, versions, people, busy, onchange, oncopy, onsave, onclose }: Props = $props();
	const page = $derived(share.page);
	const canEdit = $derived(share.canEdit);
	const latest = $derived(versions[0] ?? page.latest ?? null);
	/** The link shows once it is saved; before that, the address it will have is not known yet. */
	const link = $derived(page.link);
	let search = $state("");
	const picked = $derived(people.filter((p) => draft.members.includes(p.id)).concat(share.members.filter((m) => draft.members.includes(m.id) && !people.some((p) => p.id === m.id))));
	const found = $derived(search.trim() ? people.filter((p) => !draft.members.includes(p.id) && `${p.name} ${p.email}`.toLowerCase().includes(search.trim().toLowerCase())).slice(0, 6) : []);
	const set = (next: Partial<typeof draft>) => onchange({ ...draft, ...next });
	const keepAt = $derived(draft.pinnedSha ? (versions.find((v) => v.sha === draft.pinnedSha) ?? page.pinned) : null);
</script>

<Modal width={520} label={`Share "${page.title}"`} sheet {onclose}>
	<div class="contents" data-dialog="page-share">
		<DialogHeader title={`Share “${page.title}”`} description="A link to the rendered page. It opens behind Yard sign-in: it is never public." gap={8} />
		<DialogBody class="gap-3 py-2">
			<div class="flex items-center gap-2 rounded-panel border border-line bg-surface p-2">
				<code class="min-w-0 flex-1 select-all truncate rounded-control bg-bg px-2.5 py-2 font-mono text-small {link ? 'text-fg' : 'text-fg-muted'}" data-page-share-link>{link ?? (draft.visibility === "project" ? "No link: it shows in the Pages tab only" : "The link is made when you share")}</code>
				<Button variant="secondary" size="sm" disabled={!link} onclick={() => link && oncopy(link)}><Icon name="copy" size={14} />Copy link</Button>
			</div>

			<fieldset class="m-0 flex flex-col gap-2 border-0 p-0">
				<legend class="mb-2 text-body font-medium text-fg">Who can open it</legend>
				<RadioCard name="page-visibility" value="workspace" label="People in this workspace" description="{share.workspacePeople} {share.workspacePeople === 1 ? 'person' : 'people'}. They can read and comment." checked={draft.visibility === "workspace"} disabled={!canEdit} onselect={() => set({ visibility: "workspace" })} />
				<RadioCard name="page-visibility" value="people" label="Only people I add" description="Members of the organization you pick." checked={draft.visibility === "people"} disabled={!canEdit} onselect={() => set({ visibility: "people" })} />
				{#if draft.visibility === "people"}
					<div class="flex flex-col gap-2 pl-8" data-page-share-people>
						<ul class="m-0 flex list-none flex-wrap gap-1 p-0" aria-label="People added">
							{#each picked as person (person.id)}
								<li class="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-small">
									{person.name}
									{#if canEdit}<button type="button" class="text-fg-muted hover:text-fg" aria-label="Remove {person.name}" onclick={() => set({ members: draft.members.filter((id) => id !== person.id) })}><Icon name="close" size={12} /></button>{/if}
								</li>
							{:else}
								<li class="text-small text-fg-muted">Nobody yet.</li>
							{/each}
						</ul>
						{#if canEdit}
							<input type="search" class="h-8 w-full rounded-control border border-line bg-bg px-2 text-body" placeholder="Add a person by name or email" aria-label="Add a person" bind:value={search} data-page-share-search />
							{#if found.length}
								<ul class="m-0 flex list-none flex-col gap-0.5 p-0" aria-label="Members of the organization">
									{#each found as person (person.id)}
										<li><button type="button" class="flex w-full items-center justify-between rounded-control px-2 py-1 text-left text-small hover:bg-surface-hover" onclick={() => ((search = ""), set({ members: [...draft.members, person.id] }))}><span>{person.name}</span><span class="text-fg-muted">{person.email}</span></button></li>
									{/each}
								</ul>
							{/if}
						{/if}
					</div>
				{/if}
				<RadioCard name="page-visibility" value="project" label="Only this project" description="No link: it shows in the Pages tab only." checked={draft.visibility === "project"} disabled={!canEdit} onselect={() => set({ visibility: "project" })} />
			</fieldset>

			{#if draft.visibility !== "project"}
				<div class="flex flex-col gap-2">
					<span class="text-body font-medium text-fg" id="page-share-version">Which version</span>
					<Segmented
						size="sm"
						role="radio"
						label="Which version"
						disabled={!canEdit || !latest}
						items={[{ value: "latest", label: "Always the latest" }, { value: "keep", label: `Keep it at v${keepAt?.n || latest?.n || 1}` }]}
						value={draft.pinnedSha ? "keep" : "latest"}
						onchange={(v) => set({ pinnedSha: v === "keep" ? (keepAt?.sha ?? latest?.sha ?? null) : null })}
					/>
				</div>
			{/if}
			{#if !canEdit}<p class="m-0 text-small text-fg-muted">Only people who can edit this workspace share its pages.</p>{/if}
		</DialogBody>
		<DialogFooter>
			<Button variant="ghost" onclick={onclose}>Cancel</Button>
			{#if canEdit}<Button variant="primary" loading={busy} disabled={draft.visibility === "people" && !draft.members.length} onclick={onsave} data-page-share-save>Share</Button>{/if}
		</DialogFooter>
	</div>
</Modal>
