<script lang="ts">
	import { AppCard } from "@yard/shared/ui";
	import { AppSpec, type ResolvedApp } from "@yard/shared/contract";

	type InstanceState = NonNullable<ResolvedApp["instance"]>["state"];

	let { apps = "one", appState = "running" }: { apps?: string; appState?: string } = $props();

	function app(name: string, instanceState: InstanceState | null, url: string | null, visibility: "team" | "public" = "team"): ResolvedApp {
		return {
			repo: "acme/storefront",
			repoId: "repo_1",
			name,
			source: "workspace",
			spec: AppSpec.parse({ kind: "service", start: "bun run start", ports: [{ port: 3000 }] }),
			overrides: null,
			missing: [],
			noWorktree: false,
			envIssues: 0,
			instance: instanceState
				? {
						id: `inst_${name}`,
						state: instanceState,
						urls: url ? [{ port: "web", url, visibility, kind: "domain" }] : [],
						sourceSha: "4f2c1a9",
						runnerId: "runner_1",
						startedBy: "user_1",
						error: instanceState === "error" ? "exit code 1" : null,
						updatedAt: "2026-10-22T09:12:00Z",
					}
				: null,
		};
	}

	const list = $derived(
		apps === "several"
			? [
					app("web", "running", "https://web-checkout-storefront.apps.acme.dev"),
					app("api", "building", null),
					app("docs", "running", "https://docs-checkout-storefront.yrd.sh", "public"),
					app("worker", "error", null),
				]
			: [app("web", appState === "none" ? null : (appState as InstanceState), appState === "running" ? "https://web-checkout-storefront.apps.acme.dev" : null)],
	);
</script>

<div class="w-[min(560px,100%)]">
	<AppCard apps={list} appsHref="#apps" />
</div>
