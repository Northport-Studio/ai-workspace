<script lang="ts">
	import { Banner, Button, DialogBody, DialogFooter, DialogHeader, MemberRow, Modal, OptionRow, Select, Spinner, type SelectOption } from "@yard/shared/ui";
	import { tabName, type BoardPerson, type SheetAccessState } from "#lib/state/sheets.svelte.ts";

	interface Props {
		/** The item's access, read when the dialog opened. */
		access: SheetAccessState;
		/** What it is called in the title: "canvas" or "doc". */
		kind?: "canvas" | "doc";
		onclose: () => void;
	}

	let { access, kind = "canvas", onclose }: Props = $props();

	const sheet = $derived(access.sheet);
	const restricted = $derived(access.restricted);
	const canManage = $derived(!!sheet?.canManage && !access.busy);
	const name = $derived(sheet ? tabName(sheet) : `this ${kind}`);

	const ROLE_OPTIONS: SelectOption[] = [
		{ value: "editor", label: "Editor" },
		{ value: "viewer", label: "Viewer" },
		{ value: "none", label: "No access" },
	];
	const OWNER_OPTIONS: SelectOption[] = [{ value: "owner", label: "Owner" }];

	const roleOf = (person: BoardPerson) => (person.owner ? "owner" : (person.role ?? "none"));
</script>

<Modal width={520} label={`Who can open "${name}"`} {onclose}>
	<div class="contents" data-dialog="sheet-access">
		<DialogHeader title={`Who can open "${name}"`} description={`What is on this ${kind}, and the chat context taken from it, reaches only the people who can open it. Workspace owners always can.`} gap={8} />
		<DialogBody class="gap-2.5 py-2">
			<div class="flex flex-col gap-1.5" role="radiogroup" aria-label="Who can open this item">
				<span data-sheet-access-choice="workspace"><OptionRow title="Everyone in this workspace" description="Whoever can open the workspace, with the role they have there." selected={!restricted} disabled={!canManage} onselect={() => void access.setAccess("workspace")} /></span>
				<span data-sheet-access-choice="restricted"><OptionRow title="Only these people" description="Workspace owners and the people below. Their role here is never more than their role in the workspace." selected={restricted} disabled={!canManage} onselect={() => void access.setAccess("restricted")} /></span>
			</div>
			{#if !sheet?.canManage}
				<p class="m-0 text-small text-fg-muted">Workspace owners and whoever made this decide who can open it.</p>
			{/if}
			{#if access.error}<Banner tone="red">{access.error}</Banner>{/if}
			{#if restricted}
				{#if access.loading}
					<div class="flex justify-center py-[18px]"><Spinner size={16} /></div>
				{:else}
					<div class="flex flex-col gap-2.5" data-sheet-members>
						{#each access.people as person (person.userId)}
							<div data-sheet-member={person.email}>
								<MemberRow name={person.name} email={person.email} seed={person.userId}>
									{#snippet trailing()}
										<span role="group" aria-label={`Role of ${person.name} on this ${kind}`}>
											<Select size="sm" value={roleOf(person)} options={person.owner ? OWNER_OPTIONS : ROLE_OPTIONS} disabled={person.owner || !canManage} onchange={(value) => void access.setRole(person.userId, value as "editor" | "viewer" | "none")} />
										</span>
									{/snippet}
								</MemberRow>
							</div>
						{/each}
					</div>
				{/if}
			{/if}
		</DialogBody>
		<DialogFooter justify="end">
			<Button variant="primary" size="lg" onclick={() => onclose()}>Done</Button>
		</DialogFooter>
	</div>
</Modal>
