export interface JsonSchemaSubset {
  type?: "object" | "array" | "string" | "number" | "integer" | "boolean" | "null" | Array<string>;
  nullable?: boolean;
  enum?: unknown[];
  required?: string[];
  properties?: Record<string, JsonSchemaSubset>;
  items?: JsonSchemaSubset;
  $ref?: string;
  $defs?: Record<string, JsonSchemaSubset>;
  definitions?: Record<string, JsonSchemaSubset>;
  components?: { schemas?: Record<string, JsonSchemaSubset> };
}

export interface SchemaViolation { path: string; message: string }

function resolveRef(root: JsonSchemaSubset, ref: string): JsonSchemaSubset | null {
  if (!ref.startsWith("#/")) return null;
  let value: unknown = root;
  for (const segment of ref.slice(2).split("/")) {
    if (!value || typeof value !== "object") return null;
    value = (value as Record<string, unknown>)[segment.replace(/~1/g, "/").replace(/~0/g, "~")];
  }
  return value && typeof value === "object" ? value as JsonSchemaSubset : null;
}

function matchesType(value: unknown, type: string) {
  if (type === "null") return value === null;
  if (type === "array") return Array.isArray(value);
  if (type === "object") return value !== null && typeof value === "object" && !Array.isArray(value);
  if (type === "integer") return typeof value === "number" && Number.isInteger(value);
  return typeof value === type;
}

export function validateJsonSchema(value: unknown, schema: JsonSchemaSubset): SchemaViolation[] {
  const violations: SchemaViolation[] = [];
  const visit = (current: unknown, node: JsonSchemaSubset, path: string, depth: number) => {
    if (depth > 32) { violations.push({ path, message: "schema nesting exceeds 32 levels" }); return; }
    if (node.$ref) {
      const resolved = resolveRef(schema, node.$ref);
      if (!resolved) { violations.push({ path, message: `unresolved schema reference ${node.$ref}` }); return; }
      visit(current, resolved, path, depth + 1); return;
    }
    if (current === null && node.nullable) return;
    if (node.enum && !node.enum.some((item) => JSON.stringify(item) === JSON.stringify(current))) violations.push({ path, message: "value is not in enum" });
    const types = Array.isArray(node.type) ? node.type : node.type ? [node.type] : [];
    if (types.length && !types.some((type) => matchesType(current, type))) { violations.push({ path, message: `expected ${types.join(" or ")}` }); return; }
    if (node.properties && current !== null && typeof current === "object" && !Array.isArray(current)) {
      const record = current as Record<string, unknown>;
      for (const key of node.required ?? []) if (!(key in record)) violations.push({ path: `${path}.${key}`, message: "required property is missing" });
      for (const [key, child] of Object.entries(node.properties)) if (key in record) visit(record[key], child, `${path}.${key}`, depth + 1);
    }
    if (node.items && Array.isArray(current)) current.forEach((item, index) => visit(item, node.items!, `${path}[${index}]`, depth + 1));
  };
  visit(value, schema, "$", 0);
  return violations;
}
