import { describe, expect, test } from "bun:test";
import { detectPersonal, wordsOf } from "./personal";

describe("detectPersonal", () => {
	test("splits names into words", () => {
		expect(wordsOf("firstName")).toEqual(["first", "name"]);
		expect(wordsOf("user_email")).toEqual(["user", "email"]);
		expect(wordsOf("IPAddress")).toEqual(["ip", "address"]);
		expect(wordsOf("billing-zip")).toEqual(["billing", "zip"]);
	});

	test("personal columns", () => {
		const personal: [string, string][] = [
			["name", "text"],
			["first_name", "text"],
			["lastName", "character varying"],
			["full_name", "text"],
			["username", "text"],
			["user_name", "text"],
			["email", "text"],
			["contact_email", "citext"],
			["Email", ""],
			["phone", "text"],
			["phone_number", "bigint"],
			["mobile", "text"],
			["address", "text"],
			["billing_address", "jsonb"],
			["street", "text"],
			["zip", "integer"],
			["postal_code", "text"],
			["birth_date", "date"],
			["date_of_birth", "date"],
			["dob", "date"],
			["birthday", "text"],
			["ip", "text"],
			["ip_address", "inet"],
			["last_seen_from", "inet"],
			["client_ip", "text"],
			["token", "text"],
			["access_token", "text"],
			["api_key", "text"],
			["password", "text"],
			["password_hash", "text"],
			["secret", "text"],
			["ssn", "text"],
			["iban", "text"],
			["card_number", "text"],
			["credit_card", "text"],
			["tax_id", "text"],
			["passport_number", "text"],
			["salary", "numeric"],
			["user_agent", "text"],
		];
		for (const [name, type] of personal) expect([name, type, detectPersonal(name, type)]).toEqual([name, type, "personal"]);
	});

	test("columns that only look like it", () => {
		const plain: [string, string][] = [
			["filename", "text"],
			["file_name", "text"],
			["hostname", "text"],
			["host_name", "text"],
			["plan_name", "text"],
			["project_name", "text"],
			["created_at", "timestamp with time zone"],
			["updated_at", "timestamptz"],
			["id", "uuid"],
			["user_id", "text"],
			["address_id", "text"],
			["email_id", "integer"],
			["ip_count", "integer"],
			["ip_count", "text"],
			["email_verified", "boolean"],
			["email_verified_at", "timestamp with time zone"],
			["password_changed_at", "timestamptz"],
			["token_expires_at", "timestamp"],
			["token_type", "text"],
			["token_count", "integer"],
			["zipped", "boolean"],
			["shipping", "text"],
			["description", "text"],
			["country", "text"],
			["plan", "text"],
			["status", "text"],
			["tip", "numeric"],
			["skip", "boolean"],
			["card_count", "integer"],
			["mailing_list_size", "integer"],
			["signups", "bigint"],
			["tokens", "integer"],
		];
		for (const [name, type] of plain) expect([name, type, detectPersonal(name, type)]).toEqual([name, type, null]);
	});

	test("judges by the name alone without a type", () => {
		expect(detectPersonal("email")).toBe("personal");
		expect(detectPersonal("created_at")).toBeNull();
		expect(detectPersonal("")).toBeNull();
	});
});
