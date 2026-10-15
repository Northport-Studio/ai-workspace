<script lang="ts">
	import type { ThemeActions } from "../registry.ts";
	let { actions: _actions }: { actions: ThemeActions } = $props();
</script>

<div class="decor-session">⚠ Your session will expire in 04:59. <u>Extend session</u> · Unsaved changes may be lost.</div>
<div class="decor-ribbon"><span>💾 Save</span><span>💾 Save and Close</span><span>📋 Save as Draft</span><span>❌ Cancel</span><span>🖨 Print</span><span>📤 Export to Excel</span><span>⟳ Refresh</span><span class="req">* = required field</span></div>
