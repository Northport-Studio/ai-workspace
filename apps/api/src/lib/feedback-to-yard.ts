import { feedbackRunnerLine, newId, RequestError } from "@yard/shared";
import type { FeedbackContext, FeedbackToYard } from "@yard/shared/contract";
import { eq, like } from "drizzle-orm";
import { setting } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";

/**
 * "Also send feedback to the Yard team" (Admin › Feedback): a self-hosted install's in-app "Send feedback" entries
 * are forwarded to the official Yard's published feedback form (`POST <submit address>`, no key, the same form any
 * product can post to: v1/feedback-inbox.ts). Off by default. Only what the entry says travels: its kind, title,
 * details, the page it came from and, for an environment gap, the runner's line. Never who sent it (no name, no email).
 * On the official Yard itself the setting is not offered: its admins are the Yard team.
 */

/** The `setting` key: `{ on, submitUrl }`; absent means off, with the default address. */
export const FEEDBACK_TO_YARD_KEY = "feedback.toYard";
export const PENDING_PREFIX = "feedback.toYard.pending.";

/** The official Yard's feedback form, where forwarded feedback goes unless an admin names another. */
export const OFFICIAL_FEEDBACK_SUBMIT_URL = "https://api.useyard.app/v1/feedback-forms/yard";

const OFFICIAL_API_HOST = "api.useyard.app";

type Deps = Pick<AppDeps, "db" | "env">;

/** This server is the official Yard (useyard.app). */
export function isOfficialInstance(env: Pick<AppDeps["env"], "PUBLIC_API_URL">): boolean {
	try {
		return new URL(env.PUBLIC_API_URL).host === OFFICIAL_API_HOST;
	} catch {
		return false;
	}
}

/** A submit address an admin may set: an https form address (`…/v1/feedback-forms/<slug>`), nothing else. */
export function validSubmitUrl(url: string): boolean {
	try {
		const u = new URL(url);
		return u.protocol === "https:" && !u.username && !u.password && /\/v1\/feedback-forms\/[^/]+$/.test(u.pathname);
	} catch {
		return false;
	}
}

export async function feedbackToYard(deps: Deps): Promise<FeedbackToYard> {
	const official = isOfficialInstance(deps.env);
	const [row] = await deps.db.select({ value: setting.value }).from(setting).where(eq(setting.key, FEEDBACK_TO_YARD_KEY));
	const value = (row?.value ?? {}) as { on?: unknown; submitUrl?: unknown };
	const submitUrl = typeof value.submitUrl === "string" && validSubmitUrl(value.submitUrl) ? value.submitUrl : OFFICIAL_FEEDBACK_SUBMIT_URL;
	const pending = await deps.db.select({ value: setting.value }).from(setting).where(like(setting.key, `${PENDING_PREFIX}%`));
	const errors = pending.map((r) => (r.value as { error?: string }).error).filter(Boolean);
	return { on: !official && value.on === true, submitUrl, defaultSubmitUrl: OFFICIAL_FEEDBACK_SUBMIT_URL, official, ...(pending.length ? { delivery: { pending: pending.length, error: errors.at(-1) ?? null } } : {}) };
}

