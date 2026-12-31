<script lang="ts">
	/*
	 * People → a person → Projects…: their role on each project they were given (Editor, Viewer, or taken off it), and
	 * adding them to another. Stateless: each change is a callback that saves at once.
	 */
	import { Button, DialogBody, DialogFooter, DialogHeader, Modal, Select } from "@yard/shared/ui";
	import { PROJECT_ROLE_OPTIONS, type Person, type ProjectRoleChoice } from "./people.svelte.ts";

	interface Props {
		person: Pick<Person, "name" | "role" | "projects">;
		/** Projects they are not on yet. */
		toAdd: { value: string; label: string }[];
		/** The project picked under "Add to project". */
		addTo: string;
		/** What is saving: `project:<id>`. */
		busy?: string | null;
		onrole: (projectId: string, choice: ProjectRoleChoice) => void;
		onpick: (projectId: string) => void;
		onclose: () => void;
	}

	let { person, toAdd, addTo, busy = null, onrole, onpick, onclose }: Props = $props();

	const locked = $derived(!!busy);
	const guest = $derived(person.role === "guest");
</script>

<Modal width={520} label={`Projects of ${person.name}`} {onclose} data-project-roles="">
	<DialogHeader
		title={`Projects of ${person.name}`}
		description={guest ? "A guest sees only these projects." : "Their role on projects they were given. On the others they have what the organization gives everyone."}
	/>
	<DialogBody>
		<div class="p-settings">
			<section class="p-setgroup" aria-label="Their projects">
				<div class="p-setgroup-body">
					{#if person.projects.length === 0}
						<div class="p-setting"><div class="p-setting-text"><span class="p-setting-label">No projects of their own</span><div class="p-setting-desc">{guest ? "They see nothing until they are added to a project" : "They work where the organization's access lets everyone"}</div></div></div>
					{/if}
					{#each person.projects as project (project.id)}
						<div class="p-setting" data-project-role={project.name}>
							<div class="p-setting-text"><span class="p-setting-label">{project.name}</span></div>
							<div class="p-setting-ctl">
								{#if project.role === "owner"}
									<span class="p-c3">Owner</span>
								{:else}
									<Select size="sm" label={`Role on ${project.name}`} hideLabel value={project.role} options={PROJECT_ROLE_OPTIONS} disabled={locked} onchange={(v) => onrole(project.id, v as ProjectRoleChoice)} />
								{/if}
							</div>
						</div>
					{/each}
					{#if toAdd.length}
						<div class="p-setting" data-project-add>
							<div class="p-setting-text"><span class="p-setting-label">Add to project</span></div>
							<div class="p-setting-ctl">
								<Select size="sm" label="Project to add them to" hideLabel placeholder="Pick a project" value={addTo} options={toAdd} disabled={locked} onchange={onpick} />
								<Button size="sm" disabled={!addTo || locked} loading={!!addTo && busy === `project:${addTo}`} onclick={() => onrole(addTo, "editor")}>As editor</Button>
								<Button size="sm" variant="ghost" disabled={!addTo || locked} onclick={() => onrole(addTo, "viewer")}>As viewer</Button>
							</div>
						</div>
					{/if}
				</div>
			</section>
		</div>
	</DialogBody>
	<DialogFooter>
		<Button size="sm" variant="primary" disabled={locked} onclick={onclose}>Done</Button>
	</DialogFooter>
</Modal>
