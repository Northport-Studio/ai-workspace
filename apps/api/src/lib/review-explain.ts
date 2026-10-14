/**
 * The agent's part of the review brief. When a digest becomes ready, one request goes to the project's agent through
 * its chat queue (one turn, in the project's first chat). Its reply carries a `json review-explanations` block with
 * the "What changed" bullets and one sentence per Read first change, each pointing at change ids. That block is
 * checked against a strict schema and stored on the digest; it has no field for groups, folds, order or ticks. When
 * the agent fails or writes something else, the brief shows without it.
 */
import { newId } from "@yard/shared";
import type { ReviewDigest } from "@yard/shared/contract";
import { parseReviewExplanations } from "@yard/shared/review";
import { and, desc, eq } from "drizzle-orm";
import type { AppDeps } from "../deps.ts";
import { chatMessage, containerRepo, repo, reviewDigest, user } from "../db/schema/index.ts";
import type { TurnEnd } from "./chat/engine.ts";
import type { ContainerRow } from "./containers.ts";

type DigestRow = typeof reviewDigest.$inferSelect;

/** Opens the request: the chat shows one system line for it instead of its text. */
export const REVIEW_EXPLAIN_MARK = "<!-- yard:review-explanations -->";

/** Read first changes and setup items given in full; the rest is counted. */
const LISTED = 40;

/** The one sentence the reply opens with. */
export function explainOpening(prNumber: number | null, headSha: string): string {
	return `I wrote the brief for ${prNumber ? `#${prNumber}` : "this branch"} from the diff at ${headSha.slice(0, 7)}. Folding and the order come from the analysis, not from me: each fold shows its proof, and each count says how it was measured. Ask me about any change. I can't mark anything read or approve the pull request.`;
}

export function explainRequest(digest: ReviewDigest, repoName: string, prNumber: number | null): string {
	const first = digest.changes.filter((c) => c.group === "readFirst");
	const rest = digest.changes.filter((c) => c.group !== "readFirst");
	const line = (c: ReviewDigest["changes"][number]) => `- \`${c.id}\` ${c.kind}; ${c.paths.slice(0, 3).join(", ")}; +${c.additions} −${c.deletions}; ${c.summary}${c.reach ? ` Reach: ${c.reach.callers} callers${c.reach.through ? `, ${c.reach.through}` : ""}.` : ""}`;
	return [
		REVIEW_EXPLAIN_MARK,
		`Yard computed the review digest of ${repoName}${prNumber ? ` #${prNumber}` : ""} (${digest.baseSha.slice(0, 7)}..${digest.headSha.slice(0, 7)}): ${digest.stats.linesChanged} lines changed, ${digest.stats.linesToRead} to read closely. Write the words of the review brief. Read the code in the worktree where a summary is not enough.`,
		"",
		`Read first (${first.length}):`,
		...first.slice(0, LISTED).map(line),
		...(first.length > LISTED ? [`- and ${first.length - LISTED} more`] : []),
		"",
		`Everything else (${rest.length} changes): ${["newCode", "moved", "sameEdit", "setup", "tests", "folded"].map((g) => `${rest.filter((c) => c.group === g).length} ${g}`).join(", ")}.`,
		...rest.filter((c) => c.group === "newCode").slice(0, 15).map(line),
		"",
		"Before you deploy:",
		...digest.setup.slice(0, LISTED).map((s) => `- ${s.title}: ${s.detail}`),
		"",
		"Reply in exactly this shape and nothing else:",
		"",
		explainOpening(prNumber, digest.headSha),
		"",
		"```json review-explanations",
		'{ "whatChanged": [{ "text": "<one plain sentence about what changed for the people who use it>", "changeIds": ["<change id from the lists above>"] }], "perChange": { "<Read first change id>": "<one sentence: what it does now>" } }',
		"```",
		"",
		"Three to six whatChanged bullets, each pointing at the change ids it comes from. One perChange sentence for each Read first change. Use only change ids listed above. Do not change any file, do not commit, and do not say a change is safe to skip.",
	].join("\n");
}

export class ReviewExplainer {
	constructor(private readonly deps: Pick<AppDeps, "db" | "chats" | "review">) {}

	install(): void {
		this.deps.review.onReady = (row, ctr) => void this.queue(row, ctr).catch((err) => console.error(JSON.stringify({ tag: "review_explain_failed", digestId: row.id, error: String(err) })));
		this.deps.chats.turnEnded.push((end) => this.onTurnEnd(end));
	}

	/** Asks the project's agent for the explanations, as the project's creator, in its first chat. */
	async queue(row: DigestRow, ctr: ContainerRow): Promise<void> {
		if (!row.digest || !ctr.createdBy) return;
		const { db, chats } = this.deps;
		const [actor] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, ctr.createdBy));
		const [r] = await db.select({ name: repo.fullName, prNumber: containerRepo.prNumber }).from(containerRepo).innerJoin(repo, eq(repo.id, containerRepo.repoId)).where(and(eq(containerRepo.containerId, ctr.id), eq(containerRepo.repoId, row.repoId)));
		if (!actor || !r) return;
		const chatRow = await chats.primary(ctr.workspaceId, ctr.id, ctr.createdBy);
		const itemId = newId("que");
		await db.update(reviewDigest).set({ explanationStatus: "queued", explanationItemId: itemId }).where(eq(reviewDigest.id, row.id));
		try {
			await chats.send(chatRow, actor, { text: explainRequest(row.digest, r.name, r.prNumber), id: itemId }, "chat");
		} catch (err) {
			await db.update(reviewDigest).set({ explanationStatus: "failed" }).where(eq(reviewDigest.id, row.id));
			throw err;
		}
	}

	private async onTurnEnd(end: TurnEnd): Promise<void> {
		if (!end.itemId || end.continues || end.held) return;
		const [row] = await this.deps.db.select().from(reviewDigest).where(eq(reviewDigest.explanationItemId, end.itemId));
		if (!row) return;
		const [reply] = end.ok ? await this.deps.db.select({ text: chatMessage.text }).from(chatMessage).where(and(eq(chatMessage.chatId, end.chat.id), eq(chatMessage.role, "agent"))).orderBy(desc(chatMessage.seq)).limit(1) : [];
		await this.store(row, reply?.text ?? null);
	}

	/** Keeps what the reply says, when it fits the schema; the brief shows without it otherwise. */
	async store(row: DigestRow, reply: string | null): Promise<boolean> {
		const explanations = reply && row.digest ? parseReviewExplanations(reply, row.digest) : null;
		await this.deps.db
			.update(reviewDigest)
			.set(explanations ? { explanations, explanationStatus: "ready" } : { explanationStatus: "failed" })
			.where(eq(reviewDigest.id, row.id));
		return !!explanations;
	}
}
