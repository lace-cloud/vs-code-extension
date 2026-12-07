import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { coloursOf, rulesOf } from '../../__tests__/css-rules';
import {
  authorProfile,
  CLOUDS,
  described,
  LOGO,
  record,
  row,
  versionEntry,
} from '../../protocol/__tests__/registry-fixtures';
import type { DetailState, SidebarState } from '../../protocol/registry-protocol';
import { CategoryChips } from '../CategoryChips';
import { Interface, ModuleDetail, usageExample, Versions } from '../ModuleDetail';
import { FALLBACK_GLYPH } from '../ModuleIcon';
import { ModuleRow } from '../ModuleRow';
import { Sidebar } from '../Sidebar';

const nothing = () => {};

const loaded = (over: Partial<Extract<SidebarState, { kind: 'loaded' }>> = {}): SidebarState => ({
  kind: 'loaded',
  rows: [],
  truncated: false,
  organization: null,
  favourites: [],
  recents: [],
  versions: {},
  ...over,
});

const sidebar = (state: SidebarState) =>
  renderToStaticMarkup(<Sidebar state={state} send={nothing} />);

const VPC = row({ authorProfile: authorProfile(LOGO) });
const DB = row({ name: 'db', displayName: 'ACME DB', system: 'gcp', categories: ['data'] });
const PRIVATE = row({ name: 'net', displayName: 'Org Net', visibility: 'org_private' });

// The deepest a <button> sits inside another in `html`: 1 when none holds
// another.
const buttonDepth = (html: string): number => {
  let depth = 0;
  let deepest = 0;
  for (const [tag] of html.matchAll(/<\/?button\b/g)) {
    depth += tag === '<button' ? 1 : -1;
    deepest = Math.max(deepest, depth);
  }
  return deepest;
};

// The first class of each button in `html`, in order.
const buttonClasses = (html: string): string[] =>
  [...html.matchAll(/<button type="button" class="([^" ]+)/g)].map(([, name]) => name);

