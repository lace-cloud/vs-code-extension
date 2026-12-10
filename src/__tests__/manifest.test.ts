// The manifest and activation agree. Every command, view and Language Model
// Tool the manifest contributes is one a feature registers, and the
// features register nothing the manifest lacks. Every menu entry and
// welcome link names a contributed command or one of VS Code's own, every
// view a `when` clause names is contributed, a view's welcome for a state
// offers the one action that gets past it and holds no inline code, a run
// row's actions are offered by its state, an input row's by whether it is
// wired, the settings are the ones the
// extension reads, with the defaults it reads, and the one language is the
// one a preview opens in.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { CANVAS_SCHEME } from '../canvas/canvas-panels';
import { engineSettings } from '../engine/engine';
import { FEATURES, type WindowBase, windowHost } from '../features';
import { PLANNED_BY_RUNNER, run, stack } from '../stacks/__tests__/stack-fixtures';
import { runLook } from '../stacks/stack-rows';
import { inputLook } from '../stacks/stack-wires';
import { PREVIEW_LANGUAGE } from '../stacks/stacks-tree';

const ROOT = resolve(__dirname, '..', '..');
const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const contributes = manifest.contributes;

type View = { id: string; name: string; type?: string };
type MenuEntry = { command: string; when?: string };

// What the features register, each kind by its id, once every feature has
// run over a window whose API records it.
function registered() {
  const commands: string[] = [];
  const webviewViews: string[] = [];
  const treeViews: string[] = [];
  const tools: string[] = [];
  const customEditors: string[] = [];
  const disposable = { dispose: () => {} };
  const base = {
    api: {
      commands: {
        registerCommand: (id: string) => {
          commands.push(id);
          return disposable;
        },
        executeCommand: vi.fn(),
      },
      window: {
        createStatusBarItem: () => ({ show: vi.fn(), hide: vi.fn(), dispose: vi.fn() }),
        createTreeView: (id: string) => {
          treeViews.push(id);
          return {
            ...disposable,
            onDidChangeSelection: () => disposable,
            onDidChangeVisibility: () => disposable,
          };
        },
        registerWebviewViewProvider: (id: string) => {
          webviewViews.push(id);
          return disposable;
        },
        registerCustomEditorProvider: (viewType: string) => {
          customEditors.push(viewType);
          return disposable;
        },
        onDidChangeWindowState: () => disposable,
        onDidEndTerminalShellExecution: () => disposable,
        onDidChangeActiveTextEditor: () => disposable,
        showErrorMessage: vi.fn(),
      },
      workspace: {
        registerTextDocumentContentProvider: () => disposable,
        onDidChangeWorkspaceFolders: () => disposable,
        save: vi.fn(),
      },
      lm: {
        registerTool: (name: string) => {
          tools.push(name);
          return disposable;
        },
      },
      EventEmitter: class {
        event = () => disposable;
        fire() {}
        dispose() {}
      },
    },
    context: {
      extensionUri: { path: '/ext', with: () => ({}) },
      workspaceState: { get: () => ({}), update: vi.fn() },
      globalState: { get: () => [], update: vi.fn() },
    },
    engine: {
      state: () => 'stopped',
      onState: () => () => {},
      caller: () => Promise.reject(new Error('no engine in this test')),
    },
    rootSessions: { observe: () => ({ of: () => undefined, dispose: () => {} }), held: () => [] },
    autosave: { pageFocus: vi.fn(), claimSaving: vi.fn() },
    log: { show: vi.fn() },
    report: vi.fn(),
  } as unknown as WindowBase;
  const host = windowHost(base);
  for (const feature of FEATURES) feature(host).dispose();
  return {
    commands: commands.sort(),
    webviewViews: webviewViews.sort(),
    treeViews: treeViews.sort(),
    tools: tools.sort(),
    customEditors: customEditors.sort(),
  };
}

const declaredCommands = (): string[] =>
  contributes.commands.map((c: { command: string }) => c.command).sort();
const views = (): View[] => contributes.views.laceContainer;
const menuEntries = (): MenuEntry[] => Object.values<MenuEntry[]>(contributes.menus).flat();
const welcomes = (): { view: string; when?: string; contents: string }[] =>
  contributes.viewsWelcome;
// The commands a welcome's links run, in order.
const linkedCommands = (contents: string): string[] =>
  [...contents.matchAll(/\(command:([\w.]+)\)/g)].map(([, command]) => command);
// VS Code's own commands live in its own namespaces, which no extension
// contributes to; the extension's are all `lace.`.
const VS_CODE_OWN = /^(workbench|vscode)\./;

