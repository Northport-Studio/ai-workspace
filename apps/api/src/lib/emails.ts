import type { EmailCategory } from "@yard/shared/contract";
import type { AppDeps } from "../deps.ts";
import { renderEmail } from "./email-layout.ts";
import { accountFooter, optionalMail } from "./email-preferences.ts";

/**
 * Every email Yard sends, as subject, HTML and text (plus headers for optional mail). The senders pass the result to
 * `mailer.send`; `scripts/email-preview.ts` renders the same functions to files.
 */
type Deps = Pick<AppDeps, "env" | "emailKey">;

const base = (deps: Deps) => deps.env.PUBLIC_WEB_URL;

export const verificationCodeEmail = (deps: Deps, code: string) => ({
	subject: "Your Yard verification code",
	...renderEmail({
		baseUrl: base(deps),
		preheader: `Your Yard code is ${code}.`,
		heading: "Verify your email",
		paragraphs: ["Enter this code in Yard to confirm this is your address."],
		code,
		note: "It expires in 15 minutes. If you did not sign up for Yard, you can ignore this email.",
		footer: accountFooter(deps, "You got this because this address was used for a Yard account."),
	}),
});

export const signInCodeEmail = (deps: Deps, code: string) => ({
	subject: "Your Yard sign-in code",
	...renderEmail({
		baseUrl: base(deps),
		preheader: `Your Yard sign-in code is ${code}.`,
		heading: "Your sign-in code",
		paragraphs: ["Enter this code to finish signing in to Yard."],
		code,
		note: "It expires in 5 minutes. If you did not just enter your password, change it.",
		footer: accountFooter(deps, "You got this because someone signed in to your Yard account with its password."),
	}),
});

export const confirmEmailCodesEmail = (deps: Deps, code: string) => ({
	subject: "Confirm email codes for Yard",
	...renderEmail({
		baseUrl: base(deps),
		preheader: `Your Yard code is ${code}.`,
		heading: "Confirm email codes",
		paragraphs: ["Enter this code to have Yard email you a code each time you sign in."],
		code,
		note: "It expires in 5 minutes.",
		footer: accountFooter(deps, "You got this because you turned on email codes in your Yard security settings."),
	}),
});

/** Someone with an account gets the preferences link; a stranger only gets this one message. */
export function inviteEmail(deps: Deps, input: { inviter: string; orgName: string; url: string; hasAccount: boolean }) {
	const reason = `You got this because ${input.inviter} invited this address to ${input.orgName} on Yard.`;
	return {
		subject: `${input.inviter} invited you to ${input.orgName} on Yard`,
		...renderEmail({
			baseUrl: base(deps),
			preheader: `Join ${input.orgName} on Yard.`,
			heading: `Join ${input.orgName} on Yard`,
			paragraphs: [`${input.inviter} invited you to join ${input.orgName} on Yard.`],
			action: { label: "Accept invite", url: input.url },
			note: "This link expires in 7 days. If you did not expect it, you can ignore this email.",
			footer: input.hasAccount ? accountFooter(deps, reason) : { reason },
		}),
	};
}

/** An admin let the account in to early access. Required mail: the person asked for access, so no opt-out applies. */
export const approvedEmail = (deps: Deps) => ({
	subject: "You're in: your Yard early access is ready",
	...renderEmail({
		baseUrl: base(deps),
		preheader: "You have early access to Yard.",
		heading: "You're in",
		paragraphs: ["An administrator gave your account early access. Sign in to create your organization and your first workspace. Yard is in early access, so expect things to change quickly."],
		action: { label: "Open Yard", url: `${base(deps)}/app` },
		footer: accountFooter(deps, "You got this because you asked for early access to Yard with this address."),
	}),
});

export const adminTestEmail = (deps: Deps) => ({
	subject: "Yard test email",
	...renderEmail({
		baseUrl: base(deps),
		preheader: "If you can read this, email works.",
		heading: "Email works",
		paragraphs: [`This is a test email from ${deps.env.PUBLIC_WEB_URL}, sent from the admin panel. If you can read it, email works.`],
		footer: accountFooter(deps, "You got this because you sent a test email from the Yard admin panel."),
	}),
});

/** A notification someone chose to get by email: its title, its text and a button to open it. */
export function notificationEmail(deps: Deps, input: { userId: string; category: EmailCategory; title: string; body: string; href: string }) {
	const extra = optionalMail(deps, input.userId, input.category);
	return {
		subject: input.title,
		headers: extra.headers,
		...renderEmail({
			baseUrl: base(deps),
			preheader: input.body.split("\n")[0]!.slice(0, 140),
			heading: input.title,
			paragraphs: [input.body],
			action: { label: "Open in Yard", url: `${deps.env.PUBLIC_WEB_URL}${input.href}` },
			footer: extra.footer,
		}),
	};
}
