import { describe, expect, test } from "bun:test";
import { checkModFiles, modSecrets } from "./index.ts";

const parse = (_: string, text: string) => Bun.YAML.parse(text);

describe("checking a mod with step 3 parts", () => {
	const manifest = (extra: Record<string, unknown> = {}) => ({
		id: "acme",
		name: "Acme",
		version: "1.0.0",
		needs: ["network: api.acme.test", "oauth: acme", "secret: ACME_CLIENT_ID", "secret: ACME_CLIENT_SECRET"],
		oauth: { acme: { authorize: "https://acme.test/authorize", token: "https://api.acme.test/token", scopes: ["read"], clientId: "{{ secrets.ACME_CLIENT_ID }}", clientSecret: "{{ secrets.ACME_CLIENT_SECRET }}" } },
		actions: { "acme.go": { steps: "actions/go.yaml" } },
		...extra,
	});
	const files = (m: Record<string, unknown>, steps: string) => ({ "mod.json": JSON.stringify(m), "actions/go.yaml": steps, "scripts/go.ts": "console.log(1)" });
	const good = "steps:\n  - { type: script, run: scripts/go.ts, with: { token: '{{ secrets.OAUTH_ACME }}' } }\n  - { type: ai, prompt: 'Sum up {{ $last }}', schema: { type: object } }\n";

	test("script, ai and an OAuth provider check clean; the provider's token is a secret steps may read", () => {
		const checked = checkModFiles(files(manifest(), good), parse, "acme");
		expect(checked.problems).toEqual([]);
		expect(modSecrets(checked.manifest!).find((s) => s.oauth === "acme")).toEqual({ name: "OAUTH_ACME", scope: "person", oauth: "acme" });
	});

	test("an ai step may not read secrets; a script must be in the mod", () => {
		const checked = checkModFiles(files(manifest(), "steps:\n  - { type: ai, prompt: 'Use {{ secrets.OAUTH_ACME }}' }\n  - { type: script, run: scripts/missing.ts }\n"), parse, "acme");
		expect(checked.problems.map((p) => p.message)).toEqual(["an ai step cannot read secrets: what it is given goes to the agent", "script scripts/missing.ts is not in the mod"]);
	});

	test("a provider needs its need, its token host and a client secret that is a mod secret", () => {
		const m = manifest({
			needs: ["secret: ACME_CLIENT_ID"],
			oauth: { acme: { authorize: "https://acme.test/authorize", token: "https://api.acme.test/token", clientId: "{{ secrets.ACME_CLIENT_ID }}", clientSecret: "hunter2" } },
		});
		const messages = checkModFiles(files(m, "steps:\n  - { type: return, value: 1 }\n"), parse, "acme").problems.map((p) => p.message);
		expect(messages.some((p) => p.includes("oauth: acme under needs"))).toBe(true);
		expect(messages.some((p) => p.includes("api.acme.test"))).toBe(true);
		expect(messages.some((p) => p.includes("never written in the mod"))).toBe(true);
	});
});
