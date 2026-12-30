<script lang="ts">
	/*
	 * The org home (plan O2, Pane workspace-home.html), `/[org]/all`: the project cards (drag one to reorder), what is
	 * shared across the org, its agents, the next automation runs, its machines and recent activity. A guest (only
	 * granted projects) sees their cards and activity, nothing org-wide. Stateless: the page hands in the home.
	 */
	import { timeAgo } from "@yard/shared";
	import type { OrgHome, OrgHomeMachine, OrgHomeProject } from "@yard/shared/contract";
	import { Alert, Button, EmptyState, Icon, Skeleton } from "@yard/shared/ui";
	import type { IconName } from "@yard/shared/ui/icons.ts";

	interface Props {
		org: string;
		home: OrgHome | null;
		loading: boolean;
		error: string | null;
		orderError?: string | null;
		/** A project colour as Pane's label hue. */
		hue: (colour: string | null | undefined) => number | null;
		onretry: () => void;
		/** Card `id` dropped where card `before` is (null: last). */
		onmove: (id: string, before: string | null) => void;
	}

	let { org, home, loading, error, orderError = null, hue, onretry, onmove }: Props = $props();

	let dragging = $state<string | null>(null); // ui-state: the card being dragged
	let over = $state<string | null>(null); // ui-state: the card it would land before

	const machineIcon: Record<OrgHomeMachine["kind"], IconName> = { computer: "laptop", box: "server", phone: "smartphone" };
	const hueClass = (p: { colour: string | null | undefined }) => {
		const n = hue(p.colour);
		return n === null ? "all" : `p-hue${n}`;
	};
	const projectHref = (p: OrgHomeProject) => (p.key ? `/${org}/${p.key}` : `/${org}/w/${p.slug}`);
	const keyHue = (key: string | null) => {
		const p = home?.projects.find((x) => x.key === key);
		return p ? hueClass(p) : "all";
	};

	function foot(p: OrgHomeProject): { icon: IconName; tone: string; text: string } {
		if (p.status === "provisioning") return { icon: "loader-circle", tone: "p-t-info", text: "Setting up…" };
		if (p.status === "error") return { icon: "circle-x", tone: "p-t-danger", text: "Set-up failed" };
		if (p.counts.running) return { icon: "loader-circle", tone: "p-t-info", text: `${p.counts.running} running now` };
		if (p.counts.needsYou) return { icon: "hand", tone: "p-t-warning", text: `${p.counts.needsYou} ${p.counts.needsYou === 1 ? "item needs" : "items need"} you` };
		return { icon: "circle-check", tone: "p-t-success", text: `Updated ${timeAgo(p.updatedAt)}` };
	}

	function drop(event: DragEvent, before: string | null) {
		event.preventDefault();
		if (dragging) onmove(dragging, before);
		dragging = null;
		over = null;
	}
</script>