describe('the registry sidebar page', () => {
  test('makes every control a button of its own, so each is announced and reached as one', () => {
    const html = sidebar(loaded({ rows: [VPC, DB], favourites: ['acme/db/gcp'] }));
    expect(html).not.toContain('role="button"');
    expect(buttonDepth(html)).toBe(1);
  });

  test('a row opens its detail from a button of its own, with its versions toggle, "+", Create Stack and star beside it', () => {
    const html = sidebar(loaded({ rows: [VPC] }));
    expect(
      buttonClasses(html).filter((name) => name.startsWith('module-') || name === 'version-toggle'),
    ).toEqual(['module-open', 'version-toggle', 'module-add', 'module-stack', 'module-star']);
    expect(html).toContain('title="Add ACME VPC v2.0.0 to the canvas"');
    expect(html).toContain('title="Create a stack from ACME VPC v2.0.0"');
  });

  test('draws each row: label, version, categories, under its system and its registry', () => {
    const html = sidebar(loaded({ rows: [VPC, DB, PRIVATE], organization: 'acme-org' }));
    for (const text of ['ACME VPC', 'v2.0.0', 'networking', 'ACME DB', 'data', 'Org Net']) {
      expect(html).toContain(text);
    }
    expect(html).toContain('PUBLIC');
    expect(html).toContain('ACME-ORG');
    expect(html).toContain('AWS');
    expect(html).toContain('Google Cloud');
    expect(html.indexOf('ACME-ORG')).toBeLessThan(html.indexOf('PUBLIC'));
  });

  // A system's heading is its cloud's name as the cloud spells it, never
  // the system's code, for every cloud Lace connects. Catches a cloud left
  // out of the library's words, or headed by its code.
  test("heads each system with its cloud's name", () => {
    const rows = CLOUDS.map(([system], at) =>
      row({ id: `man_${at}`, name: `m${at}`, displayName: `M${at}`, system }),
    );
    const html = sidebar(loaded({ rows }));
    for (const [system, name] of CLOUDS) {
      expect(html).toContain(`</span> ${name} <span class="module-count">`);
      expect(html).not.toContain(`</span> ${system} <span class="module-count">`);
      if (system.toUpperCase() !== name) {
        expect(html).not.toContain(`</span> ${system.toUpperCase()} <span class="module-count">`);
      }
    }
  });

  test('shows a version as the registry spells it', () => {
    const html = sidebar(loaded({ rows: [VPC] }));
    expect(html).toContain('<span class="module-version">v2.0.0</span>');
    expect(html).not.toContain('vv2.0.0');
  });

  test("shows the author's logo, and the glyph for an author with none", () => {
    const html = sidebar(loaded({ rows: [VPC, DB] }));
    expect(html).toContain(`<img src="${LOGO}"`);
    expect(html).toContain(FALLBACK_GLYPH);
  });

  test('a registry with no module shows the publishing guide’s link', () => {
    const html = sidebar(loaded());
    expect(html).toContain('No modules are published yet.');
    expect(html).toContain('How to publish a module');
  });

  test.each([
    [{ kind: 'signedOut' } as SidebarState, 'Sign In'],
    [{ kind: 'noOrganization' } as SidebarState, 'Select Organization'],
    [{ kind: 'failed', message: 'the engine stopped' } as SidebarState, 'Retry'],
  ])('%j offers %s', (state, action) => {
    expect(sidebar(state)).toContain(`>${action}</button>`);
  });

  test('a failure shows its message', () => {
    expect(sidebar({ kind: 'failed', message: 'the engine stopped' })).toContain(
      'the engine stopped',
    );
  });

  test('favourites and recently used are drawn by address, starred', () => {
    const html = sidebar(
      loaded({
        rows: [VPC, DB],
        favourites: ['acme/vpc/aws', 'gone/module/aws'],
        recents: ['acme/db/gcp'],
      }),
    );
    expect(html).toContain('FAVORITES');
    expect(html).toContain('RECENTLY USED');
    expect(html).toContain('module-star starred');
  });

  test('a favourite stars the module of its system alone, never one of the same author and name for another system', () => {
    const GCP_VPC = row({ id: 'man_7', system: 'gcp', sourceAddress: 'lace.cloud/acme/vpc/gcp' });
    const html = sidebar(loaded({ rows: [VPC, GCP_VPC], favourites: ['acme/vpc/aws'] }));
    // The favourite is starred once under FAVORITES and once under its system.
    expect(html.match(/module-star starred/g)).toHaveLength(2);
  });

  test('the organization picker shows the CLI’s selection, or the public registry', () => {
    expect(sidebar(loaded({ organization: 'acme-org' }))).toContain(
      '<span class="org-picker-name">acme-org</span>',
    );
    expect(sidebar(loaded())).toContain('<span class="org-picker-name">Public Registry</span>');
  });

  test('the organization picker is a button labelled Organization, its name before a hidden chevron', () => {
    const html = sidebar(loaded({ organization: 'acme-org' }));
    const picker = html.match(/<button type="button" class="org-picker"[^>]*>(.*?)<\/button>/);
    expect(picker?.[0]).toContain('title="Select Organization"');
    expect(textOf(picker?.[1] ?? '')).toBe('Organization acme-org');
    expect(picker?.[1]).toMatch(
      /<span class="org-picker-name">acme-org<\/span><svg class="org-picker-chevron"[^>]* aria-hidden="true"/,
    );
  });

  test('a list that filled its limit says so', () => {
    expect(sidebar(loaded({ rows: [VPC], truncated: true }))).toContain('Showing the first 1');
  });
});

