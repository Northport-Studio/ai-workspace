/**
 * The pricing page's data (O42): the plans, the backup add-on, the compare table and the questions. The page draws
 * the table from `COMPARE`, and Export CSV writes the same rows (`compareCsv`), so the two cannot drift apart.
 *
 * There is no checkout (no billing provider): the prices are shown, and the buttons go to sign-up or to contact.
 * With `VITE_PUBLIC_BILLING` unset or off (the default) every self-serve button reads "Free during beta".
 */
import { LEGAL } from "./legal.ts";

export const BILLING_ON = (import.meta.env?.VITE_PUBLIC_BILLING as string | undefined) === "on";

export type Period = "monthly" | "yearly";
export const PERIODS: { value: Period; label: string }[] = [
	{ value: "monthly", label: "Monthly" },
	{ value: "yearly", label: "Yearly" },
];
export const YEARLY_NOTE = "2 months free";

export interface Plan {
	id: "solo" | "studio" | "agency";
	name: string;
	for: string;
	/** Euros per person a month, by period; 0 is free. */
	price: Record<Period, number>;
	badge?: string;
	featured?: boolean;
	/** The first line of the list, in bold ("Everything in Solo, and"). */
	head?: string;
	features: string[];
	cta: { label: string; href: string; billingLabel: string };
	trial?: string;
}

const CONTACT = `mailto:${LEGAL.supportEmail}?subject=Yard%20Agency`;

export const PLANS: Plan[] = [
	{
		id: "solo",
		name: "Solo",
		for: "For one person on their own machines.",
		price: { monthly: 0, yearly: 0 },
		features: ["Every app, linked", "Your own model keys and subscriptions", "Unlimited local runs", "Web runs", "3 shared prototypes"],
		cta: { label: "Free during beta", href: "/signup", billingLabel: "Start free" },
	},
	{
		id: "studio",
		name: "Studio",
		for: "For a team sharing one org.",
		price: { monthly: 17, yearly: 14 },
		badge: "Popular",
		featured: true,
		head: "Everything in Solo, and",
		features: ["Shared org and roles", "2 remote boxes", "1,500 run-minutes a month", "Included models", "Free client guests", "Move runs while they run"],
		cta: { label: "Free during beta", href: "/signup", billingLabel: "Start 14-day trial" },
		trial: "14-day trial",
	},
	{
		id: "agency",
		name: "Agency",
		for: "For studios doing client work.",
		price: { monthly: 35, yearly: 29 },
		head: "Everything in Studio, and",
		features: ["Unlimited branded client projects", "6 remote boxes", "6,000 run-minutes a month", "Bring your own boxes", "SSO and audit log", "Data region EU or US", "Named support, 4 h response"],
		cta: { label: "Talk to us", href: CONTACT, billingLabel: "Talk to us" },
	},
];

/** The button's words: the beta's while billing is off, except for a plan that always goes to contact. */
export function planCta(plan: Plan, billing = BILLING_ON): { label: string; href: string } {
	return { label: billing ? plan.cta.billingLabel : plan.cta.label, href: plan.cta.href };
}

/** "€14", "€0". */
export function formatPrice(euros: number): string {
	return `€${euros}`;
}

export function priceNote(plan: Plan, period: Period): string {
	if (plan.price[period] === 0) return "free, forever";
	return period === "yearly" ? "per person a month, billed yearly" : "per person a month, billed monthly";
}

export const BACKUP = {
	name: "Yard Cloud backup",
	body: "Encrypted offsite copy of your orgs and projects. Off until you add it, on any plan including Solo.",
	price: "€4",
	unit: "per 100 GB a month",
	note: "Sync between your own machines is free on every plan. Backup is the only storage you pay for.",
};

export const FOOTNOTE = "Extra run-minutes cost €0.01 each on hosted boxes; local and web runs are free. Prices exclude VAT. Studio is free for students and non-profits.";

