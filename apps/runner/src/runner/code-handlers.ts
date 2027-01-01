import { CODE_FEATURE, type RootRef } from "@yard/shared/protocol";
import { combinedCommit } from "../code/commit.ts";
import { addSuggestion, decideSuggestion, listSuggestions, type SuggestionStore } from "../code/suggestions.ts";
import { worktreeStates } from "../code/worktrees.ts";
import type { Runner } from "../runner.ts";

/** What `capabilities.features` says this runner has (the API checks before it calls). */
export const CODE_FEATURES = [CODE_FEATURE] as const;

/** `code.*` (plan A18, A19): a project's worktrees, one combined commit over them, inline suggestions. */
export function registerCodeHandlers(this: Runner): void {
	const r = this.registry;
	const worktree = (workspaceId: string, container: string, repo: string): RootRef => ({ workspaceId, scope: "worktree", container, repo });

	r.method("code.worktrees", async (p) => {
		const targets = [];
		for (const { repo, base } of p.repos) {
			const { root, spec } = await this.rooted(worktree(p.workspaceId, p.container, repo));
			targets.push({ repo, base, root, spec });
		}
		return { worktrees: await worktreeStates(this.gitOps, targets) };
	});

	r.method("code.commit", async (p) => {
		const targets = [];
		for (const repo of [...new Set(p.repos)]) {
			const { root, spec } = await this.rooted(worktree(p.workspaceId, p.container, repo));
			targets.push({ repo, root, spec });
		}
		const result = await combinedCommit({ git: this.git, gitOps: this.gitOps }, targets, p.message, p.author);
		const account = this.account(p.workspaceId);
		for (const { repo, sha } of result.commits) this.committed(account, worktree(p.workspaceId, p.container, repo), sha);
		return result;
	});

	const store = (p: { workspaceId: string; container: string; repo: string }): SuggestionStore => {
		const { account, root } = this.located(worktree(p.workspaceId, p.container, p.repo));
		return { home: account.home, container: p.container, repo: p.repo, root, owner: this.owner(account), chown: (abs) => this.accounts.chownTree(abs, account) };
	};
	r.method("code.suggestions.list", (p) => ({ suggestions: listSuggestions(store(p), p.path) }));
	r.method("code.suggestions.add", (p) => addSuggestion(store(p), p.suggestion, p.author));
	r.method("code.suggestions.decide", (p) => {
		const ref = worktree(p.workspaceId, p.container, p.repo);
		return decideSuggestion(store(p), p.id, p.decision, (path) => this.changed(this.account(p.workspaceId), ref, [path]));
	});
}
