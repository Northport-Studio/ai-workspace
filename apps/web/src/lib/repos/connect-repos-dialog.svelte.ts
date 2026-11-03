/** "Connect a repository" over a workspace page: the GitHub connection, the organization's repositories, and adding one to the workspace. What `ConnectReposDialog` draws. */
import { untrack } from "svelte";
import { WorkspaceRepositories } from "#lib/settings/repositories.svelte.ts";
import { GithubState } from "#lib/state/github.svelte.ts";
import { ReposState } from "#lib/state/repos.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

export interface ConnectReposProps {
	orgId: string;
	workspaceId: string;
	canEdit: boolean;
	next: string;
}

/** Call while the component starts: the effects run for as long as it is there. */
export function connectReposDialog(props: () => ConnectReposProps) {
	const github = new GithubState(() => props().orgId);
	const repos = new ReposState(() => props().orgId);
	const mounted = untrack(() => new WorkspaceRepositories(props().workspaceId, props().orgId));

	$effect(() => {
		if (!props().orgId) return;
		untrack(() => {
			void github.load();
			void repos.load();
			void mounted.load();
		});
		return () => repos.dispose();
	});

	// What can be connected depends on who is connected: read it once that is known, and again when it changes.
	$effect(() => {
		const me = github.me;
		if (!me) return;
		untrack(() => (me.connected && me.usable !== false ? void repos.loadAvailable() : repos.markUnconnected()));
	});

	const needsApp = $derived(!!github.status?.configured && github.installations.length === 0);
	const inWorkspace = $derived(new Set(mounted.repos.map((entry) => entry.repo.fullName)));
	const adding = $derived(mounted.adding ? (repos.repos.find((repo) => repo.id === mounted.adding)?.fullName ?? mounted.adding) : null);
	const workspace = $derived(
		props().canEdit && !mounted.loading ? { has: (fullName: string) => inWorkspace.has(fullName), busy: adding, add: (fullName: string) => void add(fullName) } : undefined,
	);
	// Connected to the organization, not in this workspace, and not in the GitHub list below (no GitHub connection, or an account that cannot see it).
	const unlisted = $derived(
		workspace && repos.availableLoaded && !repos.query.trim() ? repos.repos.filter((repo) => !inWorkspace.has(repo.fullName) && !repos.available.some((a) => a.fullName === repo.fullName)) : [],
	);

	async function add(fullName: string) {
		const repo = repos.repos.find((r) => r.fullName === fullName);
		if (!repo) return;
		if (await mounted.add(repo.id)) toasts.show(`Added ${fullName} to the workspace`);
		else toasts.show(mounted.error ?? "Could not add the repository", "error");
	}

	async function install() {
		if (!(await github.install(props().next))) toasts.show(github.error ?? "Could not reach GitHub", "error");
	}

	async function reconnect() {
		if (!(await github.connect(props().next))) toasts.show(github.error ?? "Could not reach GitHub", "error");
	}

	return {
		github,
		repos,
		get needsApp() { return needsApp; },
		get inWorkspace() { return inWorkspace; },
		get adding() { return adding; },
		get workspace() { return workspace; },
		get unlisted() { return unlisted; },
		add,
		install,
		reconnect,
	};
}