/** Turns forwarding on or off; an empty address means the official form again. The official Yard refuses it. */
export async function setFeedbackToYard(deps: Deps, next: { on: boolean; submitUrl?: string | null }, fetcher: typeof fetch = fetch): Promise<FeedbackToYard> {
	const current = await feedbackToYard(deps);
	if (current.official) throw new RequestError(409, "official_instance", "This is the official Yard: its feedback already reaches the Yard team.");
	const submitUrl = next.submitUrl === undefined ? current.submitUrl : next.submitUrl?.trim() || OFFICIAL_FEEDBACK_SUBMIT_URL;
	if (!validSubmitUrl(submitUrl)) throw new RequestError(400, "invalid_submit_url", "Use the https address of a Yard feedback form, ending in /v1/feedback-forms/<name>.");
	if (next.on) {
		try {
			const response = await fetcher(submitUrl, { signal: AbortSignal.timeout(10_000), redirect: "error" });
			if (!response.ok) throw new Error(`The form returned HTTP ${response.status}.`);
			const form = await response.json() as { slug?: string; email?: string };
			if (!form.slug || !["optional", "off"].includes(form.email ?? "")) throw new Error("Use a published form that accepts feedback without an email address.");
		} catch (error) {
			throw new RequestError(400, "feedback_destination_unavailable", `Forwarding was not enabled. ${error instanceof Error ? error.message : "The form could not be reached."}`);
		}
	}
	const value = { on: next.on, submitUrl };
	await deps.db.insert(setting).values({ key: FEEDBACK_TO_YARD_KEY, value }).onConflictDoUpdate({ target: setting.key, set: { value, updatedAt: new Date() } });
	return feedbackToYard(deps);
}

/** What goes to the form: the entry, without who sent it. */
export function forwardedEntry(input: { kind: "feature" | "bug" | "other"; title: string; body: string; area?: "environment"; context?: FeedbackContext | null }): { kind: "feature" | "bug" | "other"; title: string; body: string; page?: string } {
	const runner = input.area === "environment" && input.context?.runner ? `\n\nRunner: ${feedbackRunnerLine(input.context.runner)}` : "";
	const tag = input.area ? `[${input.area}] ` : "";
	const page = input.context?.path ? String(input.context.path).slice(0, 300) : undefined;
	return { kind: input.kind, title: `${tag}${input.title}`.slice(0, 140), body: `${input.body}${runner}`.slice(0, 5000), ...(page ? { page } : {}) };
}

const deliveries = new WeakMap<object, Promise<void>>();

/** Durable, anonymous deliveries survive a restart and are retried while forwarding remains enabled. */
export function retryFeedbackToYard(deps: Deps, fetcher: typeof fetch = fetch): Promise<void> {
	const running = deliveries.get(deps.db);
	if (running) return running;
	const work = (async () => {
		const destination = await feedbackToYard(deps);
		if (!destination.on) return;
		const queued = await deps.db.select().from(setting).where(like(setting.key, `${PENDING_PREFIX}%`)).limit(50);
		for (const row of queued) {
			const value = row.value as { entry: ReturnType<typeof forwardedEntry>; attempts: number; error?: string };
			try {
				const response = await fetcher(destination.submitUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(value.entry), redirect: "error", signal: AbortSignal.timeout(10_000) });
				if (!response.ok) throw new Error(`HTTP ${response.status}`);
				await deps.db.delete(setting).where(eq(setting.key, row.key));
			} catch (error) {
				await deps.db.update(setting).set({ value: { ...value, attempts: value.attempts + 1, error: String(error).slice(0, 300) }, updatedAt: new Date() }).where(eq(setting.key, row.key));
			}
		}
	})().finally(() => deliveries.delete(deps.db));
	deliveries.set(deps.db, work);
	return work;
}

/** Store before sending; an unavailable destination cannot lose the forwarded entry, and never slows the sender. */
export async function forwardToYard(deps: Deps, input: Parameters<typeof forwardedEntry>[0], fetcher: typeof fetch = fetch): Promise<void> {
	try {
		const to = await feedbackToYard(deps);
		if (!to.on) return;
		await deps.db.insert(setting).values({ key: `${PENDING_PREFIX}${newId("fbk")}`, value: { entry: forwardedEntry(input), attempts: 0 } });
		// The row is stored; delivery runs on its own so the person's request doesn't wait on the destination.
		void retryFeedbackToYard(deps, fetcher).catch((err) => console.error(JSON.stringify({ tag: "feedback_to_yard_failed", error: String(err) })));
	} catch (err) {
		console.error(JSON.stringify({ tag: "feedback_to_yard_failed", error: String(err) }));
	}
}
