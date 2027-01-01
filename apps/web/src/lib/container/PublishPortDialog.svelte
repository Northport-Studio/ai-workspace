<script lang="ts">
	/*
	 * Publish a port of the project's box at an address of its own on the hosting runner (docs/previews.md, Publishing
	 * a port): the name under the runner's domain (or a free name on the edge), who can open it and until when. Opened
	 * on a published port it changes how it is published. Without a runner that can serve it, it says why and links to
	 * the runner settings; the private preview stays.
	 */
	import type { PublishedPort, PublishLabel, PublishOptions, PublishPortBody, PublishUntil, PublishVisibility } from "@yard/shared/contract";
	import { Banner, Button, DialogBody, DialogFooter, DialogHeader, Icon, Modal, RadioCard, Select } from "@yard/shared/ui";
	import { untrack } from "svelte";

	interface Props {
		port: number;
		/** The listening command, and what started it (the agent's `bun run dev`), for the line at the top. */
		command: string | null;
		startedBy?: string | null;
		options: PublishOptions;
		/** The address proposed under each domain on offer, the one it had last time first. */
		proposals: PublishLabel[];
		/** Set when the port is published already: the dialog changes it. */
		current?: PublishedPort | null;
		busy?: boolean;
		error?: string | null;
		runnersHref: string;
		/** Where its apps are set up, for "set it up as an app". */
		appsHref?: string;
		onpublish: (body: PublishPortBody) => void;
		onclose: () => void;
	}

	let { port, command, startedBy = null, options, proposals, current = null, busy = false, error = null, runnersHref, appsHref, onpublish, onclose }: Props = $props();

	const first = untrack(() => (current ? { label: current.label, domain: current.domain, edge: current.edge } : (proposals[0] ?? null)));
	let domain = $state(first?.domain ?? ""); // ui-state: the form's draft, from the address as the dialog opened
	let label = $state(first?.label ?? ""); // ui-state: the form's draft, from the address as the dialog opened
	let visibility = $state<PublishVisibility>(untrack(() => current?.visibility ?? "team")); // ui-state: the form's draft, from the address as the dialog opened
	let until = $state<PublishUntil>(untrack(() => current?.until ?? "process")); // ui-state: the form's draft, from the address as the dialog opened

	const edgeDomain = $derived(options.runner?.edgeDomain ?? null);
	const domainOptions = $derived(proposals.map((p) => ({ value: p.domain, label: p.edge ? `${p.domain}, a free name on the edge` : `${p.domain}, the computer's domain` })));
	const valid = $derived(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
	const host = $derived(`${label}.${domain}`);
	/** The process, as short as it reads: what the agent started, else the program that listens. */
	const what = $derived(startedBy ?? (command ? command.split(/\s+/)[0]!.split("/").pop() : null) ?? `The process on port ${port}`);

	/** Another domain: its proposed name (the edge's is made for this port), unless the person typed one of their own. */
	function chooseDomain(next: string): void {
		const before = proposals.find((p) => p.domain === domain);
		const proposal = proposals.find((p) => p.domain === next);
		if (proposal && (!label || label === before?.label || next === edgeDomain || domain === edgeDomain)) label = proposal.label;
		domain = next;
	}

	function submit(event: SubmitEvent): void {
		event.preventDefault();
		if (!valid || busy) return;
		onpublish({ label, domain, visibility, until });
	}
</script>

<Modal width={520} sheet label="Publish port {port}" {onclose} data-publish-dialog={String(port)}>
	<DialogHeader title={current ? `Change port ${port}` : `Publish port ${port}`} />
	<form class="contents" onsubmit={submit}>
		<DialogBody class="flex flex-col gap-4 py-3">
			<div class="flex min-w-0 items-center gap-2 rounded-(--r-2) bg-bg-subtle px-3 py-2 text-(length:--text-sm)/(--lh) text-(--text-2)" data-publish-process>
				<Icon name="square-terminal" size={14} class="flex-none" />
				<span class="min-w-0 truncate"><span class="font-mono text-fg">{command || `port ${port}`}</span>{#if startedBy} · started by the agent with <span class="font-mono">{startedBy}</span>{/if}</span>
			</div>

			{#if !options.possible}
				<div class="flex flex-col gap-3" data-publish-blocked={options.reason}>
					<Banner tone="amber">{options.message ?? "This port cannot be published here."}</Banner>
					<div class="flex items-center gap-2 text-(length:--text-sm)/(--lh)">
						<span class="font-medium text-fg">Computer</span>
						<span class="text-(--text-2)">{options.runner?.name ?? "No hosting computer"}</span>
					</div>
					<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Until then, port {port} still opens privately for people of this project.</p>
				</div>
			{:else}
				<div class="flex flex-col gap-1.5">
					<label class="text-(length:--text-sm)/(--lh) font-medium text-fg" for="publish-label">Address</label>
					<div class={["flex min-w-0 items-stretch overflow-hidden rounded-(--r-2) border bg-(--panel) font-mono text-(length:--text-sm)/(--lh)", valid ? "border-line-strong" : "border-danger"]}>
						<span class="flex flex-none items-center border-r border-line px-3 text-(--text-2)">https://</span>
						<input id="publish-label" class="min-w-0 flex-1 border-0 bg-transparent px-2 py-2 font-mono text-(length:--text-sm)/(--lh) text-fg outline-none focus:bg-(--hover)" bind:value={label} spellcheck="false" autocomplete="off" maxlength={63} data-publish-label />
						<span class="flex min-w-0 flex-none items-center truncate px-3 text-(--text-2) max-sm:max-w-[45%]" data-publish-domain>.{domain}</span>
					</div>
					{#if domainOptions.length > 1}
						<Select size="sm" value={domain} options={domainOptions} label="Under" onchange={chooseDomain} />
					{/if}
					<span class={["text-(length:--text-sm)/(--lh)", valid ? "text-(--text-2)" : "text-danger-text"]}>
						{#if !valid}Lower-case letters, digits and dashes, with no dash at either end.{:else if domain === edgeDomain}A free name on {domain}, kept for this project and port. The edge's limits apply to it.{:else}A name of its own under the computer's domain. It is kept for this project and port: publish it again and it comes back.{/if}
					</span>
				</div>

				<div class="flex flex-col gap-1.5">
					<span class="text-(length:--text-sm)/(--lh) font-medium text-fg">Computer</span>
					<div class="flex min-w-0 items-center gap-2 rounded-(--r-2) border border-line px-3 py-2 text-(length:--text-sm)/(--lh)" data-publish-runner>
						<Icon name="server" size={16} class="flex-none text-(--text-2)" />
						<span class="font-medium text-fg">{options.runner?.name}</span>
						<span class="text-(--text-2)">{["", "hosting on", options.runner?.maxApps ? `${options.runner.apps} of ${options.runner.maxApps} apps` : ""].filter((x, i) => i === 0 || x).join(" · ")}</span>
					</div>
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">The computer that holds this project's box, with hosting on.</span>
				</div>

				<fieldset class="m-0 flex flex-col gap-1.5 border-0 p-0">
					<legend class="mb-1.5 p-0 text-(length:--text-sm)/(--lh) font-medium text-fg">Who can open it</legend>
					<div class="grid gap-2 sm:grid-cols-2" data-publish-visibility={visibility}>
						<RadioCard name="publish-visibility" value="team" label="Team" description="People of this workspace, signed in to Yard." checked={visibility === "team"} onselect={() => (visibility = "team")} />
						<RadioCard name="publish-visibility" value="public" label="Public" description="Anyone with the address, with no sign-in. The server's own checks are all it has." checked={visibility === "public"} onselect={() => (visibility = "public")} />
					</div>
				</fieldset>

				<fieldset class="m-0 flex flex-col gap-1.5 border-0 p-0">
					<legend class="mb-1.5 p-0 text-(length:--text-sm)/(--lh) font-medium text-fg">Keep it published until</legend>
					<div class="flex flex-col gap-2" data-publish-until={until}>
						<RadioCard name="publish-until" value="process" label="The process stops" description="{what} ends, or someone stops it." checked={until === "process"} onselect={() => (until = "process")} />
						<RadioCard name="publish-until" value="box" label="The box stops" description="The project's box goes idle and is stopped, or the project is closed." checked={until === "box"} onselect={() => (until = "box")} />
						<RadioCard name="publish-until" value="manual" label="I unpublish it" description={'It answers 502 "not running" while the box is stopped, and comes back with it.'} checked={until === "manual"} onselect={() => (until = "manual")} />
					</div>
				</fieldset>

				<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">
					Served from the box as it runs now: nothing is built and no app is set up. Vite answers only hosts it allows: the agent adds <span class="font-mono">{host}</span> to <span class="font-mono">server.allowedHosts</span> if it refuses.{#if appsHref}
						To keep it running from the branch, <a class="text-fg underline underline-offset-2" href={appsHref}>set it up as an app</a>.{/if}
				</p>
				{#if error}<div data-publish-error><Banner tone="red">{error}</Banner></div>{/if}
			{/if}
		</DialogBody>
		<DialogFooter>
			<Button variant="ghost" onclick={onclose}>Cancel</Button>
			{#if options.possible}
				<Button variant="primary" type="submit" disabled={!valid} loading={busy}><Icon name="globe" size={16} />{current ? "Save" : "Publish"}</Button>
			{:else}
				<Button variant="primary" href={runnersHref}>Open computer settings</Button>
			{/if}
		</DialogFooter>
	</form>
</Modal>
