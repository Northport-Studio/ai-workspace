<script lang="ts">
	/* Demo of People → a person → Projects… (their role on each project), and Leave… with its confirm or the last owner's reason. */
	import { Button, ConfirmDialog } from "@yard/shared/ui";
	import ProjectRolesDialog from "#lib/settings/sections/people/ProjectRolesDialog.svelte";
	import { LAST_OWNER_REASON, leaveBody } from "#lib/settings/sections/people/leave.svelte.ts";
	import { projectsToAdd, withProjectRole, type Person, type ProjectRoleChoice } from "#lib/settings/sections/people/people.svelte.ts";

	let { kind = "Roles", role = "member", empty = false, owner = false }: { kind?: string; role?: string; empty?: boolean; owner?: boolean } = $props();

	const ALL = [
		{ value: "w1", label: "Atlas" },
		{ value: "w2", label: "Beacon" },
		{ value: "w3", label: "Comet" },
	];
	// ui-state: the demo's person, changed as the dialog asks
	let projects = $state<Person["projects"]>([]);
	let addTo = $state(""); // ui-state: the demo's pick
	let asking = $state(false); // ui-state: the demo's confirm
	$effect.pre(() => {
		projects = empty ? [] : [
			{ id: "w1", name: "Atlas", role: "editor" },
			{ id: "w3", name: "Comet", role: "viewer" },
		];
	});
	const person = $derived({ name: "Sam Ortiz", role: role as Person["role"], projects });
	const onrole = (id: string, choice: ProjectRoleChoice) => {
		projects = withProjectRole(projects, { id, name: ALL.find((p) => p.value === id)?.label ?? id }, choice);
		addTo = "";
	};
</script>

{#if kind === "Roles"}
	<ProjectRolesDialog {person} toAdd={projectsToAdd(person, ALL)} {addTo} {onrole} onpick={(v) => (addTo = v)} onclose={() => {}} />
{:else}
	<div class="p-settings w-full max-w-[640px]">
		<section class="p-setgroup">
			<div class="p-setgroup-body">
				<div class="p-setting">
					<div class="p-setting-text"><span class="p-setting-label">Hannah Lee (you)</span><div class="p-setting-desc">{owner ? LAST_OWNER_REASON : "Member"}</div></div>
					<div class="p-setting-ctl"><Button size="sm" variant="danger-ghost" disabled={owner} onclick={() => (asking = true)}>Leave…</Button></div>
				</div>
			</div>
		</section>
	</div>
	{#if asking}
		<ConfirmDialog tone="danger" title="Leave Northport?" body={leaveBody("Northport", "member")} confirmLabel="Leave" onconfirm={() => (asking = false)} oncancel={() => (asking = false)} />
	{/if}
{/if}
