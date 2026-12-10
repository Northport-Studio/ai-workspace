import { effectiveWorkspaceRole } from "@yard/shared";
import type { AlertChannelKind, MonitorAlert, MonitorAlertEvent, MonitorAlertSettings } from "@yard/shared/contract";
import { secureFetch } from "@yard/monitors";
import { and, desc, eq } from "drizzle-orm";
import { monitorAlert, monitorAlertChannel, orgMember, runner, workspace, workspaceMember } from "../../db/schema/index.ts";
import type { AlertState } from "../../db/schema/monitors.ts";
import type { AppDeps } from "../../deps.ts";
import { renderEmail } from "../email-layout.ts";
import { notify, settle, subjects } from "../notify.ts";
import { customerSecretForRunner } from "../vault.ts";

/** How long an alert for a sealed webhook waits for a runner of its org to come online. */
const RETRY_FOR_MS = 60 * 60_000;
import { personalPolicy } from "../workspace-scope.ts";

/**
 * Monitor alerts (docs/monitors.md → Alerts), ported from Internalize's
 * flows/alerts.ts and cron-monitor/alerts.ts: a fail threshold, a cooldown
 * while it keeps failing, one recovery alert. Delivered to everyone who can
 * see the workspace (in-app, and by email when their "Monitor alerts" switch
 * is on), and to the workspace's channels: email addresses and webhooks
 * (Slack and Discord get their own payloads).
 */

export type Outcome = "fail" | "pass" | "skip";

/** The pure decision: what one outcome does to a monitor's alert state, and which alert (if any) goes out. */
export function nextAlertState(state: AlertState, settings: MonitorAlertSettings, outcome: Outcome, now: Date): { state: AlertState; send: "failing" | "recovered" | null } {
	if (outcome === "skip") return { state, send: null };
	if (outcome === "pass") {
		const recovered = state.alerting && settings.enabled && settings.notifyRecovery;
		return { state: { failStreak: 0, alerting: false, lastAlertAt: state.lastAlertAt }, send: recovered ? "recovered" : null };
	}
	const failStreak = state.failStreak + 1;
	if (!settings.enabled || failStreak < settings.failThreshold) return { state: { ...state, failStreak }, send: null };
	const cooling = state.alerting && state.lastAlertAt !== null && now.getTime() - new Date(state.lastAlertAt).getTime() < settings.cooldownMinutes * 60_000;
	if (cooling) return { state: { ...state, failStreak }, send: null };
	return { state: { failStreak, alerting: true, lastAlertAt: now.toISOString() }, send: "failing" };
}

export interface AlertInput {
	orgId: string;
	workspaceId: string;
	monitorKind: "flow" | "cron" | "runner";
	monitorId: string;
	monitorName: string;
	event: MonitorAlertEvent;
	title: string;
	message: string;
	/** In the web app, from its origin. */
	href: string;
}

export type AlertListener = (input: AlertInput) => Promise<void> | void;

const TONE: Record<MonitorAlertEvent, "bad" | "good" | "warn"> = {
	failing: "bad",
	failed: "bad",
	stuck: "bad",
	late: "warn",
	slow: "warn",
	runner_offline: "bad",
	recovered: "good",
	runner_online: "good",
};

/** Slack and Discord get their own payload (`detectChannelKind`, shared so a browser that seals the URL can tell). */
export { detectChannelKind } from "@yard/shared/contract";

export function webhookPayload(kind: AlertChannelKind, input: AlertInput, link: string): unknown {
	const icon = TONE[input.event] === "good" ? "✅" : TONE[input.event] === "warn" ? "⚠️" : "🔴";
	if (kind === "slack") return { text: `${icon} ${input.title}`, blocks: [{ type: "section", text: { type: "mrkdwn", text: `*${input.title}*\n${input.message}\n<${link}|Open in Yard>` } }] };
	if (kind === "discord") return { content: `${icon} **${input.title}**\n${input.message}\n${link}` };
	return { event: input.event, monitor: { kind: input.monitorKind, id: input.monitorId, name: input.monitorName }, workspaceId: input.workspaceId, title: input.title, message: input.message, url: link, at: new Date().toISOString() };
}

