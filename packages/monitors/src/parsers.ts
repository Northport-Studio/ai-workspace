export interface HtmlNode {
  tag: string;
  attrs: Record<string, string>;
  text: string;
  children: HtmlNode[];
}

export interface XmlNode {
  tag: string;
  attrs: Record<string, string>;
  value: string;
  children: XmlNode[];
}

// ============================================================================
// HTML (lenient, no dependency)
// ============================================================================

const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta",
  "param", "source", "track", "wbr",
]);
const RAW_TEXT_TAGS = new Set(["script", "style", "textarea", "title"]);

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, name: string) => {
    if (name[0] === "#") {
      const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : match;
    }
    return ENTITIES[name.toLowerCase()] ?? match;
  });
}

interface MutableHtmlNode extends HtmlNode {
  parts: (string | MutableHtmlNode)[];
}

const ATTR_RE = /([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

function textOf(node: MutableHtmlNode): string {
  let out = "";
  for (const part of node.parts) out += typeof part === "string" ? part : textOf(part);
  return out;
}

function finish(node: MutableHtmlNode): HtmlNode {
  return {
    tag: node.tag,
    attrs: node.attrs,
    text: textOf(node).trim(),
    children: node.parts.filter((p): p is MutableHtmlNode => typeof p !== "string").map(finish),
  };
}

/**
 * A forgiving HTML tree builder for assertions on pages: void elements,
 * raw-text elements, comments, unclosed and stray end tags. It is not a
 * conforming HTML5 parser; `html.body.h1.text`-style paths are all it serves.
 */
export function parseHtmlToTree(html: string): HtmlNode | null {
  try {
    const root: MutableHtmlNode = { tag: "root", attrs: {}, text: "", children: [], parts: [] };
    const stack: MutableHtmlNode[] = [root];
    let pos = 0;
    const top = () => stack[stack.length - 1]!;
    while (pos < html.length) {
      const lt = html.indexOf("<", pos);
      if (lt === -1) {
        top().parts.push(decodeEntities(html.slice(pos)));
        break;
      }
      if (lt > pos) top().parts.push(decodeEntities(html.slice(pos, lt)));
      if (html.startsWith("<!--", lt)) {
        const end = html.indexOf("-->", lt + 4);
        pos = end === -1 ? html.length : end + 3;
        continue;
      }
      if (html[lt + 1] === "!" || html[lt + 1] === "?") {
        const end = html.indexOf(">", lt);
        pos = end === -1 ? html.length : end + 1;
        continue;
      }
      const gt = html.indexOf(">", lt);
      if (gt === -1) {
        top().parts.push(html.slice(lt));
        break;
      }
      const raw = html.slice(lt + 1, gt);
      pos = gt + 1;
      if (raw.startsWith("/")) {
        const name = raw.slice(1).trim().toLowerCase();
        const at = stack.map((n) => n.tag).lastIndexOf(name);
        if (at > 0) stack.length = at;
        continue;
      }
      const nameMatch = raw.match(/^([a-zA-Z][^\s/>]*)/);
      if (!nameMatch) {
        top().parts.push(decodeEntities(`<${raw}>`));
        continue;
      }
      const tag = nameMatch[1]!.toLowerCase();
      const attrs: Record<string, string> = {};
      for (const m of raw.slice(nameMatch[0].length).matchAll(ATTR_RE)) {
        attrs[m[1]!.toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
      }
      const node: MutableHtmlNode = { tag, attrs, text: "", children: [], parts: [] };
      top().parts.push(node);
      if (VOID_TAGS.has(tag) || raw.endsWith("/")) continue;
      if (RAW_TEXT_TAGS.has(tag)) {
        const close = html.toLowerCase().indexOf(`</${tag}`, pos);
        const end = close === -1 ? html.length : close;
        node.parts.push(tag === "textarea" || tag === "title" ? decodeEntities(html.slice(pos, end)) : html.slice(pos, end));
        const closeEnd = close === -1 ? html.length : html.indexOf(">", close);
        pos = closeEnd === -1 ? html.length : closeEnd + 1;
        continue;
      }
      stack.push(node);
    }
    const htmlEl = root.parts.find((p): p is MutableHtmlNode => typeof p !== "string" && p.tag === "html");
    return finish(htmlEl ?? root);
  } catch {
    return null;
  }
}

export function getHtmlValueAtPath(node: HtmlNode, path: string): unknown {
  const parts = path.split(".");
  let current: HtmlNode | undefined = node;

  for (let i = 0; i < parts.length; i++) {
    if (!current) return undefined;
    const part = parts[i]!;

    if (part.startsWith("@")) return current.attrs[part.slice(1)];
    if (part === "text") return current.text;
    if (part === "attrs") {
      const nextPart = parts[i + 1];
      if (nextPart) return current.attrs[nextPart];
      return current.attrs;
    }

    const matchingChildren: HtmlNode[] = current.children.filter(
      (c) => c.tag === part.toLowerCase()
    );
    if (matchingChildren.length === 0) return undefined;

    const nextPart = parts[i + 1];
    if (nextPart && /^\d+$/.test(nextPart)) {
      current = matchingChildren[parseInt(nextPart)];
      i++;
    } else {
      current = matchingChildren[0];
    }
  }

  return current;
}

// ============================================================================
// XML (lightweight, no dependency)
// ============================================================================

interface ParseState {
  pos: number;
}

function skipWhitespace(text: string, state: ParseState): void {
  while (state.pos < text.length && /\s/.test(text[state.pos]!)) state.pos++;
}

function parseXmlElement(text: string, state: ParseState): XmlNode | null {
  skipWhitespace(text, state);

  while (state.pos < text.length && text.startsWith("<?", state.pos)) {
    const end = text.indexOf("?>", state.pos);
    if (end === -1) return null;
    state.pos = end + 2;
    skipWhitespace(text, state);
  }

  while (state.pos < text.length && text.startsWith("<!", state.pos)) {
    const end = text.indexOf(">", state.pos);
    if (end === -1) return null;
    state.pos = end + 1;
    skipWhitespace(text, state);
  }

  if (state.pos >= text.length || text[state.pos] !== "<") return null;

  state.pos++;

  let tagName = "";
  while (state.pos < text.length && !/[\s/>]/.test(text[state.pos]!)) {
    tagName += text[state.pos];
    state.pos++;
  }
  if (!tagName) return null;

  const attrs: Record<string, string> = {};
  skipWhitespace(text, state);
  while (state.pos < text.length && text[state.pos] !== ">" && text[state.pos] !== "/") {
    let attrName = "";
    while (state.pos < text.length && !/[\s=/>]/.test(text[state.pos]!)) {
      attrName += text[state.pos];
      state.pos++;
    }
    skipWhitespace(text, state);
    if (text[state.pos] === "=") {
      state.pos++;
      skipWhitespace(text, state);
      let attrValue = "";
      const quote = text[state.pos];
      if (quote === '"' || quote === "'") {
        state.pos++;
        while (state.pos < text.length && text[state.pos] !== quote) {
          attrValue += text[state.pos];
          state.pos++;
        }
        state.pos++;
      } else {
        while (state.pos < text.length && !/[\s>]/.test(text[state.pos]!)) {
          attrValue += text[state.pos];
          state.pos++;
        }
      }
      if (attrName) attrs[attrName] = attrValue;
    }
    skipWhitespace(text, state);
  }

  if (text[state.pos] === "/") {
    state.pos++;
    if (text[state.pos] === ">") state.pos++;
    return { tag: tagName, attrs, value: "", children: [] };
  }

  state.pos++;

  const children: XmlNode[] = [];
  let textContent = "";

  while (state.pos < text.length) {
    skipWhitespace(text, state);

    if (text.startsWith(`</${tagName}`, state.pos)) {
      state.pos = text.indexOf(">", state.pos) + 1;
      break;
    }

    if (text[state.pos] === "<" && text[state.pos + 1] !== "/") {
      const child = parseXmlElement(text, state);
      if (child) children.push(child);
      else break;
    } else if (text[state.pos] === "<" && text[state.pos + 1] === "/") {
      state.pos = text.indexOf(">", state.pos) + 1;
      break;
    } else {
      while (state.pos < text.length && text[state.pos] !== "<") {
        textContent += text[state.pos];
        state.pos++;
      }
    }
  }

  return { tag: tagName, attrs, value: textContent.trim(), children };
}

export function parseXmlToTree(xml: string): XmlNode | null {
  try {
    const trimmed = xml.trim();
    if (!trimmed.startsWith("<")) return null;
    return parseXmlElement(trimmed, { pos: 0 });
  } catch {
    return null;
  }
}

export function getXmlValueAtPath(node: XmlNode, path: string): unknown {
  const parts = path.split(".");
  let current: XmlNode | undefined = node;

  for (let i = 0; i < parts.length; i++) {
    if (!current) return undefined;
    const part = parts[i]!;

    if (part.startsWith("@")) return current.attrs[part.slice(1)];
    if (part === "value") return current.value;
    if (part === "attrs") {
      const nextPart = parts[i + 1];
      if (nextPart) return current.attrs[nextPart];
      return current.attrs;
    }

    const matchingChildren: XmlNode[] = current.children.filter((c) => c.tag === part);
    if (matchingChildren.length === 0) return undefined;

    const nextPart = parts[i + 1];
    if (nextPart && /^\d+$/.test(nextPart)) {
      current = matchingChildren[parseInt(nextPart)];
      i++;
    } else {
      current = matchingChildren[0];
    }
  }

  return current;
}
