<script lang="ts">
	/* Demo of Pane's settings rows as Settings draws them (General, People): text left and the control right, stacked in a narrow group. */
	import { Avatar, Badge, Button, Select, Switch, TextField } from "@yard/shared/ui";

	let { page = "General" }: { page?: string } = $props();
	// ui-state: the demo's fields
	let name = $state("Northport Studio");
	let zone = $state("Europe/Berlin"); // ui-state: the demo's pick
	let feedback = $state(true); // ui-state: the demo's switch
	let links = $state(true); // ui-state: the demo's switch
	const people = [
		{ id: "u1", name: "Hannah Lee", email: "hannah@northport.dev", role: "owner", you: true },
		{ id: "u2", name: "Sam Ortiz", email: "sam@northport.dev", role: "member", you: false },
		{ id: "u3", name: "Priya Nair", email: "priya@northport.dev", role: "viewer", you: false },
	];
	const ROLES = [
		{ value: "owner", label: "Owner" },
		{ value: "admin", label: "Admin" },
		{ value: "member", label: "Member" },
		{ value: "viewer", label: "Viewer" },
	];
</script>

<div class="p-settings w-full max-w-[760px]">
	{#if page === "General"}
		<section class="p-setgroup" aria-labelledby="sr-org">
			<div class="p-setgroup-head"><h2 id="sr-org">Organization</h2></div>
			<div class="p-setgroup-body">
				<div class="p-setting">
					<div class="p-setting-text"><span class="p-setting-label">Name</span><div class="p-setting-desc">Shown in the switcher, invites and emails</div></div>
					<div class="p-setting-ctl"><TextField ariaLabel="Name" value={name} oninput={(v) => (name = v)} /></div>
				</div>
				<div class="p-setting">
					<div class="p-setting-text"><span class="p-setting-label">Time zone</span><div class="p-setting-desc">Automations and digests run on its clock</div></div>
					<div class="p-setting-ctl"><Select size="sm" label="Time zone" hideLabel value={zone} options={[{ value: "Europe/Berlin", label: "Europe/Berlin" }, { value: "UTC", label: "UTC" }]} onchange={(v) => (zone = v)} /></div>
				</div>
			</div>
		</section>
		<section class="p-setgroup" aria-labelledby="sr-sharing">
			<div class="p-setgroup-head"><h2 id="sr-sharing">Sharing</h2></div>
			<div class="p-setgroup-body">
				<div class="p-setting">
					<div class="p-setting-text"><span class="p-setting-label">Agents send feedback</span><div class="p-setting-desc">Agents report what their environment lacks to Yard themselves</div></div>
					<div class="p-setting-ctl"><Switch label="Agents send feedback" checked={feedback} onchange={(on) => (feedback = on)} /></div>
				</div>
				<div class="p-setting">
					<div class="p-setting-text"><span class="p-setting-label">Public doc links</span><div class="p-setting-desc">A doc can be shared with anyone who has its link, without signing in</div></div>
					<div class="p-setting-ctl"><Switch label="Public doc links" checked={links} onchange={(on) => (links = on)} /></div>
				</div>
			</div>
		</section>
	{:else}
		<section class="p-setgroup" aria-labelledby="sr-people">
			<div class="p-setgroup-head"><h2 id="sr-people">Members</h2><span class="p-c3">3 seats used</span></div>
			<div class="p-setgroup-body">
				{#each people as person (person.id)}
					<div class="p-setting">
						<div class="p-setting-text p-hstack">
							<Avatar name={person.name} seed={person.id} size={28} />
							<span class="p-vstack min-w-0">
								<span class="p-setting-label">{person.name}{#if person.you}<Badge tone="outline">You</Badge>{/if}</span>
								<span class="p-setting-desc">{person.email} · active 2h ago</span>
							</span>
						</div>
						<div class="p-setting-ctl">
							{#if person.you}
								<Badge tone="accent">Owner</Badge>
								<Button size="sm" variant="danger-ghost">Leave…</Button>
							{:else}
								<Button size="sm" variant="ghost">Projects…</Button>
								<Select size="sm" label={`Role of ${person.name}`} hideLabel value={person.role} options={ROLES} onchange={() => {}} />
								<Button size="sm" variant="danger-ghost">Remove</Button>
							{/if}
						</div>
					</div>
				{/each}
			</div>
		</section>
	{/if}
</div>
