<script lang="ts">
	import { Avatar, MessageHoverBar } from "@yard/shared/ui";

	interface Props {
		mine: boolean;
		pinned: boolean;
	}

	let { mine, pinned }: Props = $props();
	const noop = () => {};
</script>

<div style="width: 560px; padding-top: 24px;">
	<div class="p-msg line is-hover">
		<Avatar name="Hannah Lee" seed="u2" size={28} />
		<div class="p-msg-body">
			<div class="p-msg-meta"><b>Hannah Lee</b><span class="p-c3 p-num">11:20</span></div>
			<p>The drain on the north side is blocked again. Can someone look before Friday?</p>
		</div>
		<MessageHoverBar onreact={noop} onreply={noop} onask={noop} onlink={noop} onitem={noop} oncopy={noop} onpin={noop} {pinned} onunread={noop} onedit={mine ? noop : undefined} ondelete={mine ? noop : undefined} />
	</div>
</div>
