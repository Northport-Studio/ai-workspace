import { describe, expect, test } from "bun:test";
import { namesTable, outputsFrom } from "./sql-columns";

const from = (sql: string, seeds = ["email", "name"]) => {
	const out = outputsFrom(sql, seeds);
	return out === "all" ? "all" : [...out].sort();
};

describe("outputsFrom", () => {
	test("a renamed column keeps its source", () => {
		expect(from("SELECT email AS contact, plan AS plan FROM users")).toEqual(["contact"]);
		expect(from('SELECT u.email AS "Contact", u.plan AS plan FROM users u')).toEqual(["contact"]);
	});

	test("an expression over a column", () => {
		expect(from("SELECT lower(u.email) AS key, count(*) AS n FROM users u GROUP BY 1")).toEqual(["key"]);
		expect(from("SELECT CASE WHEN email LIKE '%@x.com' THEN 'in' ELSE name END AS who, plan AS plan FROM users")).toEqual(["who"]);
		expect(from("SELECT count(email) AS with_email, count(*) AS total FROM users")).toEqual(["with_email"]);
	});

	test("an item without an alias takes every name it could have", () => {
		expect(from("SELECT lower(email), plan FROM users")).toEqual(["?column?", "email", "lower"]);
		expect(from("SELECT email contact, plan FROM users")).toEqual(["?column?", "contact", "email"]);
		expect(from("SELECT email::text, plan FROM users")).toEqual(["?column?", "email"]);
	});

	test("through a CTE, a subquery and a union", () => {
		expect(from("WITH x AS (SELECT email AS e, plan AS p FROM users) SELECT e AS shown, p AS plan FROM x")).toEqual(["e", "shown"]);
		expect(from("WITH x AS (SELECT email AS e FROM users) SELECT * FROM x")).toEqual(["e"]);
		expect(from("SELECT (SELECT u2.email FROM users u2 WHERE u2.id = p.owner LIMIT 1) AS owner, p.title AS title FROM projects p")).toEqual(["?column?", "email", "owner"]);
		expect(from("SELECT plan AS v FROM users UNION ALL SELECT email AS w FROM users")).toEqual(["w"]);
	});

	test("what is only filtered or sorted on is not an output", () => {
		expect(from("SELECT count(*) AS n FROM users WHERE email IS NOT NULL ORDER BY name")).toEqual([]);
		expect(from("SELECT plan AS plan, extract(year FROM created_at) AS y FROM users WHERE name IS DISTINCT FROM email")).toEqual([]);
		expect(from("SELECT a IS DISTINCT FROM b AS differs, email AS e FROM t")).toEqual(["e"]);
	});

	test("strings and comments are not names", () => {
		expect(from("SELECT 'email' AS label, plan AS plan /* email */ FROM users -- name")).toEqual([]);
		expect(from("SELECT 'it''s, email' AS label, email AS e FROM users")).toEqual(["e"]);
	});

	test("text that cannot be read is all", () => {
		expect(from("SELECT 'open AS x FROM users")).toBe("all");
		expect(from("SELECT (email AS x FROM users")).toBe("all");
		expect(from("TABLE users")).toBe("all");
	});

	test("nothing to look for", () => {
		expect(from("SELECT email AS e FROM users", [])).toEqual([]);
	});
});

describe("namesTable", () => {
	test("finds a table by name", () => {
		expect(namesTable("SELECT s.v AS v FROM secrets s", [{ name: "secrets" }])).toBe(true);
		expect(namesTable('SELECT v AS v FROM "Secrets"', [{ name: "secrets" }])).toBe(true);
		expect(namesTable("SELECT 'secrets' AS v FROM users", [{ name: "secrets" }])).toBe(false);
		expect(namesTable("SELECT 1 AS v", [])).toBe(false);
	});
});
