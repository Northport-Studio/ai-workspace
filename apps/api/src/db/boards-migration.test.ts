/**
 * The migration that dropped boards (0091): a workspace of several boards (the first, an open one with two tabs, a
 * restricted one) keeps every sheet. Each other board's first tab stays a `tab`, the document of docs the API merges
 * into the workspace's own (`lib/docs-merge.ts`); every other tab is a canvas. A restricted board's tabs keep its
 * people, and its docs' chats go with that document so they stay as restricted. Running the API's migrations again
 * changes nothing.
 */
import { expect, test } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

const MIGRATIONS = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "drizzle");
const TAG = "0091_";

test("boards go: their tabs become canvases or documents of docs, restrictions and chats kept", async () => {
	// The migrations up to the one before, then a workspace of boards, then the rest.
	const before = mkdtempSync(join(tmpdir(), "yard-mig-"));
	cpSync(MIGRATIONS, before, { recursive: true });
	const journalFile = join(before, "meta", "_journal.json");
	const journal = JSON.parse(readFileSync(journalFile, "utf8")) as { entries: { tag: string }[] };
	journal.entries = journal.entries.slice(0, journal.entries.findIndex((e) => e.tag.startsWith(TAG)));
	writeFileSync(journalFile, JSON.stringify(journal));

	const client = new PGlite();
	const db = drizzle(client);
	try {
		await migrate(db, { migrationsFolder: before });
		await client.exec(`
			insert into "user" (id, email, name, password_hash) values ('usr_owner', 'owner@northport.dev', 'Owner', 'x'), ('usr_ana', 'ana@northport.dev', 'Ana', 'x'), ('usr_bo', 'bo@northport.dev', 'Bo', 'x');
			insert into org (id, slug, name) values ('org_a', 'a', 'A');
			insert into workspace (id, org_id, slug, name, status, created_by) values ('wsp_a', 'org_a', 'atlas', 'Atlas', 'ready', 'usr_owner');
			insert into canvas_board (id, workspace_id, name, position, first, access, created_by) values
				('brd_first', 'wsp_a', 'Board', 0, true, 'workspace', null),
				('brd_open', 'wsp_a', 'Research', 1, false, 'workspace', 'usr_owner'),
				('brd_secret', 'wsp_a', 'Hiring', 2, false, 'restricted', 'usr_owner');
			insert into canvas_board_member (board_id, user_id, role) values ('brd_secret', 'usr_ana', 'viewer');
			insert into canvas_sheet (id, workspace_id, board_id, name, position, kind, created_by, created_at) values
				('sht_notes', 'wsp_a', 'brd_first', 'Notes', 0, 'tab', 'usr_owner', now() - interval '9 day'),
				('sht_research', 'wsp_a', 'brd_open', 'Overview', 1, 'tab', 'usr_owner', now() - interval '8 day'),
				('sht_research2', 'wsp_a', 'brd_open', 'Edits', 2, 'tab', 'usr_bo', now() - interval '7 day'),
				('sht_flow', 'wsp_a', 'brd_open', 'Checkout flow', 3, 'canvas', 'usr_bo', now() - interval '6 day'),
				('sht_hiring', 'wsp_a', 'brd_secret', 'Candidates', 4, 'tab', 'usr_bo', now() - interval '5 day'),
				('sht_ask', 'wsp_a', 'brd_secret', 'Investigate: pay', 5, 'investigation', 'usr_owner', now() - interval '4 day');
			insert into chat (id, workspace_id, user_id, board_id, doc_id) values
				('cht_first', 'wsp_a', 'usr_owner', 'brd_first', 'doc_first0'),
				('cht_open', 'wsp_a', 'usr_owner', 'brd_open', 'doc_open00'),
				('cht_secret', 'wsp_a', 'usr_owner', 'brd_secret', 'doc_hire00'),
				('cht_nodoc', 'wsp_a', 'usr_owner', 'brd_secret', null);
			insert into chat (id, workspace_id, user_id, board_id, sheet_id, block_id) values ('cht_block', 'wsp_a', 'usr_owner', 'brd_secret', 'sht_hiring', 'blk_proto');
			insert into chat (id, workspace_id, user_id, board_id, sheet_id, doc_id) values ('cht_ask', 'wsp_a', 'usr_owner', 'brd_secret', 'sht_ask', 'doc_ask000');
			insert into goal (id, workspace_id, slug, title, statement, board_id, doc_id) values ('gol_a', 'wsp_a', 'discord', 'Discord', 'Build my own Discord', 'brd_open', 'doc_goal00');
		`);
		await migrate(db, { migrationsFolder: MIGRATIONS });

		const sheets = (await client.query<Record<string, unknown>>(`select id, name, kind, access from canvas_sheet order by position`)).rows;
		expect(sheets).toEqual([
			// The first board's other tabs are canvases: the workspace's own document holds its docs.
			{ id: "sht_notes", name: "Notes", kind: "canvas", access: "workspace" },
			// Another board's first tab keeps its docs until the API merges them; its other tabs are canvases.
			{ id: "sht_research", name: "Overview", kind: "tab", access: "workspace" },
			{ id: "sht_research2", name: "Edits", kind: "canvas", access: "workspace" },
			{ id: "sht_flow", name: "Checkout flow", kind: "canvas", access: "workspace" },
			// The restricted board's tabs are restricted themselves, with its people (and whoever made them) on their lists.
			{ id: "sht_hiring", name: "Candidates", kind: "tab", access: "restricted" },
			{ id: "sht_ask", name: "Investigate: pay", kind: "investigation", access: "restricted" },
		]);
		const members = (await client.query<Record<string, unknown>>(`select sheet_id, user_id, role from canvas_sheet_member order by sheet_id, user_id`)).rows;
		expect(members).toEqual([
			{ sheet_id: "sht_ask", user_id: "usr_ana", role: "viewer" },
			{ sheet_id: "sht_ask", user_id: "usr_owner", role: "editor" },
			{ sheet_id: "sht_hiring", user_id: "usr_ana", role: "viewer" },
			{ sheet_id: "sht_hiring", user_id: "usr_bo", role: "editor" },
		]);

		const chats = (await client.query<Record<string, unknown>>(`select id, sheet_id, block_id, doc_id, scope from chat order by id`)).rows;
		expect(chats).toEqual([
			// A block's and an investigation's chats are bound to their sheet already.
			{ id: "cht_ask", sheet_id: "sht_ask", block_id: null, doc_id: "doc_ask000", scope: null },
			{ id: "cht_block", sheet_id: "sht_hiring", block_id: "blk_proto", doc_id: null, scope: null },
			// The first board's docs are the workspace's own.
			{ id: "cht_first", sheet_id: null, block_id: null, doc_id: "doc_first0", scope: null },
			// Another board's chats go with the document of its docs: reached only by who may open it.
			{ id: "cht_nodoc", sheet_id: "sht_hiring", block_id: null, doc_id: null, scope: "doc" },
			{ id: "cht_open", sheet_id: "sht_research", block_id: null, doc_id: "doc_open00", scope: "doc" },
			{ id: "cht_secret", sheet_id: "sht_hiring", block_id: null, doc_id: "doc_hire00", scope: "doc" },
		]);

		for (const table of ["canvas_board", "canvas_board_member"]) expect((await client.query<{ t: string | null }>(`select to_regclass('${table}')::text as t`)).rows[0]!.t).toBeNull();
		const columns = (await client.query<{ table_name: string }>(`select table_name from information_schema.columns where column_name = 'board_id' and table_name in ('canvas_sheet', 'chat', 'goal')`)).rows;
		expect(columns).toEqual([]);
		// A goal keeps its goal.md by id: it is merged into the workspace's docs with the board's.
		expect((await client.query<{ doc_id: string }>(`select doc_id from goal where id = 'gol_a'`)).rows).toEqual([{ doc_id: "doc_goal00" }]);
		// New sheets are canvases unless they say otherwise.
		await client.exec(`insert into canvas_sheet (id, workspace_id, name) values ('sht_new', 'wsp_a', 'New')`);
		expect((await client.query<{ kind: string }>(`select kind from canvas_sheet where id = 'sht_new'`)).rows[0]!.kind).toBe("canvas");

		// Migrating again is a no-op: nothing above changes.
		await migrate(db, { migrationsFolder: MIGRATIONS });
		expect((await client.query<Record<string, unknown>>(`select id, sheet_id, block_id, doc_id, scope from chat order by id`)).rows).toEqual(chats);
	} finally {
		await client.close();
		rmSync(before, { recursive: true, force: true });
	}
});
