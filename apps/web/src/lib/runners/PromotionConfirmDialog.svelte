<script lang="ts">
	/*
	 * Confirming a request to make a runner official: what it changes (workspaces and orgs, apps, domains, published
	 * ports, edge names), with the name, tier, hosting and domains the admin may still change. The submitter may confirm.
	 */
	import { Banner, Button, DialogBody, DialogFooter, DialogHeader, Modal, Segmented, TextField, Toggle } from "@yard/shared/ui";
	import { plural } from "@yard/shared";
	import { type ConfirmForm, HOSTING_CHOICES } from "./promotion.svelte.ts";

	interface Props {
		form: ConfirmForm;
		/** The confirming admin submitted it themselves. */
		self: boolean;
		busy: boolean;
		error: string | null;
		onconfirm: () => void;
		oncancel: () => void;
	}

	let { form, self, busy, error, onconfirm, oncancel }: Props = $props();
	const p = $derived(form.promotion);
	const owner = $derived(p.from.scope === "org" ? (p.from.org?.name ?? "the organization") : (p.from.owner?.name ?? "its owner"));
	const hint = $derived(HOSTING_CHOICES.find((c) => c.value === form.hosting)?.hint ?? "");
	const apps = $derived(p.preview.runningApps);
	const appsLine = $derived(form.hosting === "keep" ? `${plural(apps, "running app")} ${apps === 1 ? "keeps" : "keep"} running` : form.hosting === "off" ? `${plural(apps, "running app")} ${apps === 1 ? "stops" : "stop"}, data kept` : "runs no apps");
</script>

<Modal label="Make {p.runner.name} official" width={600} onclose={() => !busy && oncancel()}>
	<DialogHeader title="Make {p.runner.name} official" description="The same computer becomes official: its machine keeps its token and its workspaces. Every organization its tier allows can then use it." />
	<DialogBody>
		<div class="flex flex-col gap-[14px]" data-promotion-confirm={p.runner.name}>
			{#if self}<Banner tone="info">You submitted this. Your confirmation is recorded in the audit log.</Banner>{/if}
			{#if p.note}<p class="m-0 text-(length:--text-sm)/(--lh) text-fg">“{p.note}” <span class="text-(--text-2)">({p.requestedBy.name})</span></p>{/if}

			<div class="flex flex-col gap-[6px] rounded-(--r-3) border border-line bg-bg px-4 py-3 text-(length:--text-sm)/(--lh)" data-promotion-preview>
				<span class="font-medium text-fg">What changes</span>
				<span class="text-(--text-2)" data-preview-workspaces>
					{plural(p.preview.workspaces, "workspace")} {p.preview.workspaces === 1 ? "stays" : "stay"} on it{p.preview.orgs.length ? `: ${p.preview.orgs.map((o) => `${o.name} (${o.workspaces})`).join(", ")}` : ""}. It leaves {owner}'s computers.
				</span>
				{#if p.runner.hostingEnabled}
					<span class="text-(--text-2)" data-preview-apps>Apps: {appsLine}.</span>
					<span class="text-(--text-2)" data-preview-domains>
						{#if form.domains.kept.length}Kept for Yard: <span class="font-mono">{form.domains.kept.join(", ")}</span>.{/if}
						{#if form.domains.released.length}{" "}Back to {owner}: <span class="font-mono">{form.domains.released.join(", ")}</span>.{/if}
						{#if !p.preview.domains.length}No domains.{/if}
					</span>
					<span class="text-(--text-2)" data-preview-ports>
						{plural(p.preview.publishedPorts, "published port")} and {plural(p.preview.edgeLabels, "name")} on the edge {form.hosting === "keep" ? "stay" : "go"}.
					</span>
				{/if}
			</div>

			<TextField size="sm" mono label="Name" value={form.name} hint={p.preview.nameTaken ? `An official computer is called ${p.runner.name} already` : "As official computers list it"} oninput={(v) => (form.name = v)} />
			<Segmented items={[{ value: "standard", label: "Standard" }, { value: "pro", label: "Pro" }]} value={form.tier} onchange={(v) => (form.tier = v as "standard" | "pro")} label="Tier" />
			{#if p.runner.hostingEnabled}
				<div class="flex flex-col gap-[6px]">
					<div class="max-w-full overflow-x-auto"><Segmented items={HOSTING_CHOICES.map((c) => ({ value: c.value, label: c.label }))} value={form.hosting} onchange={(v) => (form.hosting = v as typeof form.hosting)} label="Its hosting" /></div>
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{hint}</span>
				</div>
				{#if p.preview.domains.length && form.hosting !== "off"}
					<div class="flex flex-col gap-[6px]" data-confirm-domains>
						{#each p.preview.domains as d (d.domain)}
							<div class="flex flex-wrap items-center gap-[10px]" data-confirm-domain={d.domain}>
								<span class="min-w-0 flex-1 truncate font-mono text-(length:--text-sm)/(--lh) text-fg">{d.domain} <span class="text-(--text-2)">({d.status})</span></span>
								<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{form.released.includes(d.domain) ? `Back to ${owner}` : "Keep for Yard"}</span>
								<Toggle checked={form.released.includes(d.domain)} label="Give {d.domain} back to {owner}" disabled={busy} onchange={(v) => form.toggleDomain(d.domain, v)} />
							</div>
						{/each}
					</div>
				{/if}
			{/if}
			{#if form.blocker}<span class="text-(length:--text-sm)/(--lh) text-warn-text" data-confirm-blocker>{form.blocker}</span>{/if}
			{#if error}<Banner tone="red">{error}</Banner>{/if}
		</div>
	</DialogBody>
	<DialogFooter>
		<Button variant="ghost" size="sm" disabled={busy} onclick={oncancel}>Cancel</Button>
		<Button variant="primary" size="sm" loading={busy} disabled={!!form.blocker} onclick={onconfirm}>Make official</Button>
	</DialogFooter>
</Modal>
