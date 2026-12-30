/**
 * Views that ship with Yard (sub-plan W 2.1, 2.7, 2.8, 2.12; step W5). They have no row: a person who changes one
 * saves a `saved_view` with `built_in` = its id, which then shows instead of it for them (or their project/org).
 * Queries use the filter tokens of `item/query.ts`.
 */
import { ViewQuery, type BuiltInView, type ViewApp, type ViewLayout } from "../contract/views.ts";

const view = (app: ViewApp, id: string, name: string, layout: ViewLayout, q: string, description: string, extra: Partial<ViewQuery> = {}): BuiltInView => ({
	id,
	app,
	name,
	layout,
	query: ViewQuery.parse({ q, ...extra }),
	description,
});

export const BUILT_IN_VIEWS: readonly BuiltInView[] = [
	// Items
	view("items", "needs-you", "Needs you", "list", "status:needs_you", "Waiting for a person: questions, errors, plans to approve, reviews, conflicts."),
	view("items", "working", "Agents working", "list", "status:agents_working", "Agents running or with background work."),
	view("items", "queued", "Queued", "list", "status:queued", "Waiting for an agent, including held by a usage limit."),
	view("items", "planned", "Planned", "list", "status:planned", "Not started."),
	view("items", "all", "All items", "list", "", "Every open and done item, grouped by status.", { group: "status" }),
	view("items", "done", "Done", "list", "status:done", "Done or dropped.", { sort: "updated" }),
	view("items", "board", "Board", "board", "", "Items as columns by status.", { group: "status", boardColumns: ["needs_you", "agents_working", "queued", "planned", "done"] }),
	view("items", "cycles", "Cycles", "cycles", "", "Items by milestone.", { group: "milestone" }),
	view("items", "backlog", "Backlog", "list", "status:planned -milestone:any", "Planned items in no cycle."),
	view("items", "projects-table", "Projects", "table", "is:open", "Open items per project.", { group: "project", columns: ["key", "title", "status", "assignee", "priority", "updated"] }),
	view("items", "ready-to-ship", "Ready to ship", "list", "status:needs_you", "Finished work waiting for review or a merge."),
	view("items", "conflicts", "Conflicts", "list", "status:needs_you", "Items with an open conflict."),
	view("items", "archived", "Archived", "list", "is:deleted", "Items in the trash."),
	view("items", "my-items", "My items", "list", "assignee:me is:open", "Open items assigned to me.", { group: "status" }),
	view("items", "waiting-review", "Waiting for review", "list", "status:needs_you", "Items whose work waits for review."),
	view("items", "blocked", "Blocked", "list", "is:open", "Open items blocked by another item."),
	// Inbox
	view("inbox", "inbox", "Inbox", "list", "", "Everything for me that is not archived."),
	view("inbox", "unread", "Unread", "list", "is:unread", "Threads I have not read."),
	view("inbox", "waiting-us", "Waiting on us", "list", "status:waiting_us", "Threads where a reply is ours to give."),
	view("inbox", "waiting-client", "Waiting on client", "list", "status:waiting_client", "Threads waiting for the other side."),
	view("inbox", "snoozed", "Snoozed", "list", "is:snoozed", "Threads I put away until later."),
	view("inbox", "archived", "Archived", "list", "is:archived", "Threads I archived."),
	// Runs
	view("runs", "runs", "All runs", "list", "", "Every run, newest first.", { sort: "started" }),
	view("runs", "failed", "Failed", "list", "status:failed", "Runs that failed."),
	view("runs", "running", "Running", "list", "status:running", "Runs going on now."),
	view("runs", "dashboard", "Dashboard", "dashboard", "", "Runs per day, kind and status."),
];

export const builtInViews = (app?: ViewApp): BuiltInView[] => BUILT_IN_VIEWS.filter((v) => !app || v.app === app);
export const builtInView = (app: ViewApp, id: string): BuiltInView | null => BUILT_IN_VIEWS.find((v) => v.app === app && v.id === id) ?? null;
