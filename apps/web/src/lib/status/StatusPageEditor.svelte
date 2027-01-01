<!--
	A status page's editor (A63), in Automations: whether it is published, the overall health and message it shows,
	its components (each made of health checks and heartbeats: automations with a `health` block, and old flows and
	cron monitors until cut-over), "Add health checks" to group the project's checks into components by the name
	their health block gives, maintenance windows and subscribers. Stateless: the Status page passes
	`StatusPagesState`'s page and forms, and takes the changes.
-->
<script lang="ts">
	import type { HealthStatus, MaintenanceWindow, PatchStatusPageBody, StatusComponent, StatusPage } from "@yard/shared/contract";
	import { plural } from "@yard/shared";
	import { COMPONENT_STATE } from "@yard/shared/status";
	import { Badge, Button, Checkbox, EmptyState, Icon, IconButton, Switch, TextArea, TextField } from "@yard/shared/ui";
	import type { HealthMember, MaintenanceDraft, Subscriber } from "./status-pages.svelte.ts";
	import { badgeTone, shortTime } from "./look.ts";

	interface Props {
		page: StatusPage;
		components: readonly StatusComponent[];
		members: readonly HealthMember[];
		/** How many checks "Add health checks" would add. */
		unplaced: number;
		maintenance: readonly MaintenanceWindow[];
		subscribers: readonly Subscriber[];
		newComponent: string;
		window: MaintenanceDraft | null;
		windowError?: string | null;
		busy?: string | null;
		/** The component whose members are being picked. */
		picking?: string | null;
		onpatch: (body: PatchStatusPageBody) => void;
		oncomponentname: (name: string) => void;
		onaddcomponent: () => void;
		onaddhealth: () => void;
		onpick: (componentId: string | null) => void;
		ontogglemember: (component: StatusComponent, member: HealthMember) => void;
		onmove: (id: string, by: -1 | 1) => void;
		onremovecomponent: (id: string) => void;
		onopenwindow: (existing?: MaintenanceWindow) => void;
		oneditwindow: (patch: Partial<MaintenanceDraft>) => void;
		onsavewindow: () => void;
		onclosewindow: () => void;
		onremovewindow: (id: string) => void;
		onremovesubscriber: (id: string) => void;
		onremove: () => void;
	}

	let p: Props = $props();

	const HEALTH: Record<HealthStatus, { label: string; tone: "success" | "warning" | "danger" | "neutral"; icon: "circle-check" | "triangle-alert" | "circle-x" | "circle-dashed" }> = {
		up: { label: "All systems operational", tone: "success", icon: "circle-check" },
		degraded: { label: "Some systems are slow", tone: "warning", icon: "triangle-alert" },
		down: { label: "Some systems are down", tone: "danger", icon: "circle-x" },
		unknown: { label: "No data yet", tone: "neutral", icon: "circle-dashed" },
	};
	const health = $derived(HEALTH[p.page.health ?? "unknown"]);
	const KIND_ICON = { automation: "workflow", flow: "activity", cron: "clock" } as const;

	const memberOf = (c: StatusComponent) => new Set([...(c.automationIds ?? []), ...c.flowIds, ...c.cronIds]);
	const names = (c: StatusComponent) => {
		const ids = memberOf(c);
		const shown = p.members.filter((m) => ids.has(m.id)).map((m) => m.title);
		const unknown = ids.size - shown.length;
		return shown.length || unknown ? [...shown, ...(unknown ? [plural(unknown, "other member")] : [])].join(", ") : "Nothing yet: pick checks or heartbeats";
	};
</script>

