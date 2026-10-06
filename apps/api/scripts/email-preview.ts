/**
 * Writes every email Yard sends to `email-preview/` (or the directory given) as HTML, plus `index.html` listing
 * them, so the layout can be checked in a browser: `bun apps/api/scripts/email-preview.ts [dir]`. The logo loads
 * from PUBLIC_WEB_URL (default http://localhost:5173, the dev server).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadEnv } from "../src/env.ts";
import { unsubscribeKey } from "../src/lib/email-preferences.ts";
import { adminTestEmail, confirmEmailCodesEmail, inviteEmail, notificationEmail, signInCodeEmail, verificationCodeEmail } from "../src/lib/emails.ts";

const env = loadEnv({ NODE_ENV: "development", ...process.env });
const deps = { env, emailKey: unsubscribeKey(Buffer.alloc(32, 1)) };
const userId = "usr_preview";
const web = env.PUBLIC_WEB_URL;

const emails: Record<string, { subject: string; html: string; text: string }> = {
	"verification-code": verificationCodeEmail(deps, "482913"),
	"sign-in-code": signInCodeEmail(deps, "730214"),
	"confirm-email-codes": confirmEmailCodesEmail(deps, "155720"),
	"invite-new-person": inviteEmail(deps, { inviter: "Alex Kim", orgName: "Northport", url: `${web}/invite/9f2c4e1b7a`, hasAccount: false }),
	"invite-account-holder": inviteEmail(deps, { inviter: "Alex Kim", orgName: "Northport", url: `${web}/invite/9f2c4e1b7a`, hasAccount: true }),
	"admin-test": adminTestEmail(deps),
	"security-notice": notificationEmail(deps, { userId, category: "security", title: "Runner studio-mac connected from another machine", body: "laptop (linux, 10.1.1.1) is using studio-mac's token. It gets no work until an admin approves or rejects it on the Runners page.", href: "/northport/runners" }),
	"comment-mention": notificationEmail(deps, { userId, category: "comments", title: "Hannah Lee mentioned you in Atlas", body: "@alex can you check the numbers in the Q3 plan before Friday? <script>alert(1)</script> stays text.", href: "/northport/w/atlas?comment=cmt_1" }),
	"agent-input": notificationEmail(deps, { userId, category: "agent_input", title: "“Bulk select” needs your input", body: "Should the selection survive a page reload?\nWhich table holds the archived rows?", href: "/northport/w/atlas/c/bulk-select" }),
	"agent-done": notificationEmail(deps, { userId, category: "agent_result", title: "“Bulk select” is done", body: "The agent finished the spec. Review the changes and open pull requests.", href: "/northport/w/atlas/c/bulk-select" }),
	"agent-error": notificationEmail(deps, { userId, category: "agent_result", title: "“Bulk select” stopped with an error", body: "The agent exited with code 1.", href: "/northport/w/atlas/c/bulk-select" }),
	"file-conflict": notificationEmail(deps, { userId, category: "conflicts", title: "Conflict in plan.md", body: "Claude and Alex Kim both changed notes/plan.md. Both versions are kept until you pick what stays.", href: "/northport/w/atlas/conflicts?id=cfl_1" }),
};

const dir = resolve(process.argv[2] ?? "email-preview");
mkdirSync(dir, { recursive: true });
for (const [name, mail] of Object.entries(emails)) {
	writeFileSync(join(dir, `${name}.html`), mail.html);
	writeFileSync(join(dir, `${name}.txt`), `Subject: ${mail.subject}\n\n${mail.text}`);
}
const list = Object.entries(emails).map(([name, mail]) => `<li><a href="${name}.html">${name}</a>: ${mail.subject.replace(/</g, "&lt;")} (<a href="${name}.txt">text</a>)</li>`);
writeFileSync(join(dir, "index.html"), `<!doctype html><meta charset="utf-8"><title>Yard emails</title><ul style="font-family:system-ui">${list.join("")}</ul>`);
console.log(`Wrote ${Object.keys(emails).length} emails to ${dir}`);
