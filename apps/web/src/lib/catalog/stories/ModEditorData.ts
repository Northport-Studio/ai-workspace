/* Fixtures for the mod editor (O33): the Jira sync mod of the mod page with a card view, its chat and its bus log. */
import type { ModDetail } from "@yard/shared/contract";
import type { ModChatLine } from "#lib/mods/editor/mod-chat.svelte.ts";
import type { BusLine } from "#lib/mods/editor/mod-workbench.svelte.ts";
import { MOD } from "./ModDetailData.ts";

const CARD = { title: "Jira issue", slot: "chat.card", body: [{ text: "ABC-123 · In Progress" }, { text: "Moved by the sync 4 minutes ago" }] };
const manifest = { ...(MOD.manifest as Record<string, unknown>), views: ["views/issue-card.json"] };

export const EDIT_MOD: ModDetail = {
	...MOD,
	manifest,
	files: { ...MOD.files, "mod.json": `${JSON.stringify(manifest, null, 2)}\n`, "views/issue-card.json": `${JSON.stringify(CARD, null, 2)}\n` },
};

export const CHAT: ModChatLine[] = [
	{ id: "m1", who: "me", name: "Mara Lind", text: "When moving an issue fails, try once more before telling me." },
	{ id: "m2", who: "agent", name: "Agent", text: "I added a **retry** step to `actions/move.yaml`: a failed move is tried once more, then it reports. The draft is ready to review on the right." },
	{ id: "m3", who: "me", name: "Mara Lind", text: "Good. Can the card show who moved it?" },
];

export const BUS: BusLine[] = [
	{ at: "11:58:02", event: "mod.run", text: "sync · 3 issues changed" },
	{ at: "11:58:04", event: "task.updated", text: "ABC-123 → In Progress" },
	{ at: "12:00:11", event: "mod.draft", text: "Retry a failed move once before it reports" },
];
