/**
 * Report broken (plan 04): the first read of what went wrong with a mod, from its failed run, its webhooks and its
 * secrets, before the agent looks further. It names one cause and the fixes a person can take: enter the key again
 * (and where on the setup page), wait out a rate limit, add a host, or have the agent draft a change. Pure.
 */
import type { ModDiagnosis, ModFix, ModSecretStatus, ModSetupStep } from "../contract/mod.ts";

export interface DiagnoseInput {
	modId: string;
	/** The failed run: its error and its steps (an http step's note is `GET host → 401 · secrets: A, B`). */
	run: { error: string | null; steps: { type: string; ok: boolean; note: string | null }[] } | null;
	secrets: ModSecretStatus[];
	setup: ModSetupStep[];
	webhooks: { id: string; system: string; failCount: number; lastError: string | null }[];
	rateLimitedUntil: string | null;
	now?: Date;
}

const fix = (kind: ModFix["kind"], label: string, extra: Partial<ModFix> = {}): ModFix => ({ kind, label, secret: null, setupStep: null, ...extra });

/** The setup step (1-based) that asks for a secret, or null. */
export const setupStepOf = (setup: ModSetupStep[], secret: string): number | null => {
	const at = setup.findIndex((s) => s.type === "secret" && s.name === secret);
	return at < 0 ? null : at + 1;
};

const clock = (iso: string) => new Date(iso).toISOString().slice(11, 16);

export function diagnoseRun(input: DiagnoseInput): ModDiagnosis {
	const now = input.now ?? new Date();
	const failed = input.run?.steps.find((s) => !s.ok) ?? null;
	const text = `${failed?.note ?? ""}\n${input.run?.error ?? ""}`;
	const usedSecrets = [...(failed?.note ?? "").matchAll(/secrets?: ([A-Z0-9_, ]+)/g)].flatMap((m) => m[1]!.split(/,\s*/).filter(Boolean));
	const keyFixes = (names: string[]) =>
		names.map((name) => {
			const step = setupStepOf(input.setup, name);
			return fix("secret", step ? `Enter ${name} again (setup step ${step})` : `Enter ${name} again on the setup page`, { secret: name, setupStep: step });
		});

	// A key that was never set: nothing else matters until it is.
	const missing = input.secrets.filter((s) => !s.ready && s.scope !== "member-optional");
	const named = /secret (\w+) is not set|no value for (\w+)/i.exec(text);
	if (named || (missing.length && /not set|missing/i.test(text))) {
		const names = named ? [named[1] ?? named[2]!] : missing.map((s) => s.name);
		return { cause: "missing_key", title: `${names.join(", ")} is not set`, detail: `The run needs ${names.join(" and ")}, and there is no value for the person who ran it. Set it on the mod's setup page.`, fixes: keyFixes(names) };
	}

	if (/→ 40[13]\b|\b40[13] (unauthori[sz]ed|forbidden)|invalid (api )?(key|token)|token (has )?expired|expired/i.test(text)) {
		const names = usedSecrets.length ? usedSecrets : input.secrets.map((s) => s.name);
		const host = /^\w+ (\S+) →/.exec(failed?.note ?? "")?.[1] ?? "the service";
		return {
			cause: "expired_key",
			title: names.length ? `${names.join(", ")} was refused by ${host}` : `${host} refused the call`,
			detail: `${host} answered ${/→ (\d{3})/.exec(failed?.note ?? "")?.[1] ?? "401"} to the ${failed?.type ?? "http"} step: the key was turned down. It has most likely expired or been revoked, or it lacks a permission the call needs. Make a new one and enter it again.`,
			fixes: [...keyFixes(names), fix("retry", "Run it again once the key is new")],
		};
	}

	if (input.rateLimitedUntil && new Date(input.rateLimitedUntil) > now) {
		return { cause: "rate_limited", title: `Waiting, rate limited until ${clock(input.rateLimitedUntil)}`, detail: "The service asked Yard to slow down. Syncs and calls start again by themselves after that time.", fixes: [fix("wait", `Wait until ${clock(input.rateLimitedUntil)}`)] };
	}
	if (/→ 429|rate limited/i.test(text)) return { cause: "rate_limited", title: "Rate limited by the service", detail: "The service turned the call down for too many requests. It is tried again after the wait it asked for.", fixes: [fix("wait", "Wait, then run it again")] };

	const blocked = /blocked: (\S+) is not under needs/i.exec(text);
	if (blocked) return { cause: "blocked_host", title: `Blocked a call to ${blocked[1]}`, detail: `The mod called ${blocked[1]}, which its mod.json does not list under needs. Yard only lets a mod reach the hosts it lists.`, fixes: [fix("network", `Add network: ${blocked[1]} in a draft (asks an admin)`), fix("draft", "Have the agent draft a fix")] };

	if (/offline|no computer|runner_offline/i.test(text)) return { cause: "computer_offline", title: "The workspace's computer is offline", detail: "Outside calls run on the workspace's computer. It is not connected.", fixes: [fix("retry", "Run it again once the computer is back")] };

	const hook = input.webhooks.find((w) => w.failCount > 0 && /signature|token|refused/i.test(w.lastError ?? ""));
	if (!input.run && hook) {
		return { cause: "webhook_signature", title: `Webhook for ${hook.system} refused ${hook.failCount} time${hook.failCount === 1 ? "" : "s"}`, detail: `${hook.lastError ?? "The signature did not match"}. The service is signing with another secret than Yard's: copy the secret again into the service, or make a new one.`, fixes: [fix("webhook", "Show the webhook's address and secret again"), fix("setup", "Open the setup page")] };
	}

	if (/→ (404|410|422)|is not a|unexpected|cannot read|undefined|schema|not found/i.test(text) && failed?.type === "http") {
		return { cause: "outside_changed", title: "The service answered something the mod did not expect", detail: `${failed.note ?? ""}. The service may have changed its API, or the thing asked for is gone.`, fixes: [fix("draft", "Have the agent draft a change to the mod"), fix("retry", "Run it again")] };
	}
	if (failed) return { cause: "step_bug", title: `The ${failed.type} step failed`, detail: failed.note ?? input.run?.error ?? "No reason was given.", fixes: [fix("draft", "Have the agent draft a fix"), fix("retry", "Run it again")] };
	return { cause: "unknown", title: "Nothing failed that Yard can see", detail: "No failed run, refused webhook or missing key. Tell the agent what you saw.", fixes: [fix("draft", "Describe it to the agent")] };
}