/** Everyone who can see the workspace: alerts reach viewers too. */
export async function workspaceAudience(deps: Pick<AppDeps, "db">, workspaceId: string): Promise<string[]> {
	const { db } = deps;
	const [ws] = await db.select({ orgId: workspace.orgId, orgAccess: workspace.orgAccess, runner }).from(workspace).leftJoin(runner, eq(runner.id, workspace.runnerId)).where(eq(workspace.id, workspaceId));
	if (!ws) return [];
	const members = await db.select({ userId: orgMember.userId, role: orgMember.role }).from(orgMember).where(eq(orgMember.orgId, ws.orgId));
	const wsRoles = new Map((await db.select({ userId: workspaceMember.userId, role: workspaceMember.role }).from(workspaceMember).where(eq(workspaceMember.workspaceId, workspaceId))).map((m) => [m.userId, m.role]));
	return members
		.filter((m) => effectiveWorkspaceRole({ orgRole: m.role, memberRole: wsRoles.get(m.userId) ?? null, orgAccess: ws.orgAccess, personalRunner: personalPolicy(ws.runner), userId: m.userId }))
		.map((m) => m.userId);
}

export const alertSecretName = (channelId: string) => `alert-channel:${channelId}`;

export function alertDto(row: typeof monitorAlert.$inferSelect): MonitorAlert {
	return { id: row.id, workspaceId: row.workspaceId, monitorKind: row.monitorKind, monitorId: row.monitorId, monitorName: row.monitorName, event: row.event, message: row.message, createdAt: row.createdAt.toISOString() };
}

/** Sends a webhook from the API. Only to public addresses: the API's own network is never a target. */
export async function postWebhook(url: string, body: unknown, fetcher?: typeof fetch): Promise<{ ok: boolean; status: number | null; error: string | null }> {
	try {
		const init: RequestInit = { method: "POST", headers: { "content-type": "application/json", "user-agent": "Yard-Monitors/1.0" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) };
		const res = fetcher ? await fetcher(url, init) : await secureFetch(url, init, { allowPrivate: false });
		return { ok: res.ok, status: res.status, error: res.ok ? null : `HTTP ${res.status}` };
	} catch (err) {
		return { ok: false, status: null, error: err instanceof Error ? err.message : String(err) };
	}
}

export class MonitorAlerts {
	private readonly listeners: AlertListener[] = [];
	/** Tests replace it to see webhooks without a network. */
	fetcher: typeof fetch | undefined = undefined;

	/** Alerts for sealed webhooks that found no runner to post them, retried when one of the org's runners comes online. */
	private waiting: { channelId: string; input: AlertInput; until: number }[] = [];

	constructor(private readonly deps: AppDeps) {
		deps.links.onStatus((_runnerId, online) => {
			if (online && this.waiting.length) void this.retry();
		});
	}

	/** Sends what waits for a runner; what still finds none waits again (for an hour at most). */
	async retry(): Promise<void> {
		const now = Date.now();
		const due = this.waiting.filter((w) => w.until > now);
		this.waiting = [];
		for (const w of due) {
			const [channel] = await this.deps.db.select().from(monitorAlertChannel).where(eq(monitorAlertChannel.id, w.channelId));
			if (!channel?.enabled) continue;
			await this.deliver(channel, w.input).catch(() => {});
			// `deliver` queued it again with a fresh deadline if it still waits: keep the first one.
			const again = this.waiting.find((x) => x.channelId === w.channelId && x.input === w.input);
			if (again) again.until = w.until;
		}
	}

	/** Auto-incidents (status pages) hook in here. */
	onAlert(listener: AlertListener): void {
		this.listeners.push(listener);
	}

