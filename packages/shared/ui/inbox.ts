// inbox: the Inbox's parts (plan W31–W33) on Pane's inbox classes (`.p-row.multi`, `.p-iteminfo`, `.p-linkbar`,
// `.p-letter`): a thread in the list, what it is and its offers, a mail message, and a rule with its editor.
export { default as InboxRow, type InboxBadgeTone, type InboxRowAct, type InboxRowChip, type InboxRowRun } from "./inbox/InboxRow.svelte";
export { default as ThreadInfo, type ThreadField, type ThreadLink, type ThreadOffer } from "./inbox/ThreadInfo.svelte";
export { default as Letter, type LetterAttachment } from "./inbox/Letter.svelte";
export { default as RuleRow } from "./inbox/RuleRow.svelte";
export { default as RuleEditor, type RuleDraft, type RuleOption, type RulePreviewRow } from "./inbox/RuleEditor.svelte";