// The sidebar's stylesheet, read no further than its rules' selectors and
// the VS Code colours and layout they declare: how they draw is the browser's.
describe("the registry sidebar's stylesheet", () => {
  const rules = rulesOf(readFileSync(join(__dirname, '..', 'sidebar.css'), 'utf8'));
  // The VS Code colours the rules naming `part` declare.
  const coloursNamed = (part: RegExp): Set<string> => new Set(coloursOf(rules, part));
  // What the rule for exactly `selector` declares.
  const declared = (selector: string): string =>
    rules.find((rule) => rule.selectors === selector)?.declarations ?? '';

  // The heading says the cloud's name as written ("Cloudflare", "Google
  // Cloud"); a transform to capitals would draw it as no cloud spells it.
  test("draws a section's heading as its title is written, never in capitals", () => {
    const headings = rules.filter(({ selectors }) =>
      /\.system-header|\.list-heading/.test(selectors),
    );
    expect(headings.length).toBeGreaterThan(0);
    expect(headings.filter(({ declarations }) => declarations.includes('uppercase'))).toEqual([]);
  });

  test('shortens the label of a row with an ellipsis and never the version beside it', () => {
    expect(declared('.module-title')).toContain('text-overflow: ellipsis');
    expect(declared('.module-title')).toContain('min-width: 0');
    expect(declared('.module-version')).toContain('flex-shrink: 0');
    expect(declared('.module-name')).toContain('display: flex');
  });

  test('draws the organization picker as a VS Code dropdown, in none of the search input’s colours', () => {
    const picker = coloursNamed(/\.org-picker/);
    const input = coloursNamed(/\.search-input/);
    for (const token of [
      '--vscode-dropdown-background',
      '--vscode-dropdown-border',
      '--vscode-dropdown-foreground',
    ]) {
      expect(picker.has(token), token).toBe(true);
    }
    expect([...picker].filter((token) => input.has(token))).toEqual([]);
  });
});

// The entities React's static markup writes in text, and what each says.
const ENTITIES: Readonly<Record<string, string>> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#x27;': "'",
};

