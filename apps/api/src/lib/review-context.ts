/**
 * "Ask about this" on a change of the review digest: what the project's agent is told about it. The change's paths,
 * kind, proof, reach (and how it was measured) and its structure hunks, read from the last ready digest of the
 * repository, never from the browser.
 */
import type { ReviewChange } from "@yard/shared/contract";
import { and, desc, eq } from "drizzle-orm";
import type { AppDeps } from "../deps.ts";
import { containerRepo, repo, reviewDigest } from "../db/schema/index.ts";

/** Hunk lines given per change: enough to talk about it, the files are in the worktree for the rest. */
const MAX_LINES = 160;

export function describeChange(change: ReviewChange, headSha: string): string {
	const out = [
		`Change id: ${change.id}`,
		`Kind: ${change.kind} (listed under ${change.group}); read as ${change.readAs}`,
		`Paths: ${change.paths.join(", ")}`,
		`+${change.additions} −${change.deletions}. ${change.summary}`,
	];
	if (change.reach) out.push(`Reach: ${change.reach.callers} callers outside tests, ${change.reach.testCallers} in tests${change.reach.through ? `, ${change.reach.through}` : ""}. ${change.reach.note}`);
	if (change.proof) out.push(`Proof: ${change.proof.rule}, ${change.proof.holds ? "holds" : "does not hold"}. ${change.proof.detail}`);
	let budget = MAX_LINES;
	for (const hunk of change.hunks) {
		if (budget <= 0) break;
		const lines = hunk.lines.slice(0, budget);
		budget -= lines.length;
		const sign = { add: "+", del: "-", rename: "~", context: " ", collapsed: "…" } as const;
		out.push("", `${hunk.path}: ${hunk.header}`, "```diff", ...lines.map((l) => (l.kind === "collapsed" ? `… ${l.text}` : `${sign[l.kind]}${l.newLine ?? l.oldLine ?? ""}: ${l.text}`)), "```");
	}
	out.push("", `From the review digest at ${headSha.slice(0, 7)}. Cite what you say as path:line.`);
	return out.join("\n");
}

export async function describeReviewChanges(deps: Pick<AppDeps, "db">, containerId: string, asked: { repo: string; changeId: string }[]): Promise<{ lines: string[]; notes: { title: string; path: string; text: string }[] }> {
	const lines: string[] = [];
	const notes: { title: string; path: string; text: string }[] = [];
	for (const slug of new Set(asked.map((a) => a.repo))) {
		const [found] = await deps.db
			.select({ digest: reviewDigest.digest, headSha: reviewDigest.headSha })
			.from(reviewDigest)
			.innerJoin(repo, eq(repo.id, reviewDigest.repoId))
			.innerJoin(containerRepo, and(eq(containerRepo.containerId, reviewDigest.containerId), eq(containerRepo.repoId, reviewDigest.repoId)))
			.where(and(eq(reviewDigest.containerId, containerId), eq(repo.slug, slug), eq(reviewDigest.status, "ready")))
			.orderBy(desc(reviewDigest.computedAt))
			.limit(1);
		if (!found?.digest) continue;
		for (const a of asked.filter((x) => x.repo === slug)) {
			const change = found.digest.changes.find((c) => c.id === a.changeId);
			if (!change) continue;
			const name = change.symbol?.name ?? change.paths[0]!;
			lines.push(`The reviewer asks about ${name} (${change.kind}) in ${slug}: see the note "Change ${name}". Answer from the code; you cannot mark anything read or approve the pull request.`);
			notes.push({ title: `Change ${name}`, path: `${slug}/${change.paths[0]}`, text: describeChange(change, found.headSha) });
		}
	}
	return { lines, notes };
}