	async send(input: AlertInput): Promise<void> {
		const { db } = this.deps;
		await db.insert(monitorAlert).values({ workspaceId: input.workspaceId, monitorKind: input.monitorKind, monitorId: input.monitorId, monitorName: input.monitorName, event: input.event, message: input.message });
		// A problem is about its monitor until it recovers; the recovery settles it and is itself only informational.
		const subject = subjects.monitor(input.monitorKind, input.monitorId);
		const recovery = TONE[input.event] === "good";
		if (recovery) await settle(this.deps, subject);
		for (const userId of await workspaceAudience(this.deps, input.workspaceId)) {
			await notify(this.deps, { userId, workspaceId: input.workspaceId, kind: "monitor", title: input.title, body: input.message, href: input.href, email: "monitors", ...(recovery ? {} : { subject }) });
		}
		const channels = await db.select().from(monitorAlertChannel).where(and(eq(monitorAlertChannel.workspaceId, input.workspaceId), eq(monitorAlertChannel.enabled, true)));
		for (const channel of channels) await this.deliver(channel, input).catch((err) => console.error(JSON.stringify({ tag: "monitor_alert_channel_failed", channelId: channel.id, error: String(err) })));
		for (const listener of this.listeners) {
			try {
				await listener(input);
			} catch (err) {
				console.error(JSON.stringify({ tag: "monitor_alert_listener_failed", error: String(err) }));
			}
		}
	}

	/** One channel; returns what happened (the test button shows it). */
	async deliver(channel: typeof monitorAlertChannel.$inferSelect, input: AlertInput): Promise<{ ok: boolean; error: string | null; code?: string }> {
		const link = `${this.deps.env.PUBLIC_WEB_URL}${input.href}`;
		if (channel.kind === "email") {
			if (!channel.target) return { ok: false, error: "no address" };
			await this.deps.mailer.send({
				to: channel.target,
				kind: "notify",
				subject: input.title,
				...renderEmail({
					baseUrl: this.deps.env.PUBLIC_WEB_URL,
					preheader: input.message.slice(0, 140),
					heading: input.title,
					paragraphs: [input.message],
					action: { label: "Open in Yard", url: link },
					footer: { reason: `You get this because this address is an alert channel of a Yard workspace (${channel.name}). A workspace editor can remove it under Monitors → Alerts.` },
				}),
			});
			return { ok: true, error: null };
		}
		const secret = await customerSecretForRunner(this.deps, "org", channel.orgId, alertSecretName(channel.id));
		if (!secret) return { ok: false, error: "the webhook URL is unreadable" };
		const payload = webhookPayload(channel.kind, input, link);
		let res: { ok: boolean; status: number | null; error: string | null };
		if (secret.plain !== undefined) res = await postWebhook(secret.plain, payload, this.fetcher);
		else {
			// Sealed (decision 22): a runner holding the org's vault opens the URL and posts. With none online, the alert
			// waits and goes when one comes back.
			const holder = await this.deps.vaults.onlineHolder(channel.orgId).catch(() => null);
			if (!holder) {
				this.waiting.push({ channelId: channel.id, input, until: Date.now() + RETRY_FOR_MS });
				const message = "No computer with vault access is online: the alert is sent when one is.";
				console.warn(JSON.stringify({ tag: "monitor_webhook_waiting", channelId: channel.id, code: "vault_unavailable" }));
				return { ok: false, error: message, code: "vault_unavailable" };
			}
			res = await this.deps.links.call(holder, "alert.post", { url: secret.sealed, host: channel.target ?? "", payload, timeoutMs: 10_000 }, { timeoutMs: 20_000 }).catch((err) => ({ ok: false, status: null, error: err instanceof Error ? err.message : String(err) }));
		}
		if (!res.ok) console.warn(JSON.stringify({ tag: "monitor_webhook_failed", channelId: channel.id, status: res.status, error: res.error }));
		return res;
	}

	async recent(workspaceId: string, limit = 100): Promise<MonitorAlert[]> {
		const rows = await this.deps.db.select().from(monitorAlert).where(eq(monitorAlert.workspaceId, workspaceId)).orderBy(desc(monitorAlert.createdAt)).limit(limit);
		return rows.map(alertDto);
	}
}