<div class="p-main-head">
	<div class="p-main-title">
		<span class="p-avatar sm p-orgmark p-hue5" aria-hidden="true">{(home?.org.name ?? org).slice(0, 2).toUpperCase()}</span>
		{home?.org.name ?? org}
	</div>
	{#if home && home.needsYou > 0}
		<a class="p-chip" href={`/${org}/inbox`} data-home-needs-you><Icon name="hand" class="p-i" /><span class="p-chip-title">{home.needsYou} {home.needsYou === 1 ? "item needs" : "items need"} you</span></a>
	{/if}
	<div class="p-main-actions">
		<Button href={`/${org}/settings/members`} icon="user-plus" variant="ghost">Invite</Button>
		<Button href={`/${org}?shell=old`} icon="plus" variant="primary">New project</Button>
	</div>
</div>

<div class="p-main-body" data-page="org-home">
	<div class="p-pg">
		{#if error && !home}
			<Alert tone="danger" title="The org home did not load">
				{error}
				<Button size="sm" icon="refresh-cw" onclick={onretry}>Try again</Button>
			</Alert>
		{:else if loading && !home}
			<div class="p-cols p-home-cols" aria-busy="true">
				<div class="p-vstack p-gap14">
					<div class="p-card"><div class="p-card-head">Projects</div><div class="p-projgrid">{#each [1, 2, 3] as n (n)}<div class="p-projcard"><Skeleton shape="title" width="50%" /><Skeleton /><Skeleton width="70%" /></div>{/each}</div></div>
				</div>
				<div class="p-vstack p-gap14"><div class="p-card"><Skeleton /><Skeleton width="60%" /></div></div>
			</div>
		{:else if home}
			{#if orderError}<Alert tone="warning" title="The new order was not saved">{orderError}</Alert>{/if}
			<div class="p-cols p-home-cols">
				<div class="p-vstack p-gap14">
					<section class="p-card" aria-label="Projects">
						<div class="p-card-head">
							<Icon name="box" class="p-i" />Projects<span class="p-c3">{home.projects.length} · {home.guest ? "the ones shared with you" : "everything else is grouped by these"}</span>
						</div>
						{#if home.projects.length === 0}
							<EmptyState title={home.guest ? "Nothing is shared with you yet" : "No projects yet"} icon="box" size="sm">
								{home.guest ? "When someone shares a project with you, it shows here." : "A project holds items, docs, files and automations, with the repos and machines they use."}
							</EmptyState>
						{/if}
						<div class="p-projgrid" role="group" aria-label="Project cards" ondragover={(e) => e.preventDefault()} ondrop={(e) => drop(e, null)}>
							{#each home.projects as p (p.id)}
								{@const f = foot(p)}
								<a
									class={["p-projcard", over === p.id && dragging !== p.id && "is-hover", dragging === p.id && "is-dragging"]}
									href={projectHref(p)}
									draggable={!home.guest}
									data-project={p.key ?? p.slug}
									ondragstart={(e) => {
										dragging = p.id;
										e.dataTransfer?.setData("text/plain", p.name);
									}}
									ondragend={() => {
										dragging = null;
										over = null;
									}}
									ondragover={(e) => {
										e.preventDefault();
										over = p.id;
									}}
									ondrop={(e) => {
										e.stopPropagation();
										drop(e, p.id);
									}}
								>
									<span class="p-projcard-head">
										<span class={["p-pdot", hueClass(p)]} aria-hidden="true"></span><b>{p.name}</b>
										{#if p.key}<span class="p-scope-key">{p.key}</span>{/if}
										{#if p.machine}<span class="p-projcard-where" title={p.machine.online ? "Online" : "Offline"}><Icon name="server" class="p-i" />{p.machine.name}</span>{/if}
									</span>
									<span class="p-projcard-stats">
										<span><Icon name="circle-dot" class="p-i" />Items<b>{p.counts.openItems}</b></span>
										<span><Icon name="file-text" class="p-i" />Docs<b>{p.counts.docs}</b></span>
										<span><Icon name="activity" class="p-i" />Runs today<b>{p.counts.runsToday}</b></span>
									</span>
									<span class="p-projcard-foot"><Icon name={f.icon} size="sm" class={`p-i sm ${f.tone}${f.icon === "loader-circle" ? " spin" : ""}`} /><span class="p-ell">{f.text}</span></span>
								</a>
							{/each}
							{#if !home.guest}
								<a class="p-projcard new" href={`/${org}?shell=old`}><Icon name="plus" class="p-i" /><span>New project</span><small>Items, docs, files and automations, with repos and a machine</small></a>
							{/if}
						</div>
					</section>

					{#if home.shared}
						<section class="p-card" aria-label="Shared across the org">
							<div class="p-card-head"><Icon name="building-2" class="p-i" />Shared across the org<span class="p-c3">every project can use these</span></div>
							<div class="p-orgshared">
								<a class="p-objtile" href={`/${org}/inbox`}><span class="p-kind k-notify"><Icon name="inbox" class="p-i" /></span><span class="p-objtile-main"><span>Inbox <span class="p-num">{home.shared.inbox} new</span></span><span>Over every project</span></span></a>
								<a class="p-objtile" href={`/${org}/settings/models`}><span class="p-kind k-agent"><Icon name="bot" class="p-i" /></span><span class="p-objtile-main"><span>Agents <span class="p-num">{home.shared.agents}</span></span><span>The models the org connected</span></span></a>
								<a class="p-objtile" href={`/${org}/settings/machines`}><span class="p-kind k-repo"><Icon name="server" class="p-i" /></span><span class="p-objtile-main"><span>Machines <span class="p-num">{home.shared.machines.online}/{home.shared.machines.total}</span></span><span>Online now</span></span></a>
								<a class="p-objtile" href={`/${org}/settings/integrations`}><span class="p-kind k-auto"><Icon name="plug" class="p-i" /></span><span class="p-objtile-main"><span>Integrations <span class="p-num">{home.shared.integrations}</span></span><span>Logins agents and automations use</span></span></a>
								<a class="p-objtile" href={`/${org}/settings/members`}><span class="p-kind k-people"><Icon name="users" class="p-i" /></span><span class="p-objtile-main"><span>People <span class="p-num">{home.shared.people}</span></span><span>Members and their roles</span></span></a>
							</div>
						</section>
					{/if}

					<div class="p-cols p-cols-2">
						{#if !home.guest}
							<section class="p-card" aria-label="Agents">
								<div class="p-card-head"><Icon name="bot" class="p-i" />Agents<span class="p-c3">the models the org connected</span></div>
								{#if home.agents.length}
									<div class="p-list">
										{#each home.agents as a (a.id)}
											<div class="p-row tall">
												<span class="p-avatar agent sm" aria-hidden="true">{a.name.slice(0, 2)}</span>
												<div class="p-row-main"><span class="p-row-title">{a.name}</span><span class="p-row-sub">{a.provider} · {a.model}</span></div>
											</div>
										{/each}
									</div>
								{:else}
									<p class="p-c3 p-sm empty">No agents yet. <a href={`/${org}/settings/models`}>Connect a model</a></p>
								{/if}
							</section>
						{/if}
						<section class="p-card" aria-label="Automations">
							<div class="p-card-head"><Icon name="workflow" class="p-i" />Automations<span class="p-c3">next runs</span></div>
							{#if home.nextRuns.length}
								<div class="p-list">
									{#each home.nextRuns as r (r.automationId)}
										<div class="p-row tall">
											<span class="p-kind sm k-auto"><Icon name="clock" class="p-i" /></span>
											<div class="p-row-main"><span class="p-row-title">{r.title}</span><span class="p-row-sub">{new Date(r.at).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" })}</span></div>
											<span class="p-proj"><span class={["p-pdot", keyHue(r.projectKey)]} aria-hidden="true"></span>{r.projectKey ?? "Org"}</span>
										</div>
									{/each}
								</div>
							{:else}
								<p class="p-c3 p-sm empty">Nothing is scheduled.</p>
							{/if}
						</section>
					</div>
				</div>

				<div class="p-vstack p-gap14">
					{#if !home.guest}
						<section class="p-card" aria-label="Machines">
							<div class="p-card-head"><Icon name="server" class="p-i" />Machines<span class="p-c3">where work runs</span></div>
							{#each home.machines as m (m.id)}
								<div class={["p-machine p-machine-3", !m.online && "is-off"]}>
									<Icon name={machineIcon[m.kind]} class="p-i" />
									<div class="p-machine-name">
										<span>{m.name}{#if !m.online}&nbsp;<span class="p-badge">Offline</span>{/if}</span>
										<span>{m.online ? "Connected" : m.lastSeenAt ? `Seen ${timeAgo(m.lastSeenAt)}` : "Never connected"}</span>
									</div>
								</div>
							{:else}
								<p class="p-c3 p-sm empty">No machines yet. Connect a computer or a box to run agents and builds.</p>
							{/each}
						</section>
					{/if}
					<section class="p-card" aria-label="Recent activity">
						<div class="p-card-head"><Icon name="history" class="p-i" />Recent activity<span class="p-c3">{home.guest ? "your projects" : "all projects"}</span></div>
						{#if home.activity.length}
							<div class="p-activity-list">
								{#each home.activity as a (a.ref + a.at)}
									<div class="p-activity">
										<Icon name="circle-dot" class="p-i" />
										<span class="p-ell"><a class="p-chip" data-type="issue" href={`/${org}/${a.projectKey}/items/${a.ref}`}><span class="p-chip-id">{a.ref}</span></a> {a.title}</span>
										<span class="p-proj"><span class={["p-pdot", keyHue(a.projectKey)]} aria-hidden="true"></span>{a.projectKey}</span>
										<span class="p-activity-time">{timeAgo(a.at)}</span>
									</div>
								{/each}
							</div>
						{:else}
							<p class="p-c3 p-sm empty">Nothing has changed lately.</p>
						{/if}
					</section>
				</div>
			</div>
		{/if}
	</div>
</div>

<style>
	.empty {
		padding: var(--s3) var(--s4);
		margin: 0;
	}
	.is-dragging {
		opacity: 0.5;
	}
</style>
