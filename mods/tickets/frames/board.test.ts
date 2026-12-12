// The board's plain functions (board.js), run without a page: its columns and quick add.
import { describe, expect, test } from "bun:test";
import "./board.js";

type Row = { id: string; components: Record<string, unknown> };
type Item = { task: Row | null; project: Row | null };
const board = (globalThis as unknown as { ticketsBoard: Record<string, (...args: unknown[]) => unknown> & { COLUMNS: { id: string; label: string }[] } }).ticketsBoard;

const ticket = (n: number, parts: Record<string, unknown> = {}): Row => ({ id: `task:t_${n}`, components: { Title: { text: `Ticket ${n}` }, Status: { state: "todo", label: `T-${n}` }, ...parts } });
const project = (id: string, state?: string): Row => ({ id: `project:${id}`, components: state ? { Review: { state, criteriaDone: 0, criteriaTotal: 0 } } : {} });
const agents: Row[] = [
	{ id: "agent:wag_cc", components: { Title: { text: "Claude Code" }, Tags: { tags: ["claude-code"] } } },
	{ id: "agent:wag_cx", components: { Title: { text: "Codex" }, Tags: { tags: ["codex"] } } },
	{ id: "agent:crw_1", components: { Title: { text: "Writing code" }, Tags: { tags: ["rule"] } } },
];

describe("the board's columns", () => {
	test("are Backlog, Todo, In progress, In review and Done", () => {
		expect(board.COLUMNS.map((c) => c.label)).toEqual(["Backlog", "Todo", "In progress", "In review", "Done"]);
	});

	test("a ticket moves by what happens to it: picked, started, waiting on review, done", () => {
		const col = (task: Row, p: Row | null = null) => board.columnOf!(task, p);
		expect(col(ticket(1))).toBe("backlog");
		expect(col(ticket(2, { Agent: { agentId: "wag_cc", whenFree: true } }))).toBe("todo");
		expect(col(ticket(3, { Project: { id: "p1" } }), project("p1"))).toBe("progress");
		expect(col(ticket(4, { Project: { id: "p1" } }), project("p1", "working"))).toBe("progress");
		expect(col(ticket(5, { Project: { id: "p1" } }), project("p1", "question"))).toBe("progress");
		expect(col(ticket(6, { Project: { id: "p1" } }), project("p1", "plan"))).toBe("review");
		expect(col(ticket(7, { Project: { id: "p1" } }), project("p1", "work"))).toBe("review");
		expect(col(ticket(8, { Project: { id: "p1" } }), project("p1", "done"))).toBe("done");
		expect(col(ticket(9, { Status: { state: "done", label: "T-9" } }))).toBe("done");
		expect(col(ticket(10, { Status: { state: "dropped", label: "T-10" } }))).toBeNull();
		expect(col(ticket(11, { Status: { state: "review", label: "T-11" } }))).toBe("review");
	});

	test("Works on it is an agent, or else the person the ticket is handed to; either one picks it (Todo)", () => {
		expect(board.agentKey!(ticket(1, { Agent: { agentId: "wag_cc", model: "opus-5.5" }, Assignee: { userIds: ["u_mia"] } }))).toBe("agent:wag_cc");
		expect(board.agentKey!(ticket(2, { Agent: { ruleId: "crw_1" } }))).toBe("agent:crw_1");
		expect(board.agentKey!(ticket(3, { Agent: { runnerId: "cmp_1" }, Assignee: { userIds: ["u_mia"] } }))).toBe("person:u_mia");
		expect(board.agentKey!(ticket(4, { Agent: { runnerId: "cmp_1" } }))).toBeNull();
		expect(board.columnOf!(ticket(5, { Assignee: { userIds: ["u_mia"] } }), null)).toBe("todo");
	});

	test("Backlog is by priority, then oldest; a question comes first In progress; a project without a ticket still shows", () => {
		const tasks = [ticket(3), ticket(1), ticket(2, { Priority: { level: 3 } }), ticket(4, { Project: { id: "p1" } }), ticket(5, { Project: { id: "p2" } })];
		const projects = [project("p1", "working"), project("p2", "question"), project("p3", "plan"), project("p4", "question")];
		const cols = board.arrange!(tasks, projects) as Record<string, Item[]>;
		expect(cols.backlog!.map((i) => i.task!.id)).toEqual(["task:t_2", "task:t_1", "task:t_3"]);
		expect(cols.progress!.map((i) => (i.task ? i.task.id : i.project!.id))).toEqual(["project:p4", "task:t_5", "task:t_4"]);
		expect(cols.review!.map((i) => i.project!.id)).toEqual(["project:p3"]);
		expect(board.needsYou!(cols.progress![1])).toBe(true);
		expect(board.needsYou!(cols.progress![2])).toBe(false);
	});
});

describe("quick add", () => {
	test("@ names who works on it (a name of several words too), # a label, ! a priority; the rest is the title", () => {
		expect(board.parseQuick!("Retry webhooks with backoff @Codex #API !high", agents)).toEqual({ title: "Retry webhooks with backoff", agent: "agent:wag_cx", who: null, label: "api", priority: 3 });
		expect(board.parseQuick!("Fix @claude code the footer !!", agents)).toEqual({ title: "Fix the footer", agent: "agent:wag_cc", who: null, label: null, priority: 2 });
		expect(board.parseQuick!("@Writing code Dark mode !low", agents)).toMatchObject({ title: "Dark mode", agent: "agent:crw_1", priority: 1 });
		expect(board.parseQuick!("Ship it !", agents)).toMatchObject({ title: "Ship it", priority: 1 });
	});

	test("an @ that names nobody is said, and plain text stays plain (an address, a sentence ending in !)", () => {
		expect(board.parseQuick!("Ask @nobody about it", agents)).toMatchObject({ title: "Ask about it", agent: null, who: "nobody" });
		expect(board.parseQuick!("Mail ops@example.com now", agents)).toEqual({ title: "Mail ops@example.com now", agent: null, who: null, label: null, priority: null });
		expect(board.parseQuick!("Wow!", agents)).toMatchObject({ title: "Wow!", priority: null });
	});

	test("several lines are notes for AI to split; one line is one ticket", () => {
		expect(board.isNotes!("- webhooks fail\n- runner drops the session")).toBe(true);
		expect(board.isNotes!("One thing\n\n")).toBe(false);
	});
});