// Whether a `when` clause holds for a row of `view` whose contextValue is
// `viewItem`, read as VS Code reads the terms a row's menu uses: `&&` of
// `view == <id>`, `viewItem == <value>` and `viewItem =~ /<regex>/<flags>`.
function holds(when: string, row: { view: string; viewItem: string }): boolean {
  return when.split('&&').every((part) => {
    const term = part.trim();
    const equals = /^(view|viewItem) == (\S+)$/.exec(term);
    if (equals) return row[equals[1] as 'view' | 'viewItem'] === equals[2];
    const matches = /^viewItem =~ \/(.*)\/([a-z]*)$/.exec(term);
    if (matches) return new RegExp(matches[1], matches[2]).test(row.viewItem);
    throw new Error(`a when term this test does not read: ${term}`);
  });
}

// What a run row offers, by its run's state: Follow Logs on every run, Open
// in Portal on a run with a page, Cancel Run on a run that has not ended.
type RunState = { ended: boolean; portal: boolean };
const RUN_ACTIONS: Record<string, (state: RunState) => boolean> = {
  'lace.followRunLogs': () => true,
  'lace.openRunInPortal': ({ portal }) => portal,
  'lace.cancelRun': ({ ended }) => !ended,
};
// Every state a run row draws, with the contextValue `runLook` gives it.
const RUN_ROWS = [false, true].flatMap((ended) =>
  [false, true].map((portal) => ({
    state: { ended, portal },
    viewItem: runLook(
      run('run_1', 'applying', {
        ...(ended ? { completedAt: '2026-09-01T01:00:00Z' } : {}),
        ...(portal ? { url: 'https://portal/o/t/stacks/stk_1/runs/run_1' } : {}),
      }),
    ).contextValue,
  })),
);

// What an input row of a stack made from a module version offers: Wire on
// every input, Unwire only on a wired one, which is the only input the CLI
// unwires.
const INPUT_ACTIONS: Record<string, (wired: boolean) => boolean> = {
  'lace.stacks.wireInput': () => true,
  'lace.stacks.unwireInput': (wired) => wired,
};
const MADE = {
  ...stack('stk_8', 'edge'),
  source: {
    kind: 'module_version' as const,
    author: 'acme',
    name: 'network',
    system: 'cloudflare',
    version: '1.2.0',
    registryVersion: 'v1.2.0',
  },
  plannedBy: PLANNED_BY_RUNNER,
};
// Every state an input row draws, with the contextValue `inputLook` gives it.
const INPUT_ROWS = [false, true].map((wired) => ({
  wired,
  viewItem: inputLook(
    { name: 'zone_id', ...(wired ? { wire: { stack: 'stk_1', output: 'zone_id' } } : {}) },
    MADE,
    () => undefined,
  ).contextValue,
}));