// The text `markup` reads as: the markup split into its tags and the runs
// of text between them, each run's entities decoded in one pass, the runs
// joined.
const textOf = (markup: string): string =>
  [...markup.matchAll(/<[^>]*>|[^<]+/g)]
    .map(([token]) => token)
    .filter((token) => !token.startsWith('<'))
    .map((text) => text.replace(/&(?:amp|lt|gt|quot|#x27);/g, (entity) => ENTITIES[entity]))
    .join('')
    .trim();

// The text an element of `html` holds, found by its id.
const elementText = (html: string, id: string | undefined): string | undefined => {
  if (id === undefined) return undefined;
  const at = html.indexOf(`id="${id}"`);
  if (at < 0) return undefined;
  const open = html.lastIndexOf('<', at);
  const tag = html.slice(open + 1).match(/^\w+/)?.[0];
  let depth = 0;
  for (const match of html.slice(open).matchAll(new RegExp(`<(/?)${tag}\\b[^>]*>`, 'g'))) {
    depth += match[1] === '/' ? -1 : 1;
    if (depth === 0) return textOf(html.slice(open, open + (match.index ?? 0)));
  }
  return undefined;
};

// The attributes of the first tag in `html` whose class list starts with
// `name`.
const attributesOf = (html: string, name: string): Record<string, string> => {
  const tag = html.match(new RegExp(`<\\w+[^>]*class="${name}[" ][^>]*>`))?.[0] ?? '';
  return Object.fromEntries(
    [...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, key, value]) => [key, value]),
  );
};

const moduleRow = (props: Partial<Parameters<typeof ModuleRow>[0]> = {}) =>
  renderToStaticMarkup(
    <ModuleRow
      row={DB}
      starred={false}
      versions={undefined}
      expanded={false}
      onExpand={nothing}
      send={nothing}
      {...props}
    />,
  );

describe('what the registry sidebar says to a screen reader', () => {
  test("a module button is named by the module's name and version, and described by its categories", () => {
    const html = moduleRow();
    const open = attributesOf(html, 'module-open');
    expect(elementText(html, open['aria-labelledby'])).toBe('ACME DB v2.0.0');
    expect(elementText(html, open['aria-describedby'])).toBe('data');
  });

  // A row action is named by its title alone, its glyph hidden: its tooltip
  // is its name.
  const namedByTitle = (html: string, name: string) => {
    const action = attributesOf(html, name);
    expect(action).not.toHaveProperty('aria-label');
    expect(html).toMatch(
      new RegExp(`class="${name}[^>]*><span aria-hidden="true">[^<]+</span></button>`),
    );
    return action;
  };

  test('the "+" is named by its title, which says what it adds', () => {
    expect(namedByTitle(moduleRow(), 'module-add')).toMatchObject({
      title: 'Add ACME DB v2.0.0 to the canvas',
    });
  });

  test('Create Stack is named by its title, which says which version it makes a stack from', () => {
    expect(namedByTitle(moduleRow(), 'module-stack')).toMatchObject({
      title: 'Create a stack from ACME DB v2.0.0',
    });
  });

  test('the star keeps one name, its title, and says whether it is pressed', () => {
    for (const starred of [false, true]) {
      expect(namedByTitle(moduleRow({ starred }), 'module-star')).toMatchObject({
        title: 'Favorite ACME DB',
        'aria-pressed': String(starred),
      });
    }
  });

  test('the versions toggle keeps one name, its title, and aria-expanded says whether it is open', () => {
    const shut = namedByTitle(moduleRow(), 'version-toggle');
    const open = namedByTitle(moduleRow({ expanded: true }), 'version-toggle');
    expect(shut).toMatchObject({
      'aria-expanded': 'false',
      title: 'Other versions of ACME DB',
    });
    expect(open).toMatchObject({
      'aria-expanded': 'true',
      title: 'Other versions of ACME DB',
    });
    expect(open.class).toBe('version-toggle expanded');
  });

  test('the filter toggle is named once, by its title, and says whether the categories are shown; its glyph is hidden', () => {
    const html = sidebar(loaded({ rows: [VPC] }));
    const toggle = attributesOf(html, 'filter-toggle');
    expect(toggle).toMatchObject({ title: 'Filter by category', 'aria-expanded': 'false' });
    expect(toggle).not.toHaveProperty('aria-label');
    expect(toggle).not.toHaveProperty('disabled');
    expect(html).toMatch(/class="filter-toggle[^>]*><span aria-hidden="true">▽<\/span><\/button>/);
  });

  test.each([
    ['loading', { kind: 'loading' } as SidebarState, 'Filter by category'],
    ['signed out', { kind: 'signedOut' } as SidebarState, 'Filter by category'],
    [
      'failed',
      { kind: 'failed', message: 'the engine stopped' } as SidebarState,
      'Filter by category',
    ],
    ['empty', loaded(), 'No categories to filter'],
  ])('the filter toggle is disabled with nothing to filter (%s), and its title says so', (_name, state, title) => {
    expect(attributesOf(sidebar(state), 'filter-toggle')).toMatchObject({
      disabled: '',
      'aria-expanded': 'false',
      title,
    });
  });

  test('a category chip says whether it is chosen, and a chosen one leads with a hidden check mark', () => {
    const html = renderToStaticMarkup(
      <CategoryChips categories={['data', 'networking']} chosen={['data']} onToggle={nothing} />,
    );
    expect(html).toContain(
      'aria-pressed="true"><span class="chip-check" aria-hidden="true">✓</span>data</button>',
    );
    expect(html).toContain('aria-pressed="false">networking</button>');
  });

  test("headings' glyphs are hidden, and the favourites heading is no control", () => {
    const html = sidebar(
      loaded({ rows: [VPC, DB], favourites: ['acme/vpc/aws'], recents: ['acme/db/gcp'] }),
    );
    expect(html).toContain('<span class="chevron" aria-hidden="true">▾</span>');
    expect(html).toContain('<span aria-hidden="true">\u{1F552}</span>');
    expect(html).toContain(
      '<div class="list-heading"><span aria-hidden="true">★</span> FAVORITES</div>',
    );
    expect(html).not.toMatch(/<div class="system-header/);
  });
});

// The name of each scroll box in `html`, in order.
const scrollBoxes = (html: string): string[] =>
  [
    ...html.matchAll(/class="scroll-box[^"]*" tabindex="0" role="region" aria-label="([^"]+)"/g),
  ].map(([, name]) => name);

// A record read that has loaded: the record of `over`.
const loadedRecord = (over?: Parameters<typeof record>[0]): DetailState['record'] => ({
  kind: 'loaded',
  value: record(over),
});

const detail = (over: Partial<DetailState> = {}): DetailState => ({
  row: VPC,
  record: loadedRecord({ readme: '# Usage\n\nPlace it **once**.' }),
  describe: { kind: 'loaded', value: described },
  ...over,
});

describe('the module detail page', () => {
  test('keeps the four tabs and the header with Add to Canvas and Create Stack', () => {
    const html = renderToStaticMarkup(<ModuleDetail state={detail()} send={nothing} />);
    for (const tab of ['Details', 'Interface', 'Versions', 'Examples']) {
      expect(html).toContain(`>${tab}</button>`);
    }
    expect(html).toContain('<button type="button" class="btn-primary">Add to Canvas</button>');
    expect(html).toContain('<button type="button" class="btn-secondary">Create Stack</button>');
    expect(html).toContain(`<img src="${LOGO}"`);
  });

  // The header, Details and the usage example name the module's cloud as it
  // spells its name, never the system's code, for every cloud Lace connects.
  test.each(CLOUDS)("names a module of %s by its cloud's name", (system, name) => {
    const module = row({ system, sourceAddress: `lace.cloud/acme/vpc/${system}` });
    const html = renderToStaticMarkup(
      <ModuleDetail state={detail({ row: module })} send={nothing} />,
    );
    expect(html).toContain(`<span class="meta-next">${name}</span>`);
    expect(html).toContain(`<td>${name}</td>`);
    if (system.toUpperCase() !== name) expect(html).not.toContain(system.toUpperCase());
    expect(usageExample(detail({ row: module }), described).split('\n')[0]).toBe(
      `# ACME VPC (${name})`,
    );
  });

  test('renders the README as markdown in Details', () => {
    const html = renderToStaticMarkup(<ModuleDetail state={detail()} send={nothing} />);
    expect(html).toContain('<h1>Usage</h1>');
    expect(html).toContain('<strong>once</strong>');
  });

  test('every box that scrolls sideways is a named region in the Tab order: each table, the README code', () => {
    const readme =
      '| Input | Type |\n|---|---|\n| `cidr` | `string` |\n\n```hcl\nmodule "vpc" {}\n```';
    const details = renderToStaticMarkup(
      <ModuleDetail state={detail({ record: loadedRecord({ readme }) })} send={nothing} />,
    );
    expect(scrollBoxes(details)).toEqual(['README table', 'README code block', 'Quick Reference']);
    expect(details).toContain('aria-label="README table"><table>');
    expect(details).toMatch(
      /<pre class="scroll-box" tabindex="0" role="region" aria-label="README code block"><code/,
    );
    const inputs = renderToStaticMarkup(<Interface read={{ kind: 'loaded', value: described }} />);
    expect(scrollBoxes(inputs)).toEqual(['Inputs', 'Outputs']);
  });

  test('the tabs follow the WAI-ARIA tabs pattern: a named list, one panel they control, only the selected tab in the Tab order', () => {
    const html = renderToStaticMarkup(<ModuleDetail state={detail()} send={nothing} />);
    expect(html).toContain('role="tablist" aria-label="ACME VPC sections"');
    const tabs = [
      ...html.matchAll(
        /role="tab" id="([^"]+)" aria-selected="(\w+)" aria-controls="([^"]+)" tabindex="(-?\d)"/g,
      ),
    ];
    expect(tabs.map(([, , selected, , tabindex]) => [selected, tabindex])).toEqual([
      ['true', '0'],
      ['false', '-1'],
      ['false', '-1'],
      ['false', '-1'],
    ]);
    const panel = html.match(
      /<div class="content" role="tabpanel" id="([^"]+)" aria-labelledby="([^"]+)" tabindex="0">/,
    );
    expect(new Set(tabs.map(([, , , controls]) => controls))).toEqual(new Set([panel?.[1]]));
    expect(panel?.[2]).toBe(tabs[0][1]);
  });

  test("the meta row's separators belong to the item each introduces, and are not text", () => {
    const html = renderToStaticMarkup(<ModuleDetail state={detail()} send={nothing} />);
    expect(html).toContain('<span>v2.0.0</span><span class="meta-next">AWS</span>');
    expect(html).not.toContain('·');
  });

  test("a README's raw HTML is not run as markup", () => {
    const readme = 'Hi <script>alert(1)</script><img src=x onerror="alert(2)">';
    const html = renderToStaticMarkup(
      <ModuleDetail state={detail({ record: loadedRecord({ readme }) })} send={nothing} />,
    );
    expect(html).not.toContain('<script');
    expect(html).not.toMatch(/<img[^>]*onerror/);
    expect(html).toContain('&lt;script&gt;');
  });

  test('without a README, Details shows the description', () => {
    const html = renderToStaticMarkup(
      <ModuleDetail state={detail({ record: loadedRecord() })} send={nothing} />,
    );
    expect(html).toContain('A VPC module');
  });

  test("a record that names no latest draws the row's description and author", () => {
    const html = renderToStaticMarkup(
      <ModuleDetail
        state={detail({ record: { kind: 'loaded', value: { ...record(), latest: null } } })}
        send={nothing}
      />,
    );
    expect(html).toContain('A VPC module');
    expect(html).toContain(`<img src="${LOGO}"`);
  });

  test('no install count: a Module has none', () => {
    const html = renderToStaticMarkup(<ModuleDetail state={detail()} send={nothing} />);
    expect(html).not.toContain('Installs');
    expect(html).toContain('<td>Published</td><td>2026-09-30</td>');
  });

  test("Interface draws the described inputs and outputs; a refusal is the banner's message", () => {
    const html = renderToStaticMarkup(<Interface read={{ kind: 'loaded', value: described }} />);
    for (const text of ['cidr', 'string', 'The VPC range', 'vpc_id']) expect(html).toContain(text);
    // Required: a mark in the table's column, a word where the table is stacked.
    expect(html).toContain(
      '<span class="required-mark">✓</span><span class="required-word">required</span>',
    );

    const refused = renderToStaticMarkup(
      <ModuleDetail
        state={detail({ describe: { kind: 'failed', message: 'not in Lace form' } })}
        send={nothing}
      />,
    );
    expect(refused).toContain('not in Lace form');
  });

  test('Versions marks the version the row shows', () => {
    const html = renderToStaticMarkup(<Versions read={loadedRecord()} current="v2.0.0" />);
    expect(html).toContain('version-tag active">v2.0.0');
    expect(html).toContain('version-tag">v1.0.0');
  });

  test('the usage example names the source and the inputs', () => {
    const example = usageExample(detail(), described);
    expect(example).toContain('# Version: v2.0.0');
    expect(example).toContain('# Source: lace.cloud/acme/vpc/aws');
    expect(example).toContain('#   cidr: string (required)');
  });
});

// A module whose listed version the registry has deprecated.
const BLOCKS = row({
  author: 'issue-982-qa',
  name: 'qa-1521-blocks',
  displayName: 'QA 1521 registry blocks module',
  version: 'v0.4.0',
  status: 'deprecated',
});
const MARK = '<span class="deprecated-mark">Deprecated</span>';
const marksIn = (html: string): number => html.split('class="deprecated-mark"').length - 1;

describe('a deprecated version in the registry sidebar', () => {
  test('is marked Deprecated in its row, which the module button is named by', () => {
    const html = moduleRow({ row: BLOCKS });
    const open = attributesOf(html, 'module-open');
    expect(elementText(html, open['aria-labelledby'])).toBe(
      'QA 1521 registry blocks module v0.4.0 Deprecated',
    );
  });

  test('is marked by a word of its own, which a screen reader reads', () => {
    const html = moduleRow({ row: BLOCKS });
    expect(html).toContain(MARK);
    expect(attributesOf(html, 'deprecated-mark')).toEqual({ class: 'deprecated-mark' });
  });

  test('leaves the label to shorten and keeps the version and its mark whole', () => {
    const html = moduleRow({ row: BLOCKS });
    expect(html).toContain(
      '<span class="module-title">QA 1521 registry blocks module</span> <span class="module-version">v0.4.0 ' +
        `${MARK}</span>`,
    );
  });

  test('says so in the title of its "+", which still adds the version as the registry spells it', () => {
    expect(attributesOf(moduleRow({ row: BLOCKS }), 'module-add').title).toBe(
      'Add QA 1521 registry blocks module v0.4.0 (Deprecated) to the canvas',
    );
  });

  test('is the only row marked in a list of published and deprecated ones', () => {
    const html = sidebar(loaded({ rows: [VPC, BLOCKS, DB] }));
    expect(marksIn(html)).toBe(1);
    expect(html).toContain(`v0.4.0 ${MARK}`);
    expect(html).toContain('<span class="module-version">v2.0.0</span>');
  });

  test.each([
    ['published'],
    [''],
    ['yanked'],
    ['Deprecated'],
  ])('a version whose status is %j gets no mark and its plain title', (status) => {
    const html = moduleRow({ row: row({ status }) });
    expect(marksIn(html)).toBe(0);
    expect(html).not.toContain('Deprecated');
    expect(attributesOf(html, 'module-add').title).toBe('Add ACME VPC v2.0.0 to the canvas');
    expect(html).toContain('<span class="module-version">v2.0.0</span>');
  });

  test("marks an older version by that version's own status, not its row's", () => {
    const html = moduleRow({
      expanded: true,
      versions: {
        kind: 'loaded',
        value: [
          versionEntry('v2.0.0', 'published'),
          versionEntry('v1.5.0', 'published'),
          versionEntry('v1.0.0', 'deprecated'),
        ],
      },
    });
    expect(html).toContain(`<span class="version-row-label">v1.0.0 ${MARK}</span>`);
    expect(html).toContain('<span class="version-row-label">v1.5.0</span>');
    expect(marksIn(html)).toBe(1);
    expect(html).toContain('title="Add ACME DB v1.0.0 (Deprecated) to the canvas"');
    expect(html).toContain('title="Add ACME DB v1.5.0 to the canvas"');
    expect(html).toContain('title="Create a stack from ACME DB v1.0.0 (Deprecated)"');
    expect(html).toContain('title="Create a stack from ACME DB v1.5.0"');
  });

  test('a deprecated row leaves its published older versions unmarked', () => {
    const html = moduleRow({
      row: BLOCKS,
      expanded: true,
      versions: {
        kind: 'loaded',
        value: [versionEntry('v0.4.0', 'deprecated'), versionEntry('v0.3.0', 'published')],
      },
    });
    expect(html).toContain('<span class="version-row-label">v0.3.0</span>');
    expect(marksIn(html)).toBe(1);
  });
});

// The text of the banner of `html`.
const bannerOf = (html: string): string | undefined => {
  const banner = html.match(/<div class="error-banner">(.*?)<\/div>/)?.[1];
  return banner === undefined ? undefined : textOf(banner);
};

describe('a deprecated version on the module detail page', () => {
  const page = (state: DetailState) =>
    renderToStaticMarkup(<ModuleDetail state={state} send={nothing} />);

  test('is marked beside its version in the header', () => {
    expect(page(detail({ row: BLOCKS }))).toContain(
      `<span>v0.4.0 ${MARK}</span><span class="meta-next">AWS</span>`,
    );
    expect(marksIn(page(detail()))).toBe(0);
  });

  test('has a banner that says so, and names the newest published version when it is another', () => {
    const state = detail({
      row: BLOCKS,
      record: loadedRecord({
        versions: ['v0.4.0', 'v0.3.0'],
        deprecated: ['v0.4.0'],
        latest: { version: 'v0.3.0', status: 'published' },
      }),
    });
    expect(bannerOf(page(state))).toBe(
      'This version is deprecated. v0.3.0 is the newest published version.',
    );
  });

  test.each([
    ['is this version', { version: 'v0.4.0', status: 'deprecated' }],
    ['is deprecated too', { version: 'v0.3.0', status: 'deprecated' }],
    ['is in no known status', { version: 'v0.3.0', status: '' }],
  ])('has a banner that names no latest version when the latest %s', (_name, latest) => {
    expect(bannerOf(page(detail({ row: BLOCKS, record: loadedRecord({ latest }) })))).toBe(
      'This version is deprecated.',
    );
  });

  test('has a banner that names no latest version when the registry has since published this one as the latest', () => {
    const latest = { version: 'v0.4.0', status: 'published' };
    expect(bannerOf(page(detail({ row: BLOCKS, record: loadedRecord({ latest }) })))).toBe(
      'This version is deprecated.',
    );
  });

  test('has a banner that names no latest version when the record names no latest', () => {
    const unlisted = { kind: 'loaded' as const, value: { ...record(), latest: null } };
    expect(bannerOf(page(detail({ row: BLOCKS, record: unlisted })))).toBe(
      'This version is deprecated.',
    );
  });

  test('has a banner before the record has loaded, which names no latest version', () => {
    expect(bannerOf(page(detail({ row: BLOCKS, record: { kind: 'loading' } })))).toBe(
      'This version is deprecated.',
    );
  });

  test('has no banner for a published version, whatever the latest is', () => {
    expect(bannerOf(page(detail()))).toBeUndefined();
    expect(page(detail())).not.toContain('deprecated');
    const older = detail({
      row: row({ version: 'v0.3.0' }),
      record: loadedRecord({ latest: { version: 'v0.4.0', status: 'deprecated' } }),
    });
    expect(bannerOf(page(older))).toBeUndefined();
  });

  test('has no banner for a status the registry does not call deprecated', () => {
    for (const status of ['', 'yanked', 'Deprecated']) {
      expect(bannerOf(page(detail({ row: row({ status }) })))).toBeUndefined();
    }
  });

  test('shows the Latest Version the registry names once it has loaded, with its status', () => {
    const latest = { version: 'v0.3.0', status: 'published' };
    const html = page(detail({ row: BLOCKS, record: loadedRecord({ latest }) }));
    expect(html).toContain('<td>Latest Version</td><td>v0.3.0</td>');
    const deprecated = page(
      detail({
        row: BLOCKS,
        record: loadedRecord({ latest: { version: 'v0.5.0', status: 'deprecated' } }),
      }),
    );
    expect(deprecated).toContain(`<td>Latest Version</td><td>v0.5.0 ${MARK}</td>`);
  });

  test('shows a dash as the Latest Version until the record has loaded, and when it fails', () => {
    for (const record of [{ kind: 'loading' }, { kind: 'failed', message: 'offline' }] as const) {
      expect(page(detail({ row: BLOCKS, record }))).toContain('<td>Latest Version</td><td>—</td>');
    }
  });

  test('is marked on its tag in Versions, and the published tags are not', () => {
    const html = renderToStaticMarkup(
      <Versions
        read={loadedRecord({ versions: ['v0.4.0', 'v0.3.0'], deprecated: ['v0.4.0'] })}
        current="v0.4.0"
      />,
    );
    expect(html).toContain(`version-tag active">v0.4.0 ${MARK}</span>`);
    expect(html).toContain('version-tag">v0.3.0</span>');
    expect(marksIn(html)).toBe(1);
  });

  test("names it in the usage example's version line", () => {
    const lines = (state: DetailState) => usageExample(state, described).split('\n');
    expect(lines(detail({ row: BLOCKS }))).toContain('# Version: v0.4.0 (Deprecated)');
    expect(lines(detail())).toContain('# Version: v2.0.0');
  });
});
