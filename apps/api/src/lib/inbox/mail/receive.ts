/**
 * One inbound mail into the inbox (plan W, W30): idempotent on Message-ID within the source's org, threaded
 * (`thread.ts`), HTML sanitised (`sanitize.ts`), the org's rules applied (file into a project, owner, folder, label,
 * reply due, read, skip inbox). Attachments are recorded with name, type and size; their bytes are not kept by the
 * API (it has no files): `stored: false` until the project's machine stores them (runner `fs.put`, not wired yet).
 */
import { and, asc, eq } from "drizzle-orm";
import type { Db } from "../../../db/client.ts";
import { inboxEntry, inboxFolder, inboxMessage, inboxRule, inboxSource, inboxThread, orgMember, project } from "../../../db/schema/index.ts";
import { deliver, type InboxDeps, type Recipient, wakeSnoozed } from "../deliver.ts";
import { applyRules } from "../rules.ts";
import { formatAddress, type ParsedMail, stripQuoted } from "./parse.ts";
import { sanitizeHtml } from "./sanitize.ts";
import { findThread } from "./thread.ts";

export type SourceRow = typeof inboxSource.$inferSelect;

export interface Received {
	threadId: string;
	messageId: string | null;
	duplicate: boolean;
	created: boolean;
}

export async function receiveMail(deps: InboxDeps, source: SourceRow, mail: ParsedMail, now = new Date()): Promise<Received> {
	const { db } = deps;
	if (mail.messageId) {
		const [dup] = await db
			.select({ id: inboxMessage.id, threadId: inboxMessage.threadId })
			.from(inboxMessage)
			.innerJoin(inboxThread, eq(inboxThread.id, inboxMessage.threadId))
			.where(and(eq(inboxThread.orgId, source.orgId), eq(inboxMessage.messageId, mail.messageId)));
		if (dup) return { threadId: dup.threadId, messageId: dup.id, duplicate: true, created: false };
	}
	const existing = await findThread(db, source.orgId, mail);
	const from = mail.from?.address ?? "unknown@invalid";
	const rules = await db.select().from(inboxRule).where(eq(inboxRule.orgId, source.orgId)).orderBy(asc(inboxRule.position));
	const { actions } = applyRules(rules, { from, to: mail.to.map((a) => a.address), subject: mail.subject, source: "mail", hasAttachment: mail.attachments.some((a) => !a.inline), projectId: source.projectId });

	const projectId = await projectInOrg(db, source.orgId, actions.fileIntoProject ?? source.projectId);
	const ownerId = actions.owner && (await isMember(db, source.orgId, actions.owner)) ? actions.owner : null;
	const folderId = actions.folder ? await folderInOrg(db, source.orgId, actions.folder) : null;

	const recipients: Recipient[] = [];
	if (existing) {
		for (const e of await db.select({ userId: inboxEntry.userId, reason: inboxEntry.reason }).from(inboxEntry).where(eq(inboxEntry.threadId, existing))) recipients.push(e);
	}
	if (ownerId) recipients.push({ userId: ownerId, reason: "owner" });
	if (!recipients.length && source.createdBy) recipients.push({ userId: source.createdBy, reason: "rule" });

	const html = mail.html ? sanitizeHtml(mail.html) : null;
	const text = mail.text.slice(0, 1024 * 1024);
	const out = await deliver(
		deps,
		{
			orgId: source.orgId,
			projectId,
			source: "mail",
			sourceRef: mail.messageId ? `mail:${mail.messageId}` : null,
			sourceId: source.id,
			subject: mail.subject || "(no subject)",
			preview: stripQuoted(text) || text,
			audience: projectId ? "project" : "person",
			recipients,
			ownerId,
			threadId: existing,
			status: "waiting_us",
			labels: actions.label ? [actions.label] : [],
			replyDueAt: actions.replyDueHours ? new Date(now.getTime() + actions.replyDueHours * 3600_000) : null,
			rule: { ...actions, folderId },
			message: {
				kind: "mail_in",
				fromAddr: from,
				fromName: mail.from?.name ?? null,
				toAddrs: mail.to.map(formatAddress),
				ccAddrs: mail.cc.map(formatAddress),
				subject: mail.subject,
				messageId: mail.messageId,
				inReplyTo: mail.inReplyTo,
				references: mail.references,
				bodyText: text,
				bodyHtmlSanitized: html,
				attachments: mail.attachments.map((a) => ({ name: a.name, size: a.size, type: a.type, path: null, stored: false })),
			},
		},
		now,
	);
	// A snooze "until they reply" ends with this mail.
	if (existing) await wakeSnoozed(deps, { kind: "reply_from", threadId: existing, address: from });
	if (actions.email && actions.email !== from) {
		// Forwarding by rule is recorded; sending it is the reply path's job and needs an explicit address list.
	}
	return { threadId: out.thread.id, messageId: out.messageId, duplicate: false, created: out.created };
}

async function projectInOrg(db: Db, orgId: string, projectId: string | null | undefined): Promise<string | null> {
	if (!projectId) return null;
	const [p] = await db.select({ id: project.id }).from(project).where(and(eq(project.id, projectId), eq(project.orgId, orgId)));
	return p?.id ?? null;
}

async function isMember(db: Db, orgId: string, userId: string): Promise<boolean> {
	return (await db.select({ u: orgMember.userId }).from(orgMember).where(and(eq(orgMember.orgId, orgId), eq(orgMember.userId, userId)))).length > 0;
}

async function folderInOrg(db: Db, orgId: string, folderId: string): Promise<string | null> {
	const [f] = await db.select({ id: inboxFolder.id }).from(inboxFolder).where(and(eq(inboxFolder.orgId, orgId), eq(inboxFolder.id, folderId)));
	return f?.id ?? null;
}