describe('the manifest', () => {
  test('declares exactly the commands the features register', () => {
    expect(registered().commands).toEqual(declaredCommands());
  });

  test('declares exactly the views the features register, each as the kind it is', () => {
    const { webviewViews, treeViews } = registered();
    expect(views().map((view) => view.id)).toEqual(['laceRegistry', 'laceStacks']);
    expect(
      views()
        .filter((view) => view.type === 'webview')
        .map((view) => view.id)
        .sort(),
    ).toEqual(webviewViews);
    expect(
      views()
        .filter((view) => view.type !== 'webview')
        .map((view) => view.id)
        .sort(),
    ).toEqual(treeViews);
  });

  test('declares exactly the Language Model Tools the features register', () => {
    const declared = contributes.languageModelTools.map((tool: { name: string }) => tool.name);
    expect(registered().tools).toEqual([...declared].sort());
  });

  test('declares exactly the custom editors the features register, each opened only by choice', () => {
    const declared = contributes.customEditors.map(
      (editor: { viewType: string }) => editor.viewType,
    );
    expect(registered().customEditors).toEqual([...declared].sort());
    for (const editor of contributes.customEditors) {
      expect(editor.priority).toBe('option');
      expect(editor.selector).toEqual([{ filenamePattern: `${CANVAS_SCHEME}:/**` }]);
    }
  });

  test("names in its menus and welcome links only a contributed command or one of VS Code's own", () => {
    const commands = new Set(declaredCommands());
    const named = [
      ...menuEntries().map((entry) => entry.command),
      ...welcomes().flatMap((welcome) => linkedCommands(welcome.contents)),
    ];
    const owned = (command: string) => commands.has(command) || VS_CODE_OWN.test(command);
    expect(named.filter((command) => !owned(command))).toEqual([]);
    expect(declaredCommands().filter((command) => VS_CODE_OWN.test(command))).toEqual([]);
  });

  // The welcome with no state is the one shown before the view's first read;
  // every other is a state the view says why it is in.
  test('offers in every welcome for a state the one action that gets past it', () => {
    const offered = welcomes()
      .filter((welcome) => (welcome.when ?? '').includes('=='))
      .map((welcome) => [welcome.when, linkedCommands(welcome.contents).length]);
    expect(offered.length).toBeGreaterThan(0);
    expect(offered.filter(([, links]) => links !== 1)).toEqual([]);
  });

  test('holds no inline code in a welcome, where VS Code draws the backticks as typed', () => {
    expect(welcomes().filter((welcome) => welcome.contents.includes('`'))).toEqual([]);
  });

  test('names only contributed views in its when clauses and welcomes', () => {
    const ids = new Set(views().map((view) => view.id));
    const clauses = [
      ...menuEntries().map((entry) => entry.when ?? ''),
      ...welcomes().map((welcome) => welcome.when ?? ''),
    ];
    const named = [
      ...clauses.flatMap((when) => [...when.matchAll(/\bview == (\w+)/g)].map(([, id]) => id)),
      ...welcomes().map((welcome) => welcome.view),
    ];
    expect(named.filter((id) => !ids.has(id))).toEqual([]);
  });

  test("offers each action on a run row exactly where the run's state allows it", () => {
    const onRuns = (contributes.menus['view/item/context'] as MenuEntry[]).filter((entry) =>
      entry.when?.includes('laceRun'),
    );
    expect([...new Set(onRuns.map((entry) => entry.command))].sort()).toEqual(
      Object.keys(RUN_ACTIONS).sort(),
    );
    const offered = onRuns.flatMap((entry) =>
      RUN_ROWS.map(({ state, viewItem }) => ({
        command: entry.command,
        state,
        offered: holds(entry.when ?? '', { view: 'laceStacks', viewItem }),
      })),
    );
    expect(offered).toEqual(
      offered.map((each) => ({ ...each, offered: RUN_ACTIONS[each.command](each.state) })),
    );
  });

  // Catches Unwire offered on an input with no wire, which the CLI refuses,
  // or Wire hidden on one.
  test('offers each action on an input row exactly where its wire allows it', () => {
    const onInputs = (contributes.menus['view/item/context'] as MenuEntry[]).filter((entry) =>
      entry.when?.includes('laceInput'),
    );
    expect([...new Set(onInputs.map((entry) => entry.command))].sort()).toEqual(
      Object.keys(INPUT_ACTIONS).sort(),
    );
    const offered = onInputs.flatMap((entry) =>
      INPUT_ROWS.map(({ wired, viewItem }) => ({
        command: entry.command,
        wired,
        offered: holds(entry.when ?? '', { view: 'laceStacks', viewItem }),
      })),
    );
    expect(offered).toEqual(
      offered.map((each) => ({ ...each, offered: INPUT_ACTIONS[each.command](each.wired) })),
    );
  });

  // VS Code answers a setting no one set with the manifest's default, never
  // with the fallback the code passes, so the two are one value.
  test('declares exactly the settings the extension reads, each with the default it reads', () => {
    const read = new Map<string, unknown>();
    const settings = engineSettings({
      getConfiguration: (section?: string) =>
        ({
          get: (key: string, fallback: unknown) => {
            read.set(`${section}.${key}`, fallback);
            return fallback;
          },
        }) as never,
    });
    settings.binaryPath();
    settings.autoRestart();
    const properties: Record<string, { default: unknown; scope?: string }> =
      contributes.configuration.properties;
    expect(Object.keys(properties)).toEqual([...read.keys()]);
    expect(
      Object.fromEntries(Object.entries(properties).map(([id, p]) => [id, p.default])),
    ).toEqual(Object.fromEntries(read));
    expect(properties['lace.binaryPath'].scope).toBe('machine-overridable');
  });

  // A preview's document is set to its language when it opens, so the
  // language claims no file, and its lines wrap whatever the developer's
  // own word wrap is.
  test('contributes the language a preview opens in, which claims no file and wraps its lines', () => {
    expect(contributes.languages).toEqual([{ id: PREVIEW_LANGUAGE, aliases: ['Lace Plan'] }]);
    expect(contributes.configurationDefaults).toEqual({
      [`[${PREVIEW_LANGUAGE}]`]: { 'editor.wordWrap': 'on' },
    });
  });

  test('runs only in a trusted folder on disk', () => {
    expect(manifest.capabilities.untrustedWorkspaces.supported).toBe(false);
    expect(manifest.capabilities.virtualWorkspaces.supported).toBe(false);
  });
});
