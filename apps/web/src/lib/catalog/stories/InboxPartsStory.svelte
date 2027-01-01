<script lang="ts">
	import { InboxRow, Letter, RuleEditor, RuleRow, ThreadInfo, type RuleDraft } from "@yard/shared/ui";

	/** The Inbox's parts (W31, W33): a row in its states, a thread's info card, a letter, a rule and its editor. */
	let { part = "row", unread = true, tested = true }: { part?: "row" | "thread" | "letter" | "rule" | "editor"; unread?: boolean; tested?: boolean } = $props();

	// ui-state: the story's draft as the editor changes it
	let draft = $state<RuleDraft>({ name: "Vendor invoices", senderDomain: "vendor.example", sender: "", to: "", subjectContains: "Invoice", source: "", hasAttachment: false, folder: "f1", label: "billing", owner: "", fileIntoProject: "", replyDueHours: "", markRead: true, skipInbox: false });
	// ui-state: the story's open letter
	let open = $state(true);
</script>

<div class="p-list" style:width="100%" style:max-width={part === "thread" || part === "editor" ? "720px" : "560px"}>
	{#if part === "row"}
		<InboxRow id="t1" from="Claude" kind="agent" agent="claude" badge={{ label: "Question", tone: "warning", icon: "message-circle-question" }} via="in #harbor" project={{ key: "ENG", name: "Engine", hue: 4 }} time="09:12" subject="Which retry policy for the sync worker?" preview="Two options: back off up to 5 minutes, or give up after 3 tries." chips={[{ type: "issue", id: "ENG-12", title: "Sync worker retries" }]} acts={[{ id: "a", label: "Back off", primary: true }, { id: "b", label: "Give up" }]} {unread} />
		<InboxRow id="t4" from="Claude" kind="agent" agent="claude" badge={{ label: "Running", tone: "info" }} project={{ key: "ENG", name: "Engine", hue: 4 }} time="09:40" subject="Sync worker retries" chips={[{ type: "issue", id: "ENG-12", title: "Sync worker retries" }]} run={{ number: 1192, machine: "gpu-box", additions: 120, deletions: 14, files: 6, step: "Running tests · 3 of 5", progress: 60 }} {unread} />
		<InboxRow id="t2" from="Mo Fjord" kind="person" time="Yesterday" subject="Re: April invoice" preview="Thanks, the numbers look right." unread={false} checked />
		<InboxRow id="t3" from="CI" kind="source" icon="circle-x" tone="danger" badge={{ label: "Failed", tone: "danger" }} time="Mon" subject="main: 3 tests failed" />
	{:else if part === "thread"}
		<ThreadInfo source={{ label: "Agent question", icon: "bot" }} via="in #harbor" status="open" statuses={[{ value: "open", label: "Open" }, { value: "waiting", label: "Waiting" }, { value: "done", label: "Done" }]} fields={[{ label: "About", value: "Retries", icon: "tag" }, { label: "Reply due", value: "Today 17:00", icon: "clock" }, { label: "Owner", value: "Ada Lind", icon: "user" }, { label: "Item", value: "ENG-12", chip: { type: "issue", id: "ENG-12", title: "Retries" } }]} links={[{ ref: "item:ENG-12", type: "issue", id: "ENG-12", title: "Sync worker retries" }]} offers={[{ id: "o1", label: "Which retry policy?", kind: "answer", options: ["Back off", "Give up"] }]} />
	{:else if part === "letter"}
		<Letter from="Mo Fjord" to="mo@fjord.example to Ada Lind" time="Tue 14:02" body={"Hi Ada,\n\nThe April invoice is attached. Could you confirm the hours?\n\nMo"} attachments={[{ name: "invoice-april.pdf", meta: "84 KB" }]} collapsed={!open} ontoggle={() => (open = !open)} />
	{:else if part === "rule"}
		<RuleRow id="r1" name="Vendor invoices" when="from vendor.example, subject has “Invoice”" then="file in Billing, label billing, mark read" enabled first />
		<RuleRow id="r2" name="CI noise" when="comes in as tests and ci" then="skip the inbox" enabled={false} last />
	{:else}
		<RuleEditor {draft} saved folders={[{ value: "", label: "No folder" }, { value: "f1", label: "Billing" }]} projects={[{ value: "", label: "No project" }]} people={[{ value: "", label: "No one" }]} sources={[{ value: "", label: "Any source" }]} preview={tested ? { scanned: 40, rows: [{ id: "t9", subject: "Invoice 2026-04", from: "billing@vendor.example", time: "Tue" }, { id: "t8", subject: "Invoice 2026-03", from: "billing@vendor.example", time: "Mar 3" }] } : null} onchange={(d) => (draft = d)} />
	{/if}
</div>
