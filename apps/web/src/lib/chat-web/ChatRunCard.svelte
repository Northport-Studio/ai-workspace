<script lang="ts">
	/*
	 * A run a chat message names (`[[run:<id>]]`, round-3 chat): Pane's `.p-embed.run` with the run's number and where it
	 * ran, its status, title, time and test counts, and Playtest for a build (Open for anything else). A test run says
	 * "Test run" with its failed count.
	 */
	import type { Run } from "@yard/shared/contract";
	import { Button, Icon, type IconName } from "@yard/shared/ui";
	import { formatDuration } from "@yard/shared";
	import { runCardModel } from "./message-cards.ts";

	interface Props {
		/** Undefined while it loads; null when it is not there or out of reach. */
		run: Run | null | undefined;
		href: string | null;
		playtestHref: string | null;
	}

	let { run, href, playtestHref }: Props = $props();

	const STATUS: Record<Run["status"], { icon: IconName; tone: string; label: string }> = {
		queued: { icon: "clock", tone: "p-c3", label: "Queued" },
		running: { icon: "loader-circle", tone: "p-t-accent", label: "Running" },
		succeeded: { icon: "circle-check", tone: "p-t-success", label: "Passed" },
		failed: { icon: "circle-x", tone: "p-t-danger", label: "Failed" },
		warning: { icon: "triangle-alert", tone: "p-t-warning", label: "Warning" },
		cancelled: { icon: "circle-slash", tone: "p-c3", label: "Cancelled" },
		moved: { icon: "circle-slash", tone: "p-c3", label: "Moved" },
	};
	const WHERE: Record<string, { icon: IconName; label: string; cls: string }> = {
		local: { icon: "laptop", label: "Local", cls: "local" },
		remote: { icon: "monitor", label: "Remote", cls: "remote" },
		web: { icon: "cloud", label: "Web", cls: "cloud" },
	};
	const view = $derived(run ? runCardModel(run, formatDuration) : null);
</script>

{#if run === undefined}
	<div class="p-embed run" aria-busy="true"><div class="p-embed-head"><Icon name="play" class="p-i" />Loading run…</div></div>
{:else if run && view}
	{@const status = STATUS[run.status]}
	{@const where = run.location ? WHERE[run.location] : null}
	<div class="p-embed run" data-run-card={run.id}>
		<div class="p-embed-head">
			<Icon name={view.test ? "flask-conical" : "play"} class="p-i" />{view.head}
			{#if where}<span>·</span><span class={["p-where", where.cls]}><Icon name={where.icon} class="p-i" />{where.label}</span>{/if}
		</div>
		<div class="p-embed-title">
			<Icon name={status.icon} class="p-i {status.tone}" label={status.label} />
			<span class="p-ell">{run.title}</span>
			{#if view.meta}<span class="p-c3 p-num meta">· {view.meta}</span>{/if}
			<span class="p-right">
				{#if view.playtest && playtestHref}
					<Button size="sm" icon="gamepad-2" href={playtestHref}>Playtest</Button>
				{:else if href}
					<Button size="sm" variant="ghost" {href}>Open</Button>
				{/if}
			</span>
		</div>
	</div>
{/if}

<style>
	.meta {
		flex: none;
		font-weight: 400;
	}
	/* In a narrow conversation (a phone, or beside an open thread) the title keeps the room. */
	@container p-ld-pane (max-width: 479px) {
		.meta {
			display: none;
		}
	}
</style>
