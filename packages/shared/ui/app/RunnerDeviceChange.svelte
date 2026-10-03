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
<div class="flex min-w-0 flex-col gap-[10px] rounded-[10px] border border-amber-tint/35 bg-amber-tint/8 p-[14px]" data-runner-device-change={runner}>
	<div class="flex flex-col gap-[3px]">
		<span class="text-[13.5px] font-semibold text-fg">{runner} connected from another machine</span>
		<span class="text-[12px] leading-[1.5] text-fg-3">
			It gets no work until you decide. Approve it if you moved the runner or reinstalled the machine; reject it if you do not recognise it, and rotate the token.
		</span>
	</div>
	<dl class="m-0 grid grid-cols-[auto_1fr] gap-x-[14px] gap-y-[4px] rounded-[8px] bg-input px-[12px] py-[10px] text-[12px]">
		<dt class="text-fg-5">Pinned to</dt>
		<dd class="m-0 truncate font-mono text-fg-3">{pinned ? `${pinned.hostname} · ${pinned.os}` : "—"}</dd>
		<dt class="text-fg-5">Now from</dt>
		<dd class="m-0 truncate font-mono text-fg">{incoming.hostname} · {incoming.os}{incoming.ip ? ` · ${incoming.ip}` : ""}</dd>
		<dt class="text-fg-5">First seen</dt>
		<dd class="m-0 text-fg-3">{incoming.since}{waiting ? " · waiting now" : " · not connected"}</dd>
	</dl>
	<div class="flex flex-wrap items-center gap-[8px]">
		<Button size="sm" loading={busy === "approve"} disabled={busy !== null} onclick={onapprove}>Approve this machine</Button>
		<Button variant="ghost" size="sm" class="text-red-text" loading={busy === "reject"} disabled={busy !== null} onclick={onreject}>Reject</Button>
	</div>
</div>