/** A compare cell: yes, no, or a value. */
export type Cell = boolean | string;
export interface CompareRow {
	feature: string;
	cells: [Cell, Cell, Cell];
}
export interface CompareGroup {
	name: string;
	rows: CompareRow[];
}

export const COMPARE: CompareGroup[] = [
	{
		name: "Apps and linking",
		rows: [
			{ feature: "Items, Docs, Chat, Files, Prototypes, Runs, Tests", cells: [true, true, true] },
			{ feature: "Linked objects and backlinks", cells: [true, true, true] },
			{ feature: "Shared prototypes", cells: ["3", "Unlimited", "Unlimited"] },
			{ feature: "Branded client projects", cells: [false, false, true] },
		],
	},
	{
		name: "Agents and runs",
		rows: [
			{ feature: "Your own model keys", cells: [true, true, true] },
			{ feature: "Local and web runs", cells: ["Unlimited", "Unlimited", "Unlimited"] },
			{ feature: "Included run-minutes", cells: [false, "1,500", "6,000"] },
			{ feature: "Remote boxes", cells: [false, "2", "6"] },
			{ feature: "Bring your own boxes", cells: [false, false, true] },
			{ feature: "Move a run while it runs", cells: [false, true, true] },
		],
	},
	{
		name: "Storage and sync",
		rows: [
			{ feature: "Projects as folders on disk", cells: [true, true, true] },
			{ feature: "Sync between your machines", cells: ["Free", "Free", "Free"] },
			{ feature: "Yard Cloud backup", cells: ["Add-on", "Add-on", "Add-on"] },
		],
	},
	{
		name: "Admin and security",
		rows: [
			{ feature: "Shared org and roles", cells: [false, true, true] },
			{ feature: "Free client guests", cells: [false, true, true] },
			{ feature: "SSO", cells: [false, false, true] },
			{ feature: "Audit log", cells: [false, false, true] },
			{ feature: "Data region", cells: [false, "EU", "EU or US"] },
			{ feature: "Support", cells: ["Community", "Email", "Named, 4 h"] },
		],
	},
];

/** A cell as the table says it in words (and the CSV writes it). */
export function cellText(cell: Cell): string {
	return cell === true ? "Yes" : cell === false ? "No" : cell;
}

function csvField(value: string): string {
	return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** The compare table as CSV: one line per row, its group first. */
export function compareCsv(groups: CompareGroup[] = COMPARE, plans: Plan[] = PLANS): string {
	const lines = [["Group", "Feature", ...plans.map((plan) => plan.name)]];
	for (const group of groups) for (const row of group.rows) lines.push([group.name, row.feature, ...row.cells.map(cellText)]);
	return lines.map((line) => line.map(csvField).join(",")).join("\n") + "\n";
}

export const FAQ: { q: string; a: string }[] = [
	{ q: "What is a run-minute?", a: "One minute of an agent run on a hosted box, counted per second and rounded up per run. Each plan has a monthly cap you set, and Settings → Billing shows what you used." },
	{ q: "Do clients need a seat?", a: "No. Client guests are free on Studio and Agency: they can open what you share, click through prototypes and comment." },
	{ q: "Can I use my own model keys?", a: "Yes, on every plan. Agents run on your own Claude Code, Codex or Cursor subscription or keys; Studio and Agency also include models." },
	{ q: "What happens to my data if I cancel?", a: "Your projects are folders on your machines and stay yours. What is hosted is kept for 60 days so you can export it, then deleted." },
	{ q: "Is backup included?", a: "No. Sync between your own machines is free on every plan. Yard Cloud backup is an add-on you turn on in Settings → Billing." },
	{ q: "Can we run Yard on our own servers?", a: "Yes, on Agency: bring your own boxes for runs, and talk to us about running the whole of Yard yourselves." },
	{ q: "Is there a discount for paying yearly?", a: "Yes: yearly billing gives you two months free." },
	{ q: "How does the trial work?", a: "Studio starts with a 14-day trial with every feature. While Yard is in beta, every plan is free and nothing is charged." },
];
