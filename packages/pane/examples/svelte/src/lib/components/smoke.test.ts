// Smoke tests for `bun test` (no browser, no vitest): every component must compile for the server, and a
// few must server-render the markup the CSS expects. Browser behaviour lives in components.spec.ts (vitest).
import { plugin } from 'bun';
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile, compileModule } from 'svelte/compiler';

const dir = import.meta.dir;
const transpiler = new Bun.Transpiler({ loader: 'ts' });

// Bun cannot load .svelte, .svelte.ts or Vite `?url` imports by itself, so teach it before importing anything.
plugin({
  name: 'svelte-ssr',
  setup(build) {
    build.onResolve({ filter: /\?url$/ }, (args) => ({ path: args.path.replace(/\?url$/, ''), namespace: 'asset-url' }));
    build.onLoad({ filter: /.*/, namespace: 'asset-url' }, (args) => ({
      contents: `export default ${JSON.stringify('/' + args.path.split('/').pop())};`,
      loader: 'js'
    }));
    build.onLoad({ filter: /\.svelte$/ }, (args) => ({
      contents: compile(readFileSync(args.path, 'utf8'), { filename: args.path, generate: 'server' }).js.code,
      loader: 'js'
    }));
    build.onLoad({ filter: /\.svelte\.ts$/ }, (args) => ({
      contents: compileModule(transpiler.transformSync(readFileSync(args.path, 'utf8')), {
        filename: args.path,
        generate: 'server'
      }).js.code,
      loader: 'js'
    }));
  }
});

const { render } = await import('svelte/server');
const { createRawSnippet } = await import('svelte');
const text = (s: string) => createRawSnippet(() => ({ render: () => `<span>${s}</span>` }));
const files = readdirSync(dir).filter((f) => f.endsWith('.svelte')).sort();

describe('compile', () => {
  test('finds the components', () => {
    expect(files.length).toBeGreaterThan(40);
  });
  for (const file of files) {
    test(file, () => {
      const source = readFileSync(join(dir, file), 'utf8');
      const { warnings } = compile(source, { filename: file, generate: 'server' });
      expect(warnings.map((w) => w.message)).toEqual([]);
    });
  }
});

describe('render', () => {
  test('Button forwards class and rest attributes', async () => {
    const { default: Button } = await import('./Button.svelte');
    const { body } = render(Button, {
      props: { variant: 'primary', class: 'extra', 'data-x': '1', children: text('Save') }
    });
    expect(body).toContain('type="button"');
    expect(body).toContain('data-x="1"');
    expect(body).toMatch(/class="[^"]*p-btn[^"]*extra/);
    expect(body).toContain('Save');
  });

  test('Dialog renders nothing when closed', async () => {
    const { default: Dialog } = await import('./Dialog.svelte');
    const { body } = render(Dialog, { props: { open: false, title: 'Delete', children: text('Sure?') } });
    expect(body).not.toContain('p-dialog');
  });

  test('Dialog renders a labelled modal when open', async () => {
    const { default: Dialog } = await import('./Dialog.svelte');
    const { body } = render(Dialog, {
      props: { open: true, title: 'Delete', class: 'wide', children: text('Sure?') }
    });
    expect(body).toContain('role="dialog"');
    expect(body).toContain('aria-modal="true"');
    expect(body).toMatch(/class="[^"]*p-dialog[^"]*wide/);
    expect(body).toContain('Delete');
    expect(body).toContain('Sure?');
  });

  test('Icon points at the package sprite', async () => {
    const { default: Icon } = await import('./Icon.svelte');
    const { body } = render(Icon, { props: { name: 'x', class: 'extra' } });
    expect(body).toContain('href="/icons.svg#i-x"');
    expect(body).toMatch(/class="[^"]*p-i[^"]*extra/);
  });

  test('AgentMark is data driven', async () => {
    const { default: AgentMark } = await import('./AgentMark.svelte');
    const { body } = render(AgentMark, { props: { label: 'C', bg: 'red', fg: 'white', title: 'Claude' } });
    expect(body).toMatch(/class="[^"]*p-avatar agent/);
    expect(body).toContain('--ag-bg: red');
    expect(body).toContain('--ag-fg: white');
    expect(body).toContain('title="Claude"');
    expect(body).toContain('>C<');
  });

  test('AgentMark with icon renders the icon instead of the label', async () => {
    const { default: AgentMark } = await import('./AgentMark.svelte');
    const { body } = render(AgentMark, { props: { label: 'C', bg: 'red', fg: 'white', icon: 'bot' } });
    expect(body).toContain('#i-bot');
    expect(body).not.toContain('>C<');
  });

  test('Badge renders tone and children', async () => {
    const { default: Badge } = await import('./Badge.svelte');
    const { body } = render(Badge, { props: { tone: 'danger', class: 'extra', children: text('Failed') } });
    expect(body).toMatch(/class="[^"]*p-badge danger[^"]*extra/);
    expect(body).toContain('Failed');
  });
});