<div class="editor" data-status-page-editor={p.page.id}>
	<div class="p-card">
		<div class="p-card-head">
			<Icon name="signal" class="p-i" />
			<span class="p-h4 p-ell">{p.page.title}</span>
			<Badge tone={p.page.published ? "success" : "outline"}>{p.page.published ? "Published" : "Draft"}</Badge>
			<Button size="sm" variant="danger-ghost" icon="trash-2" loading={p.busy === "remove"} onclick={p.onremove}>Delete</Button>
		</div>
		<div class="p-card-body p-vstack">
			<div class="p-alert {health.tone === 'neutral' ? 'info' : health.tone}" data-status-health={p.page.health}>
				<Icon name={health.icon} class="p-i" />
				<div class="p-alert-body">
					<div class="p-alert-title">{health.label}</div>
					{#if p.page.message}<div class="p-alert-text" data-status-message>{p.page.message}</div>{/if}
				</div>
			</div>
			<dl class="p-kv wide">
				<dt>Public page</dt>
				<dd>{#if p.page.published}<a class="p-mono" href={p.page.publicUrl} target="_blank" rel="noopener noreferrer">{p.page.publicUrl}</a>{:else}<span class="p-mono p-c3">{p.page.publicUrl}</span>{/if}</dd>
				<dt>Published</dt>
				<dd><Switch checked={p.page.published} label="Published" disabled={p.busy === "page"} onchange={(on) => p.onpatch({ published: on })} /><span class="p-c3">{p.page.published ? "Anyone with the link can read it" : "Only your team sees it"}</span></dd>
				<dt>Subscriptions</dt>
				<dd><Switch checked={p.page.subscriptionsEnabled} label="Email subscriptions" disabled={p.busy === "page"} onchange={(on) => p.onpatch({ subscriptionsEnabled: on })} /><span class="p-c3">{plural(p.page.subscribers, "confirmed subscriber")}</span></dd>
			</dl>
		</div>
	</div>

	<div class="p-card" data-status-components>
		<div class="p-card-head">
			<Icon name="layers" class="p-i" /><span class="p-h4">Components</span>
			<Button size="sm" icon="activity" disabled={!p.unplaced} loading={p.busy === "health"} title={p.unplaced ? `Adds ${plural(p.unplaced, "check")} no component shows yet, grouped by the component their health block names` : "Every health check is on a component"} onclick={p.onaddhealth}>Add health checks{p.unplaced ? ` (${p.unplaced})` : ""}</Button>
		</div>
		{#if !p.components.length}
			<EmptyState title="No components" icon="layers">A component is one thing the page reports on, such as API or Website. Its state is the worst of the health checks and heartbeats it is made of.</EmptyState>
		{:else}
			<div class="p-list lined">
				{#each p.components as c, i (c.id)}
					{@const state = COMPONENT_STATE[c.state]}
					<div class="p-row tall" data-status-component={c.id}>
						<span class="p-row-main">
							<span class="p-row-title">{c.name}</span>
							<span class="p-row-sub">{names(c)}</span>
						</span>
						<Badge tone={badgeTone(state.tone)}>{state.label}</Badge>
						<IconButton label="Pick checks" active={p.picking === c.id} onclick={() => p.onpick(p.picking === c.id ? null : c.id)}><Icon name="list-checks" size={14} /></IconButton>
						<IconButton label="Move up" disabled={i === 0} onclick={() => p.onmove(c.id, -1)}><Icon name="arrow-up" size={14} /></IconButton>
						<IconButton label="Move down" disabled={i === p.components.length - 1} onclick={() => p.onmove(c.id, 1)}><Icon name="arrow-down" size={14} /></IconButton>
						<IconButton label="Remove component" variant="danger" onclick={() => p.onremovecomponent(c.id)}><Icon name="trash-2" size={14} /></IconButton>
					</div>
					{#if p.picking === c.id}
						<div class="pick" data-status-pick={c.id}>
							{#if !p.members.length}
								<span class="p-c3">This project has no health checks or heartbeats yet. Add a <span class="p-mono">health</span> step to an automation.</span>
							{:else}
								{#each p.members as m (m.id)}
									<label class="p-hstack">
										<Checkbox checked={memberOf(c).has(m.id)} label={m.title} disabled={p.busy === c.id} onchange={() => p.ontogglemember(c, m)} />
										<Icon name={KIND_ICON[m.kind]} size={14} class="p-i p-c3" />
										<span class="p-ell">{m.title}</span>
										{#if m.component}<span class="p-c3 p-mono">component: {m.component}</span>{/if}
									</label>
								{/each}
							{/if}
						</div>
					{/if}
				{/each}
			</div>
		{/if}
		<div class="p-card-foot">
			<div class="grow"><TextField value={p.newComponent} size="sm" placeholder="New component, such as API" ariaLabel="New component name" oninput={p.oncomponentname} onenter={p.onaddcomponent} /></div>
			<Button size="sm" icon="plus" disabled={!p.newComponent.trim()} loading={p.busy === "component"} onclick={p.onaddcomponent}>Add component</Button>
		</div>
	</div>

	<div class="p-card" data-status-maintenance>
		<div class="p-card-head">
			<Icon name="hammer" class="p-i" /><span class="p-h4">Maintenance</span>
			{#if !p.window}<Button size="sm" icon="plus" onclick={() => p.onopenwindow()}>Schedule</Button>{/if}
		</div>
		{#if p.window}
			{@const w = p.window}
			<div class="p-card-body p-vstack" data-maintenance-form>
				<TextField value={w.title} label="Title" size="sm" placeholder="Database upgrade" oninput={(title) => p.oneditwindow({ title })} />
				<TextArea value={w.body} label="What happens" rows={2} oninput={(body) => p.oneditwindow({ body })} />
				<div class="p-hstack when">
					<label class="p-field"><span class="p-field-label">Starts</span><span class="p-input"><input type="datetime-local" value={w.startsAt} oninput={(e) => p.oneditwindow({ startsAt: e.currentTarget.value })} /></span></label>
					<label class="p-field"><span class="p-field-label">Ends</span><span class="p-input"><input type="datetime-local" value={w.endsAt} oninput={(e) => p.oneditwindow({ endsAt: e.currentTarget.value })} /></span></label>
				</div>
				{#if p.components.length}
					<div class="p-field">
						<span class="p-field-label">Components <span class="p-opt">none: the whole page</span></span>
						<div class="p-hstack wrap">
							{#each p.components as c (c.id)}
								<Checkbox checked={w.componentIds.includes(c.id)} label={c.name} onchange={(on) => p.oneditwindow({ componentIds: on ? [...w.componentIds, c.id] : w.componentIds.filter((id) => id !== c.id) })} /><span>{c.name}</span>
							{/each}
						</div>
					</div>
				{/if}
				{#if p.windowError}<span class="p-field-error"><Icon name="circle-alert" class="p-i" />{p.windowError}</span>{/if}
				<div class="p-hstack">
					<Button size="sm" variant="primary" loading={p.busy === "window"} onclick={p.onsavewindow}>{w.id ? "Save window" : "Schedule window"}</Button>
					<Button size="sm" variant="ghost" onclick={p.onclosewindow}>Cancel</Button>
				</div>
			</div>
		{/if}
		{#if p.maintenance.length}
			<div class="p-list lined">
				{#each p.maintenance as m (m.id)}
					<div class="p-row tall" data-maintenance-row={m.id}>
						<span class="p-row-main">
							<span class="p-row-title">{m.title}</span>
							<span class="p-row-sub">{shortTime(m.startsAt)} to {shortTime(m.endsAt)}{m.componentIds.length ? ` · ${plural(m.componentIds.length, "component")}` : " · the whole page"}</span>
						</span>
						<IconButton label="Edit window" onclick={() => p.onopenwindow(m)}><Icon name="pencil" size={14} /></IconButton>
						<IconButton label="Remove window" variant="danger" onclick={() => p.onremovewindow(m.id)}><Icon name="trash-2" size={14} /></IconButton>
					</div>
				{/each}
			</div>
		{:else if !p.window}
			<div class="p-card-body p-c3">No maintenance scheduled. Components in a window show as Maintenance, not down.</div>
		{/if}
	</div>

	<div class="p-card" data-status-subscribers>
		<div class="p-card-head"><Icon name="mail" class="p-i" /><span class="p-h4">Subscribers</span><span class="p-c3">{plural(p.subscribers.length, "address", "addresses")}</span></div>
		{#if p.subscribers.length}
			<div class="p-list lined">
				{#each p.subscribers as s (s.id)}
					<div class="p-row">
						<span class="p-row-title">{s.email}</span>
						<Badge tone={s.confirmed ? "success" : "outline"}>{s.confirmed ? "Confirmed" : "Waiting to confirm"}</Badge>
						<IconButton label="Remove subscriber" variant="danger" disabled={p.busy === s.id} onclick={() => p.onremovesubscriber(s.id)}><Icon name="x" size={14} /></IconButton>
					</div>
				{/each}
			</div>
		{:else}
			<div class="p-card-body p-c3">{p.page.subscriptionsEnabled ? "Nobody has subscribed yet. People subscribe from the public page and confirm by email." : "Turn on subscriptions to let people get incident and maintenance emails."}</div>
		{/if}
	</div>
</div>

<style>
	.editor {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
		min-width: 0;
	}
	.pick {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		padding: var(--s2) var(--s3) var(--s3) var(--s4);
		background: var(--sunken);
	}
	.when > .p-field {
		flex: 1;
	}
	.wrap {
		flex-wrap: wrap;
	}
	.grow {
		flex: 1;
		min-width: 0;
	}
</style>
