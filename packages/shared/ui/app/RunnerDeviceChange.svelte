<script lang="ts">
	import Button from "../Button.svelte";

	interface Machine {
		hostname: string;
		os: string;
	}

	interface Props {
		runner: string;
		/** The machine the runner is pinned to; null when that is not known. */
		pinned: Machine | null;
		/** The machine that connected with the runner's token. */
		incoming: Machine & { ip: string | null; since: string };
		/** It is connected right now and goes live the moment it is approved. */
		waiting: boolean;
		busy?: "approve" | "reject" | null;
		onapprove: () => void;
		onreject: () => void;
	}

	let { runner, pinned, incoming, waiting, busy = null, onapprove, onreject }: Props = $props();
</script>

<!-- A runner's token used from a machine it is not pinned to: held, with no work, until an admin decides. -->
<div class="flex min-w-0 flex-col gap-[10px] rounded-(--r-3) border border-warn bg-warn-bg p-[14px]" data-runner-device-change={runner}>
	<div class="flex flex-col gap-[3px]">
		<span class="text-(length:--text-md)/(--lh) font-semibold text-fg">{runner} connected from another machine</span>
		<span class="text-(length:--text-md)/(--lh) text-(--text-2)">
			It gets no work until you decide. Approve it if you moved the computer or reinstalled the machine; reject it if you do not recognise it, and rotate the token.
		</span>
	</div>
	<dl class="m-0 grid grid-cols-[auto_1fr] gap-x-[14px] gap-y-[4px] rounded-(--r-3) bg-bg px-[12px] py-[10px] text-(length:--text-sm)/(--lh)">
		<dt class="text-(--text-2)">Pinned to</dt>
		<dd class="m-0 truncate font-mono text-(--text-2)">{pinned ? `${pinned.hostname}, ${pinned.os}` : "None"}</dd>
		<dt class="text-(--text-2)">Now from</dt>
		<dd class="m-0 truncate font-mono text-fg">{incoming.hostname}, {incoming.os}{incoming.ip ? `, ${incoming.ip}` : ""}</dd>
		<dt class="text-(--text-2)">First seen</dt>
		<dd class="m-0 text-(--text-2)">{incoming.since}{waiting ? ", waiting now" : ", not connected"}</dd>
	</dl>
	<div class="flex flex-wrap items-center gap-[8px]">
		<Button variant="primary" size="sm" loading={busy === "approve"} disabled={busy !== null} onclick={onapprove}>Approve this machine</Button>
		<Button variant="ghost" size="sm" class="text-danger-text" loading={busy === "reject"} disabled={busy !== null} onclick={onreject}>Reject</Button>
	</div>
</div>
