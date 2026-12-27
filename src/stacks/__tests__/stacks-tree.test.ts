import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  CommandExitError,
  type CommandFailure,
  type CommandRun,
  CommandUnobservedError,
  type LaceReason,
} from '@lace-cloud/canvas/engine';
import { describe, expect, test, vi } from 'vitest';
import type * as vscode from 'vscode';
import {
  outsideSignals,
  refreshWithNoChange,
  signedInAs,
} from '../../account/__tests__/fake-outside';
import { createAccount } from '../../account/account';
import { authoringCommands } from '../../commands/authoring-commands';
import {
  failsWith,
  fakeCommands,
  HOME,
  type Invoked,
  refused,
  type Script,
  timesRun,
  VALID_SOURCE,
} from '../../engine/__tests__/fake-commands';
import { createRunnerHost } from '../../engine/runner-host';
import { folder, fsPath, uri } from '../../roots/__tests__/fake-uri';
import type { AuthoringRoot, RootSources } from '../../roots/authoring-roots';
import { createRootState } from '../../state/root-state';
import { Emitter } from '../../vscode/__tests__/fake-emitter';
import { type Button, clicked, titleOf } from '../../vscode/__tests__/fake-messages';
import { fakeQuickPicks } from '../../vscode/__tests__/fake-quick-pick';
import { formAnswerer } from '../../vscode/form-answerer';
import { type OfferActions, offeringPresenter } from '../../vscode/offers';
import { createRunOutput } from '../run-output';
import { stackPick } from '../stack-pick';
import type { Stack, StacksState } from '../stack-rows';
import {
  PREVIEW_SCHEME,
  type Row,
  STACK_COMMANDS,
  STACKS_CHOICE,
  STACKS_STATE,
  stacksTree,
} from '../stacks-tree';
import { fakeTreeView } from './fake-tree-view';
import {
  deploymentRef,
  memento,
  organizationStack,
  PUBLISHED_TREE,
  run,
  runs,
  SENT_TREE,
  stack,
  stacks,
} from './stack-fixtures';

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

// The reads of the stacks deployed from a root (`stack list --source`), not
// the read of the stacks made from a Registry module's version.
const rootListings = (invoked: readonly Invoked[]) =>
  invoked.filter((call) => call.path === 'stack list' && call.args.source !== undefined);

// What the manifest contributes to the Stacks view: its welcomes, each
// selected by its `when`, and its title bar's entries.
const contributes = JSON.parse(
  readFileSync(join(resolve(__dirname, '..', '..', '..'), 'package.json'), 'utf8'),
).contributes as {
  viewsWelcome: { view: string; when?: string; contents: string }[];
  menus: Record<string, { command: string; when?: string }[]>;
};
const welcomesOf = (state: string) =>
  contributes.viewsWelcome.filter(
    (welcome) => welcome.view === 'laceStacks' && welcome.when === `lace.stacks.state == ${state}`,
  );
const linksIn = (contents: string): string[] =>
  [...contents.matchAll(/\(command:([\w.]+)\)/g)].map(([, command]) => command);
const repo = folder('/work/repo');
const prod: AuthoringRoot = { folder: repo, relative: 'infra/prod' };
const staging: AuthoringRoot = { folder: repo, relative: 'infra/staging' };

// What `lace team current` and `lace org current` report with no team
// selected in the organization `acme`: what the view reads beside the lists
// then.
const NONE_SELECTED = {
  'team current': { documents: [{ slug: null, source: null }] },
  'org current': { documents: [{ slug: 'acme', source: 'config' }] },
};

// The Advisories of a preview of a stack no Agent is bound at Preview on,
// with the line `lace stack preview` prints for them.
const NO_AGENT = {
  queue: { manifestation: 'preview', floor: 0.5, entries: [], belowFloor: 0 },
  truncated: false,
  window: null,
  pending: 0,
  bound: 0,
  human: 'Advisories: no Agent is installed and bound at Preview',
};
// A gate no Binding decided, which applies the Run as it is, with the words
// `lace stack preview` prints for its mode and the line it prints for it.
const NO_GATE = {
  mode: 'auto_apply',
  modeWords: 'auto-apply',
  decidedBy: [],
  isAuthoringTimePreview: true,
  bindings: [],
  human: 'Gate: auto-apply — no binding decided',
};
// A preview of prod, planned from the files it sent: one bucket to add, an
// auto-applying gate, no Agent bound.
const PROD_PREVIEW = {
  stack: { id: 'stk_1', slug: 'prod' },
  treeHash: 'h1',
  plan: {
    summary: {
      resourceImport: 0,
      resourceAdd: 1,
      resourceChange: 0,
      resourceDestroy: 0,
      outputChange: 0,
    },
    human: '+ aws_s3_bucket.b',
  },
  resolution: NO_GATE,
  advisories: NO_AGENT,
  planTree: SENT_TREE,
};
const PROD_PREVIEW_TEXT = `Preview of prod (tree h1)\n\n+ aws_s3_bucket.b\n\nGate: auto-apply — no binding decided\n\nAdvisories: no Agent is installed and bound at Preview\n\n${SENT_TREE.human}\n`;
// A preview that plans nothing, made from the files it sent, of the stack `ident`
// names.
const emptyPreview = (ident: { id: string; slug: string }) => ({
  stack: ident,
  treeHash: 'h1',
  plan: {
    summary: {
      resourceImport: 0,
      resourceAdd: 0,
      resourceChange: 0,
      resourceDestroy: 0,
      outputChange: 0,
    },
    human: '',
  },
  resolution: NO_GATE,
  advisories: NO_AGENT,
  planTree: SENT_TREE,
});
const COMPLETED = '2026-09-01T01:00:00Z';
const applyResult = (error: string | null = null) => ({
  type: 'result',
  run: run('run_9', error ? 'apply_failed' : 'apply_succeeded', { completedAt: COMPLETED }),
  summary: {
    resourceImport: 0,
    resourceAdd: 1,
    resourceChange: 0,
    resourceDestroy: 0,
    outputChange: 0,
  },
  error,
});
// A failure document whose message is its reason.
const refusal = (reason: LaceReason, extra: Partial<CommandFailure> = {}) =>
  refused({ reason, message: reason, ...extra });

type Options = {
  scripts: Parameters<typeof fakeCommands>[0];
  root?: AuthoringRoot;
  // What each message the window shows answers, by its text: now, or once
  // the promise settles.
  answers?: Record<string, string | Promise<string>>;
  // What each pick picks, in order: a stack by its slug, a cloud connection
  // by its id, a module by its path in the workspace, any other item by its
  // label.
  picks?: string[];
  // What each input box answers, in order.
  inputs?: string[];
  // The workspace's Terraform files; two module directories by default.
  terraformFiles?: string[];
  // The canvases open in the window, focused or not; the active one by
  // default.
  openCanvases?: AuthoringRoot[];
  // The workspace's folders; one by default.
  folders?: vscode.WorkspaceFolder[];
  // The stacks made from a Registry module's version, which the read of
  // every page of `stack list` finds, or that read's answer to each page it
  // asks for; none by default.
  made?: Stack[] | ((args: Record<string, unknown>) => Script);
  // The tree's account is the window's own over the same commands, which
  // finds what changed outside it when asked, not a stand-in.
  windowAccount?: boolean;
};

type Setup = ReturnType<typeof setup>;

function setup(options: Options) {
  // `stack list` as the test scripts it answers the read of the stacks
  // deployed from a root (`--source`); the read of the stacks made from a
  // Registry module's version answers `made`.
  const { 'stack list': rootList, ...scripts } = options.scripts;
  // The team `platform` is selected, unless the test says otherwise.
  const commands = fakeCommands({
    'team current': { documents: [{ slug: 'platform', source: 'config' }] },
    ...scripts,
    'stack list': (args) =>
      args.source !== undefined
        ? typeof rootList === 'function'
          ? rootList(args)
          : (rootList ?? { documents: [] })
        : typeof options.made === 'function'
          ? options.made(args)
          : { documents: [stacks(...(options.made ?? []))] },
  });
  const mapping = commands.commands;
  let provider: vscode.TreeDataProvider<Row> | undefined;
  const view = {
    description: undefined as string | undefined,
    message: undefined as string | undefined,
    selection: new Emitter<{ selection: Row[] }>(),
    visibility: new Emitter<{ visible: boolean }>(),
    onDidChangeSelection: (l: never) => view.selection.event(l),
    onDidChangeVisibility: (l: never) => view.visibility.event(l),
    dispose: vi.fn(),
  };
  const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>();
  const contexts: unknown[] = [];
  // Each value the view gave `lace.stacks.choice`.
  const choices: unknown[] = [];
  const messages: { level: string; text: string; buttons: string[] }[] = [];
  const answer = (level: string) =>
    vi.fn(async (text: string, ...buttons: Button[]) => {
      messages.push({ level, text, buttons: buttons.map(titleOf) });
      return clicked(buttons, await options.answers?.[text]);
    });
  const channels = new Map<string, string[]>();
  const shownChannels: string[] = [];
  let content: vscode.TextDocumentContentProvider | undefined;
  const opened: string[] = [];
  // Each document the window shows: its URI and language, with the options
  // it is shown with.
  const shown: { document: unknown; options: unknown }[] = [];
  // Each progress the window shows: a notification's title, or the view it
  // is drawn over, and whether its task has ended.
  const progress: {
    title?: string;
    view?: string;
    reports: string[];
    cancel: () => void;
    ended: boolean;
  }[] = [];
  const activeEditor = new Emitter<unknown>();
  // A command line ending in one of the window's integrated terminals.
  const outside = outsideSignals();
  // A change of the workspace's folders, told once `folders` holds them.
  const workspaceFolders = new Emitter<vscode.WorkspaceFoldersChangeEvent>();
  const quickPicks = fakeQuickPicks<{ label: string; stack?: { slug: string }; id?: string }>(
    (items) => {
      const picked = options.picks?.shift();
      return items.find((item) => (item.stack?.slug ?? item.id ?? item.label) === picked);
    },
  );
  const api = {
    window: {
      createTreeView: (_id: string, { treeDataProvider }: { treeDataProvider: never }) => {
        provider = treeDataProvider;
        return view;
      },
      createQuickPick: quickPicks.createQuickPick,
      showInputBox: vi.fn(async () => options.inputs?.shift()),
      withProgress: vi.fn(
        async (
          opts: { title?: string; location: number | { viewId: string } },
          task: (p: never, t: never) => unknown,
        ) => {
          const cancelled = new Emitter<void>();
          const entry = {
            title: opts.title,
            view: typeof opts.location === 'object' ? opts.location.viewId : undefined,
            reports: [] as string[],
            cancel: () => cancelled.fire(),
            ended: false,
          };
          progress.push(entry);
          try {
            return await task(
              {
                report: ({ message }: { message: string }) => entry.reports.push(message),
              } as never,
              { onCancellationRequested: cancelled.event } as never,
            );
          } finally {
            entry.ended = true;
          }
        },
      ),
      showInformationMessage: answer('info'),
      showWarningMessage: answer('warn'),
      showErrorMessage: answer('error'),
      setStatusBarMessage: vi.fn(),
      onDidChangeActiveTextEditor: activeEditor.event,
      onDidEndTerminalShellExecution: outside.window.onDidEndTerminalShellExecution,
      showTextDocument: vi.fn(async (document: unknown, options: unknown) => {
        shown.push({ document, options });
      }),
      createOutputChannel: (name: string) => {
        const lines: string[] = [];
        channels.set(name, lines);
        return {
          appendLine: (line: string) => lines.push(line),
          show: () => shownChannels.push(name),
          dispose: () => {},
        };
      },
    },
    workspace: {
      workspaceFolders: [repo],
      textDocuments: [],
      registerTextDocumentContentProvider: (
        _scheme: string,
        made: vscode.TextDocumentContentProvider,
      ) => {
        content = made;
        return { dispose: () => {} };
      },
      openTextDocument: vi.fn(async (u: { path: string }) => {
        opened.push(String(content?.provideTextDocumentContent(u as never, {} as never)));
        return { uri: u, languageId: 'plaintext' };
      }),
      onDidChangeWorkspaceFolders: workspaceFolders.event,
    },
    languages: {
      setTextDocumentLanguage: vi.fn(async (document: object, languageId: string) => ({
        ...document,
        languageId,
      })),
    },
    commands: {
      registerCommand: (id: string, run: (...args: unknown[]) => Promise<unknown>) => {
        handlers.set(id, run);
        return { dispose: () => {} };
      },
      executeCommand: vi.fn(async (_command: string, key: string, value: unknown) => {
        if (key === STACKS_STATE) contexts.push(value);
        if (key === STACKS_CHOICE) choices.push(value);
      }),
    },
    env: { openExternal: vi.fn(async () => true) },
    Uri: {
      parse: (url: string) => ({ url }),
      from: ({ scheme, path }: { scheme: string; path: string }) => ({ scheme, path }),
    },
    EventEmitter: Emitter,
    ThemeIcon: class {
      constructor(readonly id: string) {}
    },
    TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
    ProgressLocation: { Notification: 15 },
  };
  const offers: OfferActions = {
    signIn: vi.fn(),
    selectOrganization: vi.fn(),
    selectTeam: vi.fn(),
    selectEnvironment: vi.fn(),
    openPortal: vi.fn(),
    install: vi.fn(),
    openRecord: vi.fn(),
  };
  const runOutput = createRunOutput(api.window as never);
  const ran: CommandRun[] = [];
  const rootState = createRootState(memento());
  const active = new Emitter<AuthoringRoot>();
  const panels = {
    tick: vi.fn(),
    onDidChangeActive: (l: (root: AuthoringRoot) => void) => {
      const { dispose } = active.event(l);
      return dispose;
    },
  };
  // Each search of the workspace for its Terraform files.
  const terraformFiles = vi.fn(async () =>
    (
      options.terraformFiles ?? [
        '/work/repo/infra/prod/main.tf',
        '/work/repo/infra/staging/main.tf',
      ]
    ).map((path) => uri(path)),
  );
  const sources: RootSources = {
    folders: () => options.folders ?? [repo],
    activeCanvas: () => options.root,
    openCanvases: () => options.openCanvases ?? (options.root ? [options.root] : []),
    activeTerraformDirectory: () => undefined,
    terraformFiles,
    pick: async (roots) => {
      const relative = options.picks?.shift();
      return roots.find((r) => r.relative === relative);
    },
  };
  const account = new Emitter<void>();
  const report = vi.fn();
  // The stand-in account finds no change when asked to read itself.
  const standIn = {
    onDidChange: (l: () => void) => account.event(l).dispose,
    refreshWith: refreshWithNoChange(),
  };
  const windowAccount = options.windowAccount
    ? createAccount(mapping, { window: outside.window } as never, report)
    : undefined;
  const runner = createRunnerHost({
    commands: () => mapping.anywhere(),
    presenter: offeringPresenter({
      api: api as never,
      actions: offers,
      confirm: async () => true,
      // The palette's Validate, built below over the same commands.
      validate: (root) => modules.validate(root),
      sources,
      report: vi.fn(),
    }),
    answerer: formAnswerer({ api: api as never, commands: mapping, offers, sources, report }),
    onRunLog: (line, made) => {
      ran.push(made);
      runOutput.append(line, made);
    },
  });
  // The palette's module commands over the same commands, whose Validate a
  // notice about a root offers.
  const log = {
    lines: [] as string[],
    appendLine: (line: string) => log.lines.push(line),
    show: vi.fn(),
  };
  const modules = authoringCommands({
    api: api as never,
    sources,
    operations: { save: vi.fn(), generate: vi.fn(), held: () => false },
    commands: mapping,
    log,
    offers,
    runner,
  });
  const tree = stacksTree({
    api: api as never,
    commands: mapping,
    runner,
    runOutput,
    account: windowAccount ?? standIn,
    offers,
    rootState,
    panels,
    sources,
    pickStack: stackPick({ api: api as never, commands: mapping, rootState, sources, offers }),
    validate: modules.validate,
    report,
  });
  const children = async (row?: Row) => (await provider?.getChildren(row)) ?? [];
  // What each change of the tree's data named: the rows to redraw, or
  // `undefined` for the whole tree.
  const redrawn: (Row | Row[] | undefined)[] = [];
  provider?.onDidChangeTreeData?.((rows) => {
    redrawn.push(rows as Row | Row[] | undefined);
  });
  const item = (row: Row) => provider?.getTreeItem(row) as vscode.TreeItem;
  // The tree as VS Code holds it, over the provider the view was given.
  const shownTree = () => fakeTreeView(provider as vscode.TreeDataProvider<Row>);
  const command = (id: string, ...args: unknown[]) => handlers.get(id)?.(...args);
  return {
    api,
    commands,
    view,
    tree,
    children,
    item,
    shownTree,
    command,
    contexts,
    choices,
    messages,
    picks: quickPicks.picks,
    channels,
    shownChannels,
    opened,
    shown,
    progress,
    offers,
    runner,
    ran,
    rootState,
    panels,
    active,
    account,
    standIn,
    report,
    redrawn,
    log,
    terraformFiles,
    workspaceFolders,
    terminal: outside,
  };
}

// What `module validate` reports for a root: its verdict and diagnostics.
// A loss report stops at its verdict, so what its run never reached (the
// deviation, Terraform's validate, the resolved children) is absent.
const validation = (root: string, diagnostics: object[]) => ({
  root,
  treeHash: 'h',
  verdict: 'lossy',
  residuals: [],
  exitClass: 'parse',
  diagnostics,
});

describe('the stacks of the current root', () => {
  test('are listed from stack list --source, and the view names the root', async () => {
    const t = setup({
      root: prod,
      scripts: {
        'stack list': { documents: [stacks(stack('stk_1', 'prod'), stack('stk_2', 'qa'))] },
      },
    });
    const rows = await t.children();

    expect(t.commands.invoked.map((c) => [c.path, c.args])).toEqual([
      ['stack list', { source: fsPath('/work/repo/infra/prod') }],
      ['stack list', { limit: 500 }],
      ['team current', {}],
    ]);
    expect(t.view.description).toBe('infra/prod · platform');
    expect(t.contexts).toEqual(['stacks']);
    expect(rows.map((row) => t.item(row).label)).toEqual(['Prod', 'Qa']);
    expect(t.item(rows[0])).toMatchObject({
      description: 'prod · platform (production)',
      contextValue: 'laceStack',
      collapsibleState: 1,
      iconPath: { id: 'layers' },
    });
  });

  test('a stack expands to its recent runs, each row saying whether its run ended; a run with a page offers it', async () => {
    const t = setup({
      root: prod,
      scripts: {
        'stack list': { documents: [stacks(stack('stk_1', 'prod'))] },
        'run list': {
          documents: [
            runs(
              run('run_1', 'apply_succeeded', {
                completedAt: COMPLETED,
                url: 'https://portal/o/t/stacks/stk_1/runs/run_1',
              }),
              run('run_2', 'applying'),
            ),
          ],
        },
      },
    });
    const [prodRow] = await t.children();
    const runRows = await t.children(prodRow);

    expect(t.commands.invoked.at(-1)).toMatchObject({
      path: 'run list',
      args: { stack: 'stk_1', limit: 10 },
    });
    expect(runRows.map((row) => t.item(row))).toMatchObject([
      {
        label: 'apply Run · run_1',
        description: 'applied · +1 ~2',
        contextValue: 'laceRun ended portal',
        iconPath: { id: 'pass-filled' },
      },
      {
        label: 'apply Run · run_2',
        contextValue: 'laceRun running',
        iconPath: { id: 'sync~spin' },
      },
    ]);

    await t.command(STACK_COMMANDS.openInPortal, runRows[0]);
    expect(t.api.env.openExternal).toHaveBeenCalledWith({
      url: 'https://portal/o/t/stacks/stk_1/runs/run_1',
    });
  });

  test("a stack whose runs' list ended before it finished shows a row that says to list them again", async () => {
    const t = setup({
      root: prod,
      scripts: {
        'stack list': { documents: [stacks(stack('stk_1', 'prod'))] },
        'run list': { fails: new CommandUnobservedError('run list') },
      },
    });
    const [prodRow] = await t.children();
    const runRows = await t.children(prodRow);

    expect(runRows.map((row) => t.item(row))).toMatchObject([
      {
        label: "the engine's stream ended before `lace run list` exited; run it again",
        iconPath: { id: 'error' },
      },
    ]);
  });

  test('turning to a canvas whose folder has left the workspace leaves the view on its root', async () => {
    const api = folder('/work/api', 0);
    const web = folder('/work/web', 1);
    const t = setup({
      folders: [api],
      terraformFiles: ['/work/api/infra/prod/main.tf'],
      scripts: { 'stack list': { documents: [stacks()] } },
    });
    await t.children();
    expect(t.view.description).toBe('infra/prod · platform');

    t.active.fire({ folder: web, relative: 'infra/prod' });
    await settled();
    expect(t.redrawn).toEqual([]);
    await t.command(STACK_COMMANDS.refresh);
    await settled();
    expect(t.view.description).toBe('infra/prod · platform');
    // Each read: the root's stacks, the stacks made from a version, the team.
    expect(t.commands.invoked.map((c) => c.args)).toEqual([
      { source: fsPath('/work/api/infra/prod') },
      { limit: 500 },
      {},
      { source: fsPath('/work/api/infra/prod') },
      { limit: 500 },
      {},
    ]);
  });

  // Catches a header that names nothing with no team selected, which leaves
  // the developer no word of whose stacks the view lists, or one that names
  // the organization as if it were a team.
  test('names the team its stacks are listed for beside the root, and the organization when no team is selected', async () => {
    const t = setup({
      root: prod,
      scripts: {
        'stack list': { documents: [stacks(stack('stk_1', 'prod'))] },
        'team current': { documents: [{ slug: 'data', source: 'env' }] },
      },
    });
    await t.children();
    expect(t.view.description).toBe('infra/prod · data');

    const none = setup({
      root: prod,
      scripts: { 'stack list': { documents: [stacks()] }, ...NONE_SELECTED },
    });
    await none.children();
    expect(none.view.description).toBe('infra/prod · organization acme');
  });

  // The stacks `lace stack list` lists with no team selected, as its golden
  // has them: one of a team's deployment, and an administration stack of the
  // organization, in no deployment.
  const ofPlatform = stack('stk_1', 'web');
  const ofOrganization = organizationStack('stk_2', 'shared');

  // Catches a view that refuses to list with no team selected, rows that do
  // not say the deployment each stack lies in where the list spans the
  // organization, an administration stack named as a team's, and a read
  // beside the lists to name them.
  test('with no team selected, lists what stack list answers, each row saying where its stack lies: its team and environment, or the organization', async () => {
    const t = setup({
      root: prod,
      scripts: {
        'stack list': { documents: [stacks(ofPlatform, ofOrganization)] },
        ...NONE_SELECTED,
      },
    });
    const rows = await t.children();

    expect(t.contexts).toEqual(['stacks']);
    expect(rows.map((row) => t.item(row))).toMatchObject([
      { label: 'Web', description: 'web · platform (production)' },
      { label: 'Shared', description: 'shared · Belongs to the organization' },
    ]);
    const tooltipOf = (row: Row) => String(t.item(row).tooltip).split('\n');
    expect(tooltipOf(rows[0])).toContain('Team: platform');
    expect(tooltipOf(rows[0])).toContain('Environment: production');
    expect(tooltipOf(rows[1])).toContain('Team: Belongs to the organization');
    // One read of the selection and the organization beside the lists.
    expect(t.commands.invoked.map((c) => [c.path, c.args])).toEqual([
      ['stack list', { source: fsPath('/work/repo/infra/prod') }],
      ['stack list', { limit: 500 }],
      ['team current', {}],
      ['org current', {}],
    ]);
  });

  // A team deploys a module to its deployment in each of its environments,
  // a stack of one slug in each. Catches the two rows drawn alike with the
  // team selected, where only the environment tells them apart.
  test("with a team selected, its deployments' stacks of one slug are told apart by their environments", async () => {
    const t = setup({
      root: prod,
      scripts: {
        'stack list': {
          documents: [
            stacks(stack('stk_1', 'web'), {
              ...stack('stk_3', 'web'),
              deploymentId: 'dep_platform_staging',
              environment: 'staging',
            }),
          ],
        },
      },
    });
    const rows = await t.children();
    expect(rows.map((row) => t.item(row).description)).toEqual([
      'web · platform (production)',
      'web · platform (staging)',
    ]);
  });

  // Each row names its deployment from the stack itself. Catches a row
  // whose words follow the selection rather than the stack, and a redraw of
  // a row whose stack did not change.
  test('a row names its deployment whatever team is selected: selecting a team changes the header and redraws no row', async () => {
    let selected: string | null = null;
    const t = setup({
      root: prod,
      scripts: {
        'stack list': { documents: [stacks(ofPlatform)] },
        ...NONE_SELECTED,
        'team current': () => ({
          documents: [
            selected === null ? { slug: null, source: null } : { slug: selected, source: 'config' },
          ],
        }),
      },
    });
    const [row] = await t.children();
    expect(t.item(row).description).toBe('web · platform (production)');
    expect(t.view.description).toBe('infra/prod · organization acme');

    selected = 'platform';
    t.account.fire();
    await settled();
    expect(t.redrawn).toEqual([]);
    expect(t.item(row).description).toBe('web · platform (production)');
    expect(t.view.description).toBe('infra/prod · platform');
  });

  test('follows the canvas the developer turns to, which changes no stack and tells no canvas', async () => {
    const t = setup({ root: prod, scripts: { 'stack list': { documents: [stacks()] } } });
    await t.children();
    t.active.fire(staging);
    await settled();
    expect(t.redrawn).toEqual([undefined]);
    expect(t.panels.tick).not.toHaveBeenCalled();
    await t.children();
    expect(t.view.description).toBe('infra/staging · platform');
    expect(rootListings(t.commands.invoked).at(-1)?.args).toEqual({
      source: fsPath('/work/repo/infra/staging'),
    });
  });

  test('a read of the whole tree reads the runs of every stack it holds runs of at once, and waits for the slowest', async () => {
    const answers: (() => void)[] = [];
    let lists = 0;
    const t = setup({
      root: prod,
      scripts: {
        'stack list': {
          documents: [stacks(stack('stk_1', 'prod'), stack('stk_2', 'qa'), stack('stk_3', 'dev'))],
        },
        'run list': () =>
          lists++ < 3
            ? { documents: [runs(run('run_1', 'applying'))] }
            : new Promise<Script>((resolve) => {
                answers.push(() => resolve({ documents: [runs(run('run_1', 'apply_succeeded'))] }));
              }),
      },
    });
    const rows = await t.children();
    for (const row of rows) await t.children(row);

    void t.command(STACK_COMMANDS.refresh);
    await settled();
    expect(timesRun(t.commands.invoked, 'run list')).toBe(6);
    expect(answers).toHaveLength(3);
    expect(t.redrawn).toEqual([]);

    for (const answered of answers.slice(0, 2)) answered();
    await settled();
    expect(t.redrawn).toEqual([]);
    answers[2]();
    await settled();
    expect(t.redrawn).toEqual([rows]);
  });

  // A read of the whole tree whose second answer is `next`: each read after
  // the first lists the stacks `next` gives and their runs `runsOf` gives.
  function rereadTo(
    first: Stack[],
    next: () => Stack[],
    runsOf: (read: number) => ReturnType<typeof runs> = () => runs(run('run_1', 'applying')),
  ) {
    let lists = 0;
    let runLists = 0;
    return setup({
      root: prod,
      scripts: {
        'stack list': () => ({ documents: [stacks(...(lists++ === 0 ? first : next()))] }),
        'run list': () => ({ documents: [runsOf(runLists++)] }),
      },
    });
  }
  const drifted = (id: string, slug: string) => ({
    ...stack(id, slug),
    lastDriftStatus: 'DRIFTED',
    lastDriftCount: 1,
  });

  test("a read of the whole tree whose answer changes one stack's look redraws that row alone, the object the view holds", async () => {
    const t = rereadTo([stack('stk_1', 'prod'), drifted('stk_2', 'qa')], () => [
      stack('stk_1', 'prod'),
      { ...stack('stk_2', 'qa'), lastDriftStatus: 'IN_SYNC' },
    ]);
    const [, qa] = await t.children();
    expect(t.item(qa).description).toBe('qa · platform (production) · drift drifted (1)');

    await t.command(STACK_COMMANDS.refresh);
    await settled();
    expect(t.redrawn).toEqual([[qa]]);
    expect(t.item(qa).description).toBe('qa · platform (production) · drift in_sync');
  });

  test('a stack named as its slug draws it once, keeps its id over a read, and is redrawn with the slug beside the name a later read gives it', async () => {
    let name = 'prod';
    const named = () => ({ ...stack('stk_1', 'prod'), name });
    const t = rereadTo([named()], () => [named()]);
    const [row] = await t.children();
    const id = t.item(row).id;
    expect(t.item(row)).toMatchObject({ label: 'prod', description: 'platform (production)' });
    expect(String(t.item(row).tooltip).split('\n')[0]).toBe('Stack: prod');

    await t.command(STACK_COMMANDS.refresh);
    await settled();
    expect(t.item(row).id).toBe(id);
    expect(t.redrawn).toEqual([]);

    name = 'Prod';
    await t.command(STACK_COMMANDS.refresh);
    await settled();
    expect(t.redrawn).toEqual([[row]]);
    expect(t.item(row)).toMatchObject({
      id,
      label: 'Prod',
      description: 'prod · platform (production)',
    });
    expect(String(t.item(row).tooltip).split('\n')[0]).toBe('Stack: Prod (prod)');
  });

  test("a read of the whole tree whose answer changes a held stack's runs redraws that stack's row alone", async () => {
    const t = rereadTo(
      [stack('stk_1', 'prod'), stack('stk_2', 'qa')],
      () => [stack('stk_1', 'prod'), stack('stk_2', 'qa')],
      (read) =>
        read < 3
          ? runs(run('run_1', 'applying'))
          : runs(run('run_1', 'apply_succeeded', { completedAt: COMPLETED })),
    );
    const [prodRow, qaRow] = await t.children();
    await t.children(prodRow);
    await t.children(qaRow);

    await t.command(STACK_COMMANDS.refresh);
    await settled();
    expect(t.redrawn).toEqual([[qaRow]]);
    const [qaRun] = await t.children(qaRow);
    expect(t.item(qaRun).contextValue).toBe('laceRun ended');
  });

  test('a stack expanded while a read of the whole tree is under way keeps its runs, and a later read that changes them redraws its row with them', async () => {
    let releasePrimary: () => void = () => {};
    const primaryLater = new Promise<Script>((resolve) => {
      releasePrimary = () => resolve({ documents: [runs(run('run_1', 'applying'))] });
    });
    const calls = { stk_1: 0, stk_2: 0 };
    const t = setup({
      root: prod,
      scripts: {
        'stack list': { documents: [stacks(stack('stk_1', 'prod'), stack('stk_2', 'qa'))] },
        'run list': (args) => {
          if (args.stack === 'stk_1') {
            return calls.stk_1++ === 0
              ? { documents: [runs(run('run_1', 'applying'))] }
              : primaryLater;
          }
          return calls.stk_2++ === 0
            ? { documents: [runs(run('run_2', 'applying'))] }
            : { documents: [runs(run('run_2', 'apply_succeeded', { completedAt: COMPLETED }))] };
        },
      },
    });
    const [prodRow, qaRow] = await t.children();
    await t.children(prodRow);

    void t.command(STACK_COMMANDS.refresh);
    await settled();
    const [qaRun] = await t.children(qaRow);
    expect(t.item(qaRun).contextValue).toBe('laceRun running');
    releasePrimary();
    await settled();

    await t.command(STACK_COMMANDS.refresh);
    await settled();
    expect(calls.stk_2).toBe(2);
    expect(t.redrawn.at(-1)).toEqual([qaRow]);
    const [qaRunNow] = await t.children(qaRow);
    expect(t.item(qaRunNow).contextValue).toBe('laceRun ended');
  });

  test("a stack that leaves the list while its runs' first read is under way, and comes back, has its runs read again, not that read's", async () => {
    const release: Record<string, () => void> = {};
    const held = (key: string, documents: object[]) =>
      new Promise<Script>((resolve) => {
        release[key] = () => resolve({ documents });
      });
    const listsOf = [['stk_1', 'stk_2'], ['stk_1'], ['stk_1', 'stk_2']];
    let lists = 0;
    const calls = { stk_1: 0, stk_2: 0 };
    const t = setup({
      root: prod,
      scripts: {
        'stack list': () => ({
          documents: [stacks(...listsOf[Math.min(lists++, 2)].map((id) => stack(id, id)))],
        }),
        'run list': (args) => {
          if (args.stack === 'stk_1') {
            return calls.stk_1++ < 2
              ? { documents: [runs(run('run_1', 'applying'))] }
              : held('stk_1', [runs(run('run_1', 'applying'))]);
          }
          return calls.stk_2++ === 0
            ? held('stk_2', [runs(run('run_old', 'applying'))])
            : { documents: [runs(run('run_new', 'apply_succeeded', { completedAt: COMPLETED }))] };
        },
      },
    });
    const [first, second] = await t.children();
    await t.children(first);
    void t.children(second);

    await t.command(STACK_COMMANDS.refresh);
    await settled();
    void t.command(STACK_COMMANDS.refresh);
    await settled();
    release.stk_2();
    await settled();
    release.stk_1();
    await settled();

    const [, back] = await t.children();
    const [backRun] = await t.children(back);
    expect(calls.stk_2).toBe(2);
    expect(t.item(backRun)).toMatchObject({
      label: 'apply Run · run_new',
      contextValue: 'laceRun ended',
    });
  });

  test('a read of the whole tree that changes nothing redraws nothing, and tells the canvas its reads are stale', async () => {
    const t = rereadTo([stack('stk_1', 'prod')], () => [stack('stk_1', 'prod')]);
    const [row] = await t.children();
    await t.children(row);

    await t.command(STACK_COMMANDS.refresh);
    await settled();
    expect(rootListings(t.commands.invoked)).toHaveLength(2);
    expect(t.redrawn).toEqual([]);
    expect(t.panels.tick.mock.calls).toEqual([[prod]]);
  });

  test.each([
    ['adds a stack', () => [stack('stk_1', 'prod'), stack('stk_2', 'qa')]],
    ['removes one', () => []],
  ])('a read of the whole tree that %s redraws the whole tree', async (_, next) => {
    const t = rereadTo([stack('stk_1', 'prod')], next);
    await t.children();

    await t.command(STACK_COMMANDS.refresh);
    await settled();
    expect(t.redrawn).toEqual([undefined]);
  });

  test('of two reads under way at once, the one started later is what the view holds and draws, whichever answers last', async () => {
    type Listed = ReturnType<typeof stacks>;
    const answers: ((listed: Listed) => void)[] = [];
    let lists = 0;
    const t = setup({
      root: prod,
      scripts: {
        'stack list': () =>
          lists++ === 0
            ? { documents: [stacks(stack('stk_1', 'prod'))] }
            : new Promise<Script>((resolve) => {
                answers.push((listed) => resolve({ documents: [listed] }));
              }),
      },
    });
    const tree = t.shownTree();
    await tree.show();
    void t.command(STACK_COMMANDS.refresh);
    await settled();
    void t.command(STACK_COMMANDS.refresh);
    await settled();

    const [older, later] = answers;
    later(stacks(stack('stk_3', 'later')));
    await settled();
    await tree.answered();
    older(stacks(stack('stk_2', 'older')));
    await settled();
    await tree.answered();

    const slugOf = (row: unknown) => (row as Extract<Row, { kind: 'stack' }>).stack.slug;
    expect((await t.children()).map(slugOf)).toEqual(['later']);
    expect(tree.drawn().map((handle) => slugOf(tree.argument(handle)))).toEqual(['later']);
    expect(t.redrawn).toEqual([undefined]);
  });

  test("in a workspace of several folders, the view names its root as the root's canvas tab is titled", async () => {
    const api = folder('/work/api', 0);
    const web = folder('/work/web', 1);
    const t = setup({
      root: { folder: api, relative: 'infra/prod' },
      folders: [api, web],
      terraformFiles: ['/work/api/infra/prod/main.tf', '/work/web/infra/prod/main.tf'],
      scripts: { 'stack list': { documents: [stacks()] } },
    });
    await t.children();
    expect(t.view.description).toBe('api/infra/prod · platform');
  });

  test("when the workspace's folders change, the view names its root by the folders open now, and finds another when its root's folder left", async () => {
    const api = folder('/work/api', 0);
    const web = folder('/work/web', 1);
    const folders = [api];
    const t = setup({
      folders,
      terraformFiles: ['/work/api/infra/prod/main.tf', '/work/web/infra/prod/main.tf'],
      scripts: { 'stack list': { documents: [stacks()] } },
    });
    await t.children();
    expect(t.view.description).toBe('infra/prod · platform');

    folders.push(web);
    t.workspaceFolders.fire({ added: [web], removed: [] });
    await settled();
    expect(t.redrawn).toEqual([]);
    expect(t.view.description).toBe('api/infra/prod · platform');

    t.active.fire({ folder: web, relative: 'infra/prod' });
    await settled();
    await t.children();
    expect(t.view.description).toBe('web/infra/prod · platform');

    folders.pop();
    t.workspaceFolders.fire({ added: [], removed: [web] });
    await settled();
    expect(t.redrawn).toEqual([undefined, undefined]);
    await t.children();
    expect(t.view.description).toBe('infra/prod · platform');
    // Each read: the root's stacks, the stacks made from a version, the team.
    expect(t.commands.invoked.map((c) => c.args)).toEqual([
      { source: fsPath('/work/api/infra/prod') },
      { limit: 500 },
      {},
      { source: fsPath('/work/api/infra/prod') },
      { limit: 500 },
      {},
      { source: fsPath('/work/web/infra/prod') },
      { limit: 500 },
      {},
      { source: fsPath('/work/api/infra/prod') },
      { limit: 500 },
      {},
    ]);
  });

  test('with several modules and none focused, the view offers the pick; the pick shows the chosen root', async () => {
    const t = setup({
      scripts: { 'stack list': { documents: [stacks()] } },
      picks: ['infra/staging'],
    });
    expect(await t.children()).toEqual([]);
    expect(t.contexts).toEqual(['severalModules']);
    expect(t.commands.invoked).toEqual([]);

    await t.command(STACK_COMMANDS.chooseModule);
    await t.children();
    expect(t.view.description).toBe('infra/staging · platform');
    expect(t.contexts.at(-1)).toBe('noStack');
  });

  test.each<[string, Omit<Options, 'scripts'>, string, string, string[]]>([
    [
      'no folder is open',
      { folders: [] },
      'noFolder',
      'No folder is open. Open the folder that holds the module to see the stacks deployed from it.\n[Open Folder](command:workbench.action.files.openFolder)',
      ['workbench.action.files.openFolder'],
    ],
    [
      'no directory holds a module',
      { terraformFiles: [] },
      'noModule',
      'No directory in this workspace holds a module yet. Start one on the canvas.\n[Open Canvas](command:lace.openCanvas)',
      ['lace.openCanvas'],
    ],
    [
      'several directories hold one',
      {},
      'severalModules',
      'Several directories in this workspace hold a module. Choose one to see the stacks deployed from it.\n[Choose Module](command:lace.stacks.chooseModule)',
      ['lace.stacks.chooseModule'],
    ],
  ])('with no root to name because %s, the view shows that reason’s welcome and lists nothing', async (_why, over, state, contents, links) => {
    const t = setup({ scripts: {}, ...over });
    expect(await t.children()).toEqual([]);
    expect(t.contexts).toEqual([state]);
    expect(t.commands.invoked).toEqual([]);
    expect(t.view.description).toBeUndefined();

    const welcomes = welcomesOf(state);
    expect(welcomes).toHaveLength(1);
    expect(welcomes[0].contents).toBe(contents);
    expect(linksIn(welcomes[0].contents)).toEqual(links);
  });

  test('no welcome of the view is selected by a state it does not have', () => {
    expect(contributes.viewsWelcome.filter((welcome) => welcome.when?.includes('noRoot'))).toEqual(
      [],
    );
  });

  test('with no module yet, the canvas the developer opens is the root the view follows', async () => {
    const t = setup({ scripts: { 'stack list': { documents: [stacks()] } }, terraformFiles: [] });
    await t.children();
    expect(t.contexts).toEqual(['noModule']);

    t.active.fire({ folder: repo, relative: '' });
    await settled();
    expect(t.redrawn).toEqual([undefined]);
    await t.children();
    expect(t.view.description).toBe('repo · platform');
    expect(t.commands.invoked.map((c) => [c.path, c.args])).toEqual([
      ['stack list', { source: fsPath('/work/repo') }],
      ['stack list', { limit: 500 }],
      ['team current', {}],
    ]);
  });

  test('each read of the tree searches the workspace for Terraform once, with a root or without', async () => {
    const listed = { 'stack list': { documents: [stacks()] } };
    const rootless = setup({ scripts: listed });
    await rootless.children();
    expect(rootless.contexts).toEqual(['severalModules']);
    expect(rootless.terraformFiles).toHaveBeenCalledOnce();

    const rooted = setup({ root: prod, scripts: listed });
    await rooted.children();
    await rooted.command(STACK_COMMANDS.refresh);
    await settled();
    expect(rooted.terraformFiles).toHaveBeenCalledTimes(2);
  });

  test('Show Stacks of a Module is in the title bar while more than one module is there to choose among, read on each read', async () => {
    const [title, ...more] = contributes.menus['view/title'].filter(
      (entry) => entry.command === STACK_COMMANDS.chooseModule,
    );
    expect(more).toEqual([]);
    expect(title.when).toBe('view == laceStacks && lace.stacks.choice');

    const listed = { 'stack list': { documents: [stacks()] } };
    const none = setup({ scripts: listed, terraformFiles: [] });
    await none.children();
    expect(none.choices).toEqual([false]);

    const one = setup({
      root: prod,
      scripts: listed,
      terraformFiles: ['/work/repo/infra/prod/main.tf'],
    });
    await one.children();
    await one.command(STACK_COMMANDS.refresh);
    await settled();
    expect(one.choices).toEqual([false, false]);

    const two = setup({ root: prod, scripts: listed });
    await two.children();
    expect(two.choices).toEqual([true]);

    // A canvas focused on a directory with no Terraform, beside one that
    // holds Terraform, is a second module to choose.
    const beside = setup({
      root: { folder: repo, relative: 'infra/new' },
      scripts: listed,
      terraformFiles: ['/work/repo/infra/prod/main.tf'],
    });
    await beside.children();
    expect(beside.choices).toEqual([true]);
  });

  const fresh: AuthoringRoot = { folder: repo, relative: 'infra/new' };

  test('with no canvas focused, names the canvas open on a directory that holds no Terraform', async () => {
    const t = setup({
      scripts: { 'stack list': { documents: [stacks()] } },
      terraformFiles: [],
      openCanvases: [fresh],
    });
    await t.children();
    expect(t.view.description).toBe('infra/new · platform');
    expect(t.commands.invoked.map((c) => [c.path, c.args])).toEqual([
      ['stack list', { source: fsPath('/work/repo/infra/new') }],
      ['stack list', { limit: 500 }],
      ['team current', {}],
    ]);
  });

  test('Show Stacks of a Module, with only a canvas open on a directory that holds no Terraform, names that root and says nothing', async () => {
    const t = setup({
      scripts: { 'stack list': { documents: [stacks()] } },
      terraformFiles: [],
      openCanvases: [fresh],
    });
    await t.command(STACK_COMMANDS.chooseModule);
    await t.children();
    expect(t.messages).toEqual([]);
    expect(t.view.description).toBe('infra/new · platform');
    expect(rootListings(t.commands.invoked).at(-1)?.args).toEqual({
      source: fsPath('/work/repo/infra/new'),
    });
  });
});

describe('a stack command from the palette with no root named', () => {
  test.each([
    [STACK_COMMANDS.preview, 'preview a stack of'],
    [STACK_COMMANDS.apply, 'apply a stack of'],
    [STACK_COMMANDS.scan, 'scan a stack of'],
    [STACK_COMMANDS.chooseModule, 'show the stacks of'],
  ])('%s, in a workspace with no Terraform, says why and runs nothing', async (id, verb) => {
    const t = setup({ scripts: {}, terraformFiles: [] });
    await t.command(id);
    await settled();
    expect(t.messages).toEqual([
      {
        level: 'info',
        text: `No module to ${verb}: no directory under this workspace holds Terraform files and no canvas is open. Start one with Lace: Open Canvas.`,
        buttons: [],
      },
    ]);
    expect(t.commands.invoked).toEqual([]);
  });

  test.each([
    STACK_COMMANDS.preview,
    STACK_COMMANDS.apply,
    STACK_COMMANDS.scan,
  ])('%s on a module with no stack says so and how one is created, and leaves no pick open', async (id) => {
    const t = setup({ root: prod, scripts: { 'stack list': { documents: [stacks()] } } });
    await t.command(id);
    await settled();
    expect(t.messages).toEqual([
      {
        level: 'info',
        text: 'No stack is deployed from infra/prod yet. Create one in the Stacks view.',
        buttons: [],
      },
    ]);
    expect(t.picks).toMatchObject([{ visible: false, items: [] }]);
    // Each stack names its own deployment: the pick reads the list alone.
    expect(t.commands.paths()).toEqual(['stack list']);
  });

  test.each([
    STACK_COMMANDS.preview,
    STACK_COMMANDS.apply,
    STACK_COMMANDS.scan,
    STACK_COMMANDS.chooseModule,
  ])('%s, when the developer dismisses the pick of a module, says nothing and runs nothing', async (id) => {
    const t = setup({ scripts: {}, picks: [] });
    await t.command(id);
    await settled();
    expect(t.messages).toEqual([]);
    expect(t.commands.invoked).toEqual([]);
  });
});

describe('when the stacks cannot be listed', () => {
  const stateFor = async (scripts: Options['scripts']) => {
    const t = setup({ root: prod, scripts });
    await t.children();
    return t;
  };

  test('each refusal shows the welcome its reason names', async () => {
    expect((await stateFor({ 'stack list': refusal('unauthenticated') })).contexts).toEqual([
      'signedOut',
    ]);
    expect((await stateFor({ 'stack list': refusal('no_organization') })).contexts).toEqual([
      'noOrganization',
    ]);
  });

  // Catches a state the view sets that no welcome of the manifest is
  // selected by, which leaves the view blank, and a welcome of the manifest
  // for a state the view never sets.
  test('every welcome the manifest contributes is for a state the view sets, and each such state has one', () => {
    // Every state of the view but the one that lists stacks, which shows
    // no welcome.
    const welcomed: Record<Exclude<StacksState, 'stacks'>, true> = {
      noFolder: true,
      noModule: true,
      severalModules: true,
      signedOut: true,
      noOrganization: true,
      noStack: true,
      failed: true,
    };
    const states = contributes.viewsWelcome
      .filter((welcome) => welcome.view === 'laceStacks' && welcome.when !== '!lace.stacks.state')
      .map((welcome) => welcome.when);
    expect(states).toEqual(Object.keys(welcomed).map((state) => `lace.stacks.state == ${state}`));
  });

  // With no team selected in an organization that has none, `stack list`
  // lists the organization's own stacks for an org admin, and none for
  // anyone else. Catches a view that asks for a team where the organization
  // has none to select.
  test('an organization with no team lists as any other with no team selected: its own stacks, or none yet', async () => {
    const admin = await stateFor({
      'stack list': { documents: [stacks(organizationStack('stk_2', 'shared'))] },
      ...NONE_SELECTED,
    });
    expect(admin.contexts).toEqual(['stacks']);
    const [row] = await admin.children();
    expect(admin.item(row).description).toBe('shared · Belongs to the organization');

    const member = await stateFor({ 'stack list': { documents: [stacks()] }, ...NONE_SELECTED });
    expect(member.contexts).toEqual(['noStack']);
  });

  test('a read that fails before the stacks are listed, for a root the view turned to, holds no stack of the root it left and says why', async () => {
    const t = setup({
      root: prod,
      scripts: { 'stack list': { documents: [stacks(stack('stk_1', 'prod'))] } },
    });
    expect(await t.children()).toHaveLength(1);

    t.terraformFiles.mockRejectedValueOnce(new Error('the workspace could not be searched'));
    t.active.fire(staging);
    await settled();

    expect(t.redrawn).toEqual([undefined]);
    expect(await t.children()).toEqual([]);
    expect(t.view.description).toBe('infra/staging');
    expect(t.contexts.at(-1)).toBe('failed');
    expect(t.view.message).toBe('the workspace could not be searched');
  });

  test('any other failure says its message, and is read again after a change of account', async () => {
    const t = await stateFor({ 'stack list': refusal('unspecified') });
    expect(t.contexts).toEqual(['failed']);
    expect(t.view.message).toBe('unspecified');

    t.account.fire();
    await settled();
    expect(rootListings(t.commands.invoked)).toHaveLength(2);
    expect(t.redrawn).toEqual([]);
  });
});

describe('Create Stack', () => {
  const connections = {
    items: [
      {
        id: 'conn_1',
        name: 'AWS prod',
        deploymentId: 'dep_platform_production',
        cloud: 'aws',
        kind: 'deployment',
        account: { cloud: 'aws', id: '123456789012' },
        host: null,
        status: 'connected',
        status_reason: null,
        created_at: '2026-09-01T00:00:00Z',
        updated_at: '2026-09-01T00:00:00Z',
        metadata: {},
      },
    ],
    createUrl: 'https://portal/connections/new',
  };

  test('is the one action of the welcome a root with no stack shows', async () => {
    const t = setup({ root: prod, scripts: { 'stack list': { documents: [stacks()] } } });
    await t.children();
    expect(t.contexts).toEqual(['noStack']);
    const [welcome] = welcomesOf('noStack');
    expect(welcome.contents).toBe(
      'No stack is deployed from this module yet.\n[Create Stack](command:lace.stacks.create)',
    );
    expect(linksIn(welcome.contents)).toEqual([STACK_COMMANDS.create]);
  });

  test("runs the package's stack create in the view's root with the slug and connection the form asks for, under a progress notification until its run ends, and the view then lists the stack", async () => {
    let created = false;
    const t = setup({
      root: prod,
      scripts: {
        'stack list': () => ({ documents: [created ? stacks(stack('stk_9', 'prod')) : stacks()] }),
        'connection list': { documents: [connections] },
        'stack validate': { documents: [VALID_SOURCE] },
        'stack create': { held: true },
      },
      inputs: ['prod'],
      picks: ['conn_1'],
    });
    await t.children();
    let done = false;
    const creating = t.command(STACK_COMMANDS.create)?.then(() => {
      done = true;
    });
    await settled();

    // The view lists its stacks, then Create Stack reads the root before it asks for the slug.
    const root = fsPath('/work/repo/infra/prod');
    expect(t.commands.invoked).toEqual([
      { cwd: HOME, path: 'stack list', args: { source: root } },
      { cwd: HOME, path: 'stack list', args: { limit: 500 } },
      { cwd: HOME, path: 'team current', args: {} },
      // Create Stack reads the selection, to say whose stack it makes.
      { cwd: HOME, path: 'team current', args: {} },
      { cwd: root, path: 'stack validate', args: { source: root } },
      { cwd: HOME, path: 'connection list', args: {} },
      {
        cwd: root,
        path: 'stack create',
        args: { source: root, slug: 'prod', connection: 'conn_1' },
      },
    ]);
    // The view's own progress, drawn while the store marks a command running, has no title.
    expect(t.progress.flatMap((p) => p.title ?? [])).toEqual([
      'Create stack in team platform: infra/prod',
    ]);
    expect(done).toBe(false);

    created = true;
    t.commands.held[0].finish([stack('stk_9', 'prod')]);
    await creating;
    await settled();
    expect(t.messages).toContainEqual({ level: 'info', text: 'Created stack prod', buttons: [] });
    expect(t.redrawn).toContain(undefined);
    const [row] = await t.children();
    expect(row).toMatchObject({ kind: 'stack', stack: { slug: 'prod' } });
    expect(t.panels.tick).toHaveBeenCalledWith(prod);
  });

  test("a refusal of stack validate says its failure document's message, before the form asks anything", async () => {
    const inputs = ['prod'];
    const picks = ['conn_1'];
    const t = setup({
      root: prod,
      scripts: {
        'stack list': { documents: [stacks()] },
        'connection list': { documents: [connections] },
        'stack validate': refusal('no_commit'),
        'stack create': { documents: [] },
      },
      inputs,
      picks,
    });
    await t.children();
    await t.command(STACK_COMMANDS.create);
    await settled();
    expect(t.messages).toContainEqual({
      level: 'error',
      text: 'no_commit',
      buttons: [],
    });
    expect(inputs).toEqual(['prod']);
    expect(picks).toEqual(['conn_1']);
    expect(t.commands.paths()).toEqual([
      'stack list',
      'stack list',
      'team current',
      'team current',
      'stack validate',
    ]);
  });

  test('a dismissed slug creates nothing, and the progress ends', async () => {
    const t = setup({ root: prod, scripts: { 'stack list': { documents: [stacks()] } } });
    await t.children();
    await t.command(STACK_COMMANDS.create);
    expect(t.commands.paths()).toEqual([
      'stack list',
      'stack list',
      'team current',
      'team current',
    ]);
    expect(t.progress.flatMap((p) => p.title ?? [])).toEqual([
      'Create stack in team platform: infra/prod',
    ]);
  });

  // With no team selected `stack create` asks for a stack of the
  // organization, which the API admits from a published module release
  // alone: a create from a directory is refused whatever is answered. Catches
  // a Create Stack that asks for a slug and a connection for a create that
  // cannot succeed, and a warning that says a team is needed with no way on
  // to select one.
  test('with no team selected, says before it asks anything that a stack of the organization runs no directory, offers Select Team, and runs nothing', async () => {
    const said =
      'No team is selected, so Create Stack would ask for a stack of the organization, which runs a published module release, never a directory.';
    const t = setup({
      answers: { [said]: 'Select Team' },
      root: prod,
      scripts: {
        'stack list': { documents: [stacks()] },
        ...NONE_SELECTED,
        'connection list': { documents: [connections] },
        'stack validate': { documents: [VALID_SOURCE] },
        'stack create': { documents: [] },
      },
      inputs: ['shared'],
      picks: ['conn_1'],
    });
    await t.children();
    const before = t.commands.invoked.length;
    await t.command(STACK_COMMANDS.create);
    await settled();

    expect(t.messages).toEqual([
      {
        level: 'warn',
        text: said,
        buttons: ['Select Team'],
      },
    ]);
    // The button opens the team pick; the create is not run after it.
    expect(t.offers.selectTeam).toHaveBeenCalledTimes(1);
    expect(t.commands.invoked.slice(before).map((call) => call.path)).toEqual(['team current']);
    expect(t.api.window.showInputBox).not.toHaveBeenCalled();
    expect(t.picks).toEqual([]);
    expect(t.progress.flatMap((p) => p.title ?? [])).toEqual([]);
  });

  // `lace team current` reads only the saved selection, so what it fails on
  // is that file. Catches a Create Stack whose own read fails with only a
  // line in a log, or that goes on to ask.
  test('a selection that cannot be read is said, and nothing is asked', async () => {
    const UNREADABLE = 'load current team: read the saved selection: permission denied';
    let reads = 0;
    const t = setup({
      root: prod,
      scripts: {
        'stack list': { documents: [stacks()] },
        'team current': () =>
          reads++ === 0
            ? { documents: [{ slug: 'platform', source: 'config' }] }
            : refusal('unspecified', { message: UNREADABLE }),
      },
    });
    await t.children();
    await t.command(STACK_COMMANDS.create);
    await settled();

    expect(t.messages).toEqual([{ level: 'error', text: UNREADABLE, buttons: [] }]);
    expect(t.api.window.showInputBox).not.toHaveBeenCalled();
    expect(t.progress.flatMap((p) => p.title ?? [])).toEqual([]);
  });

  // The API's refusal of a stack on a disconnected connection, as the CLI
  // ends on it: no reason of Lace's, the API's code and its sentence. Catches
  // a refusal of Create Stack reworded, or offered a way out its reason does
  // not name.
  test("a refusal of stack create is said in the CLI's words, with no way out its reason does not name", async () => {
    const message = 'The connection AWS prod is disconnected.';
    const t = setup({
      root: prod,
      scripts: {
        'stack list': { documents: [stacks()] },
        'connection list': { documents: [connections] },
        'stack validate': { documents: [VALID_SOURCE] },
        'stack create': refusal('unspecified', { message, apiCode: 'connection_not_connected' }),
      },
      inputs: ['prod'],
      picks: ['conn_1'],
    });
    await t.children();
    await t.command(STACK_COMMANDS.create);
    await settled();
    expect(t.messages).toContainEqual({ level: 'error', text: message, buttons: [] });
  });
});

describe('a stack row', () => {
  const listed = { 'stack list': { documents: [stacks(stack('stk_1', 'prod'))] } };

  test('selected, is the stack picked for its root, and shows so', async () => {
    const t = setup({ root: prod, scripts: { ...listed } });
    const [row] = await t.children();
    t.view.selection.fire({ selection: [row] });
    await settled();
    expect(t.rootState.stack(prod)).toEqual({ id: 'stk_1', slug: 'prod', planTree: SENT_TREE });
    expect(t.item(row)).toMatchObject({
      description: 'prod · platform (production) · picked for this module',
      iconPath: { id: 'layers-active' },
    });
  });

  test('selected, redraws the row picked before and the row picked now, the rows the tree gave, never the whole tree', async () => {
    const t = setup({
      root: prod,
      scripts: {
        'stack list': { documents: [stacks(stack('stk_1', 'prod'), stack('stk_2', 'qa'))] },
      },
    });
    const [prodRow, qaRow] = await t.children();

    t.view.selection.fire({ selection: [prodRow] });
    await settled();
    t.view.selection.fire({ selection: [qaRow] });
    await settled();

    expect(t.redrawn).toHaveLength(2);
    const [first, second] = t.redrawn as Row[][];
    expect(first).toHaveLength(1);
    expect(first[0]).toBe(prodRow);
    expect(second).toHaveLength(2);
    expect(second[0]).toBe(prodRow);
    expect(second[1]).toBe(qaRow);
    expect(t.item(prodRow).description).toBe('prod · platform (production)');
    expect(t.item(qaRow).description).toBe('qa · platform (production) · picked for this module');
  });

  // What may have changed the stacks of the view's root: the tree reads them
  // again, and the root's canvas, whose badges read the same facts, is told
  // its reads are stale, once.
  test.each([
    ['Refresh Stacks', (t: Setup) => t.command(STACK_COMMANDS.refresh)],
    ['the view shown again', (t: Setup) => t.view.visibility.fire({ visible: true })],
    ['a change of the account', (t: Setup) => t.account.fire()],
    [
      'a lace command that may change a stack, ended in an integrated terminal',
      (t: Setup) => t.terminal.ended('lace stack destroy prod --yes'),
    ],
  ])("%s reads the whole tree again, redraws none of what it left as it was, and tells the root's canvas once", async (_, change) => {
    const t = setup({ root: prod, scripts: { ...listed } });
    await t.children();
    await change(t);
    await settled();
    expect(rootListings(t.commands.invoked)).toHaveLength(2);
    expect(t.redrawn).toEqual([]);
    expect(t.panels.tick.mock.calls).toEqual([[prod]]);
  });

  describe('Refresh Stacks asks the account to read itself first', () => {
    // A developer signed in whose team a terminal outside the window changes.
    async function windowed() {
      const account = { team: 'platform', whoami: 'works' as 'works' | 'fails' };
      const t = setup({
        root: prod,
        windowAccount: true,
        scripts: {
          ...listed,
          whoami: () =>
            account.whoami === 'fails'
              ? failsWith('the engine stopped')
              : { documents: [signedInAs('usr_1')] },
          'team current': () => ({ documents: [{ slug: account.team, source: 'config' }] }),
        },
      });
      await t.children();
      await settled();
      const count = (path: 'stack list' | 'whoami') => timesRun(t.commands.invoked, path);
      t.panels.tick.mockClear();
      return { t, account, count };
    }

    test('a team switched outside is announced: the header names it, the tree is read once more and the root’s canvas is told once', async () => {
      const { t, account, count } = await windowed();
      expect(t.view.description).toBe('infra/prod · platform');
      const lists = count('stack list');

      account.team = 'data';
      await t.command(STACK_COMMANDS.refresh);
      await settled();

      expect(t.view.description).toBe('infra/prod · data');
      // One read of the root's stacks (`--source`) and one of every page of the list.
      expect(count('stack list')).toBe(lists + 2);
      expect(t.panels.tick.mock.calls).toEqual([[prod]]);
    });

    test('an announced change is read by the tree as the plain refresh: the account is read once for the Refresh', async () => {
      const { t, account, count } = await windowed();
      const reads = count('whoami');
      account.team = 'data';
      await t.command(STACK_COMMANDS.refresh);
      await settled();
      expect(count('whoami')).toBe(reads + 1);
    });

    test('the account as it was announces nothing, and the tree is read once and the canvas told once', async () => {
      const { t, count } = await windowed();
      const lists = count('stack list');
      await t.command(STACK_COMMANDS.refresh);
      await settled();
      expect(t.view.description).toBe('infra/prod · platform');
      // One read of the root's stacks (`--source`) and one of every page of the list.
      expect(count('stack list')).toBe(lists + 2);
      expect(t.panels.tick.mock.calls).toEqual([[prod]]);
    });

    test('an account that cannot be read is reported, and the tree is still read again', async () => {
      const { t, account, count } = await windowed();
      const lists = count('stack list');
      account.whoami = 'fails';
      t.report.mockClear();

      await expect(t.command(STACK_COMMANDS.refresh)).resolves.toBeUndefined();
      await settled();

      expect(t.report).toHaveBeenCalledWith('reading the Lace account', expect.any(Error));
      // One read of the root's stacks (`--source`) and one of every page of the list.
      expect(count('stack list')).toBe(lists + 2);
      expect(t.panels.tick.mock.calls).toEqual([[prod]]);
    });

    test('the tree’s own listener of the account reads the tree, and does not have the account read itself', async () => {
      const t = setup({ root: prod, scripts: { ...listed } });
      await t.children();
      t.standIn.refreshWith.mockClear();

      t.account.fire();
      await settled();

      expect(t.standIn.refreshWith).not.toHaveBeenCalled();
      expect(rootListings(t.commands.invoked)).toHaveLength(2);
    });
  });

  test('the view hidden, and a command line that changes no stack, read nothing and tell no canvas', async () => {
    const t = setup({ root: prod, scripts: { ...listed } });
    await t.children();
    t.view.visibility.fire({ visible: false });
    t.terminal.ended('lace stack list --source infra/prod');
    t.terminal.ended('lace -o json run get run_1');
    t.terminal.ended('echo lace stack destroy prod');
    t.terminal.ended('lace engine');
    await settled();
    expect(t.redrawn).toEqual([]);
    expect(t.panels.tick).not.toHaveBeenCalled();
  });

  test.each([
    STACK_COMMANDS.followLogs,
    STACK_COMMANDS.cancel,
    STACK_COMMANDS.openInPortal,
  ])('%s invoked with no run row says it acts on a run of the Stacks view, and runs nothing', async (id) => {
    const t = setup({ root: prod, scripts: { ...listed } });
    await t.command(id);
    await settled();
    expect(t.messages).toEqual([
      {
        level: 'info',
        text: "This command acts on a run listed in the Stacks view; choose it from that run's menu.",
        buttons: [],
      },
    ]);
    expect(t.commands.invoked).toEqual([]);
    expect(t.api.env.openExternal).not.toHaveBeenCalled();
  });

  test("a Preview refused for no certification offers Validate on the run's root, which validates that root", async () => {
    const t = setup({
      root: prod,
      scripts: {
        ...listed,
        'stack preview': refusal('no_certification'),
        'module validate': { documents: [validation('/work/repo/infra/prod', [])] },
      },
      answers: { no_certification: 'Validate' },
    });
    const [row] = await t.children();
    await t.command(STACK_COMMANDS.preview, row);
    await settled();
    await settled();

    expect(t.messages[0]).toEqual({
      level: 'error',
      text: 'no_certification',
      buttons: ['Validate'],
    });
    expect(t.commands.invoked.find((c) => c.path === 'module validate')?.cwd).toBe(
      fsPath('/work/repo/infra/prod'),
    );
  });

  test("runs the package's bindings over the root and the stack: Preview, Scan, Follow logs, Cancel", async () => {
    const t = setup({
      root: prod,
      scripts: {
        ...listed,
        'run list': { documents: [runs(run('run_1', 'applying'))] },
        'stack preview': { documents: [PROD_PREVIEW] },
        'drift scan': { documents: [{ triggered: true, reason: null, settled: null }] },
        'run logs': {
          documents: [
            { type: 'log', text: 'line one' },
            { type: 'result', status: 'apply_succeeded' },
          ],
        },
        'run cancel': { documents: [run('run_1', 'cancelled', { completedAt: COMPLETED })] },
      },
    });
    const [row] = await t.children();
    const [runRow] = await t.children(row);

    await t.command(STACK_COMMANDS.preview, row);
    await t.command(STACK_COMMANDS.scan, row);
    await t.command(STACK_COMMANDS.followLogs, runRow);
    await t.command(STACK_COMMANDS.cancel, runRow);
    await settled();

    const treeReads = new Set(['stack list', 'run list', 'team current']);
    const ran = t.commands.invoked.filter((c) => !treeReads.has(c.path));
    expect(ran.map((c) => [c.path, c.args])).toEqual([
      ['stack preview', { stack: 'stk_1' }],
      ['drift scan', { stack: 'stk_1', wait: true }],
      ['run logs', { run: 'run_1', follow: true }],
      ['run cancel', { run: 'run_1' }],
    ]);
    expect(ran.find((c) => c.path === 'stack preview')?.cwd).toBe(fsPath('/work/repo/infra/prod'));
    expect(t.opened).toEqual([PROD_PREVIEW_TEXT]);
    expect(t.channels.get('Lace: prod')).toEqual(['── lace run logs run_1 ──', 'line one']);
    expect(t.shownChannels).toContain('Lace: prod');
  });

  test('its Preview opens as a document of its own in the Lace plan language, which wraps its lines', async () => {
    const t = setup({
      root: prod,
      scripts: { ...listed, 'stack preview': { documents: [PROD_PREVIEW] } },
    });
    const [row] = await t.children();

    await t.command(STACK_COMMANDS.preview, row);
    await settled();

    expect(t.shown).toEqual([
      {
        document: {
          uri: { scheme: PREVIEW_SCHEME, path: '/prod-1.plan' },
          languageId: 'lace-plan',
        },
        options: { preview: false },
      },
    ]);
  });
});

describe('Cancel on a run row', () => {
  const listed = {
    'stack list': { documents: [stacks(stack('stk_1', 'prod'))] },
    'run list': { documents: [runs(run('run_1', 'applying'))] },
  };
  // The titled progress notifications the window showed: the view's own
  // progress has no title.
  const notifications = (t: ReturnType<typeof setup>) =>
    t.progress.filter((p) => p.title !== undefined).map(({ title, ended }) => ({ title, ended }));

  test("runs the package's run cancel under a progress notification titled by the run until its run ends, and ends with the package's notice", async () => {
    const t = setup({ root: prod, scripts: { ...listed, 'run cancel': { held: true } } });
    const [row] = await t.children();
    const [runRow] = await t.children(row);
    let done = false;
    const cancelling = t.command(STACK_COMMANDS.cancel, runRow)?.then(() => {
      done = true;
    });
    await settled();

    expect(t.commands.invoked.filter((c) => c.path === 'run cancel').map((c) => c.args)).toEqual([
      { run: 'run_1' },
    ]);
    expect(notifications(t)).toEqual([{ title: 'Cancel: run_1', ended: false }]);
    expect(done).toBe(false);

    t.commands.held[0].finish([run('run_1', 'cancelled', { completedAt: COMPLETED })]);
    await cancelling;
    expect(notifications(t)).toEqual([{ title: 'Cancel: run_1', ended: true }]);
    expect(t.messages).toEqual([{ level: 'info', text: 'Run run_1 cancelled', buttons: [] }]);
  });

  // A run row drawn under its stack, whose stack's runs are listed again
  // only once the test says: the first `run list` answers at once, every
  // later one when `release` is called.
  function drawnRun(scripts: Parameters<typeof setup>[0]['scripts'] = {}) {
    let release: () => void = () => {};
    const later = new Promise<Script>((resolve) => {
      release = () => resolve({ documents: [runs(run('run_1', 'applying'))] });
    });
    let lists = 0;
    const t = setup({
      root: prod,
      scripts: {
        'stack list': { documents: [stacks(stack('stk_1', 'prod'))] },
        'run list': () =>
          lists++ === 0 ? { documents: [runs(run('run_1', 'policy_eval'))] } : later,
        'run cancel': { documents: [run('run_1', 'cancelled', { completedAt: COMPLETED })] },
        ...scripts,
      },
    });
    const tree = t.shownTree();
    return { t, tree, release: () => release() };
  }
  const NO_RUN =
    "This command acts on a run listed in the Stacks view; choose it from that run's menu.";

  test("chosen from a run row's menu while an apply of its stack ticks the store, reaches that run and cancels it; the row is redrawn at once, and again once its stack's runs are read", async () => {
    const { t, tree, release } = drawnRun({
      'stack apply': { held: true, written: [{ type: 'stage', name: 'plan' }] },
    });
    await tree.show();
    const [stackHandle] = tree.drawn();
    await tree.expand(stackHandle);
    const [runHandle] = tree.drawn(stackHandle);

    void t.command(STACK_COMMANDS.apply, tree.argument(stackHandle));
    await settled();
    await t.command(STACK_COMMANDS.cancel, tree.argument(runHandle));
    await settled();

    expect(t.messages.map(({ text }) => text)).not.toContain(NO_RUN);
    expect(t.commands.invoked.filter((c) => c.path === 'run cancel').map((c) => c.args)).toEqual([
      { run: 'run_1' },
    ]);

    const stackRow = tree.argument(stackHandle) as Row;
    expect(t.redrawn.flat()).toContain(stackRow);
    expect(t.item(stackRow).description).toBe('prod · platform (production) · applying: plan');
    const redrawnAtOnce = t.redrawn.length;

    release();
    await settled();
    await tree.answered();
    expect(t.redrawn.length).toBeGreaterThan(redrawnAtOnce);
    expect(tree.drawn(stackHandle)).toEqual([runHandle]);
    expect(t.item(stackRow).description).toBe('prod · platform (production) · applying: plan');
  });

  test("chosen from a run row's menu while the view reads the whole tree again, reaches that run and cancels it", async () => {
    const { t, tree, release } = drawnRun();
    await tree.show();
    const [stackHandle] = tree.drawn();
    await tree.expand(stackHandle);
    const [runHandle] = tree.drawn(stackHandle);

    void t.command(STACK_COMMANDS.refresh);
    await settled();
    await t.command(STACK_COMMANDS.cancel, tree.argument(runHandle));
    await settled();

    expect(t.messages.map(({ text }) => text)).not.toContain(NO_RUN);
    expect(t.commands.invoked.filter((c) => c.path === 'run cancel').map((c) => c.args)).toEqual([
      { run: 'run_1' },
    ]);

    release();
    await settled();
    await tree.answered();
    expect(tree.drawn(stackHandle)).toEqual([runHandle]);
    expect(t.item(tree.argument(runHandle) as Row).description).toMatch(/^applying /);
  });

  test("a cancel the CLI refuses ends its progress with the failure document's message", async () => {
    const said = 'run run_1 cannot be cancelled in its current state';
    const t = setup({
      root: prod,
      scripts: { ...listed, 'run cancel': refused({ reason: 'unspecified', message: said }) },
    });
    const [row] = await t.children();
    const [runRow] = await t.children(row);
    await t.command(STACK_COMMANDS.cancel, runRow);
    await settled();

    expect(notifications(t)).toEqual([{ title: 'Cancel: run_1', ended: true }]);
    expect(t.messages).toEqual([{ level: 'error', text: said, buttons: [] }]);
  });
});

describe('an apply', () => {
  const lines = [
    { type: 'log', text: 'Preview Advisory:' },
    { type: 'log', text: '  + aws_s3_bucket.b' },
    { type: 'log', text: '' },
    { type: 'stage', name: 'plan' },
    { type: 'log', text: 'Still creating...' },
    { type: 'log', text: 'Still creating...' },
  ];

  test('runs over the root and stack it is given, every log line goes to the stack’s Output channel, and it settles with a notice and a tick', async () => {
    const t = setup({
      root: prod,
      scripts: {
        'stack list': { documents: [stacks(stack('stk_1', 'prod'))] },
        'stack apply': { documents: [...lines, applyResult()] },
      },
      answers: { 'Applied prod.': 'Show Output' },
    });
    const [row] = await t.children();
    await t.command(STACK_COMMANDS.apply, row);
    await settled();

    expect(t.commands.invoked.find((c) => c.path === 'stack apply')?.args).toEqual({
      stack: 'stk_1',
    });
    expect(t.ran.every((made) => made.ctx.root === fsPath('/work/repo/infra/prod'))).toBe(true);
    expect(t.channels.get('Lace: prod')).toEqual([
      '── lace stack apply ──',
      'Preview Advisory:',
      '  + aws_s3_bucket.b',
      '',
      'Still creating...',
      'Still creating...',
    ]);
    expect(t.progress.find((p) => p.title === 'Applying prod')).toBeDefined();
    expect(t.messages).toContainEqual({
      level: 'info',
      text: 'Applied prod.',
      buttons: ['Show Output'],
    });
    expect(t.shownChannels).toEqual(['Lace: prod']);
    expect(t.panels.tick).toHaveBeenCalledWith(prod);
    // Each tick reads the whole tree again.
    expect(rootListings(t.commands.invoked).length).toBeGreaterThan(1);
  });

  test('settled, writes to the stack’s Output channel each provider version its Run ran under an admission, as lace run get prints them', async () => {
    const admitted = {
      ...applyResult(),
      run: {
        ...applyResult().run,
        providers: [
          { address: 'registry.terraform.io/hashicorp/aws', version: '5.0.0' },
          {
            address: 'registry.terraform.io/hashicorp/random',
            version: '3.7.1',
            admission: {
              id: 'adm_1',
              admittedBy: { kind: 'user', id: 'usr_1', name: 'Dev Lead' },
              admittedAt: '2026-10-16T09:00:00Z',
            },
          },
          {
            address: 'registry.terraform.io/hashicorp/null',
            version: '3.2.4',
            admission: {
              id: 'adm_2',
              admittedBy: { kind: 'user', id: 'usr_2', name: null },
              admittedAt: '2026-10-17T10:00:00Z',
            },
          },
        ],
      },
    };
    const t = setup({
      root: prod,
      scripts: {
        'stack list': { documents: [stacks(stack('stk_1', 'prod'))] },
        'stack apply': { documents: [...lines, admitted] },
      },
    });
    const [row] = await t.children();
    await t.command(STACK_COMMANDS.apply, row);
    await settled();

    expect(t.channels.get('Lace: prod')?.slice(-2)).toEqual([
      'Admitted:   registry.terraform.io/hashicorp/random 3.7.1 (admitted by Dev Lead, 2026-10-16T09:00:00Z)',
      'Admitted:   registry.terraform.io/hashicorp/null 3.2.4 (admitted by usr_2, 2026-10-17T10:00:00Z)',
    ]);
  });

  test('refused for no certification on one root offers Validate, which runs the palette’s Validate on that root, whatever ran since, and shows its diagnostics', async () => {
    let click: (label: string) => void = () => {};
    const clicked = new Promise<string>((resolve) => {
      click = resolve;
    });
    const t = setup({
      root: staging,
      scripts: {
        'stack list': { documents: [stacks(stack('stk_s', 'staging'))] },
        'stack apply': refusal('no_certification'),
        'stack preview': { documents: [emptyPreview({ id: 'stk_p', slug: 'prod' })] },
        'module validate': {
          documents: [
            validation('/work/repo/infra/staging', [
              { severity: 'error', message: 'not set', file: 'main.tf', line: 4, column: 2 },
            ]),
          ],
        },
      },
      answers: {
        no_certification: clicked,
        'Validated infra/staging: lossy, 1 diagnostic.': 'Show Report',
      },
    });
    const [row] = await t.children();
    const applying = t.command(STACK_COMMANDS.apply, row);
    await settled();
    expect(t.messages).toContainEqual({
      level: 'error',
      text: 'no_certification',
      buttons: ['Validate', 'Show Output'],
    });

    // While the notice is up, a stack of another root runs.
    await t.command(STACK_COMMANDS.preview, {
      kind: 'stack',
      root: prod,
      stack: stack('stk_p', 'prod'),
    });
    await settled();
    click('Validate');
    await applying;
    await settled();

    expect(t.commands.invoked.filter((c) => c.path === 'module validate')).toEqual([
      { cwd: fsPath('/work/repo/infra/staging'), path: 'module validate', args: {} },
    ]);
    expect(t.messages).toContainEqual({
      level: 'warn',
      text: 'Validated infra/staging: lossy, 1 diagnostic.',
      buttons: ['Show Report'],
    });
    expect(t.log.lines).toEqual([
      'Validated infra/staging: lossy, 1 diagnostic.',
      `  ${fsPath('/work/repo/infra/staging/main.tf')}:4:2: error: not set`,
    ]);
  });

  test("refused for keeping no lockfile offers the package's Lock providers, which runs module lock in the apply's root under a progress notification and says what it locked", async () => {
    const t = setup({
      root: prod,
      scripts: {
        'stack list': { documents: [stacks(stack('stk_1', 'prod'))] },
        'stack apply': refusal('no_lockfile'),
        'module lock': {
          documents: [
            // The CLI writes the paths of its JSON with '/' on every system.
            {
              path: '/work/repo/infra/prod',
              lockfile: '/work/repo/infra/prod/.terraform.lock.hcl',
              providers: [
                {
                  address: 'registry.terraform.io/hashicorp/aws',
                  version: '5.0.0',
                  platforms: ['linux_amd64'],
                },
              ],
            },
          ],
        },
      },
      answers: { no_lockfile: 'Lock providers' },
    });
    const [row] = await t.children();
    await t.command(STACK_COMMANDS.apply, row);
    await settled();
    await settled();

    expect(t.messages).toContainEqual({
      level: 'error',
      text: 'no_lockfile',
      buttons: ['Lock providers', 'Show Output'],
    });
    expect(t.commands.invoked.filter((c) => c.path === 'module lock')).toEqual([
      { cwd: fsPath('/work/repo/infra/prod'), path: 'module lock', args: {} },
    ]);
    expect(t.progress.find((p) => p.title === 'Lock providers: prod')).toMatchObject({
      ended: true,
    });
    expect(t.messages).toContainEqual({
      level: 'info',
      text: 'Locked 1 provider in .terraform.lock.hcl. Commit it beside the tree. Then run the refused command again.',
      buttons: [],
    });
  });

  test('cancelled by someone else while it ran, settles calm: the notice says the apply was cancelled, and nothing is an error', async () => {
    const t = setup({
      root: prod,
      scripts: {
        'stack list': { documents: [stacks(stack('stk_1', 'prod'))] },
        'stack apply': {
          documents: [
            { type: 'stage', name: 'runner' },
            {
              ...applyResult('run_cancelled'),
              run: run('run_9', 'cancelled', { completedAt: COMPLETED }),
            },
          ],
          fails: new CommandExitError(1, 'Source: /work/repo/infra/prod\nRun cancelled.\n'),
        },
      },
    });
    const [row] = await t.children();
    await t.command(STACK_COMMANDS.apply, row);
    await settled();

    expect(t.messages).toContainEqual({
      level: 'info',
      text: 'Cancelled the apply of prod.',
      buttons: ['Show Output'],
    });
    expect(t.messages.filter(({ level }) => level === 'error')).toEqual([]);
  });

  test('from the palette, names the root and picks one of its stacks', async () => {
    const t = setup({
      root: prod,
      scripts: {
        'stack list': { documents: [stacks(stack('stk_1', 'prod'), stack('stk_2', 'qa'))] },
        'stack apply': { documents: [applyResult()] },
      },
      picks: ['qa'],
    });
    await t.command(STACK_COMMANDS.apply);
    await settled();
    expect(t.commands.invoked.find((c) => c.path === 'stack apply')?.args).toEqual({
      stack: 'stk_2',
    });
  });

  test('settled, ticks the canvas of the root it ran in, whatever root the tree acted on since', async () => {
    const t = setup({
      root: prod,
      scripts: {
        'stack list': { documents: [stacks(stack('stk_1', 'prod'))] },
        'stack apply': { held: true },
        'stack preview': { documents: [emptyPreview({ id: 'stk_s', slug: 'staging' })] },
      },
    });
    const [row] = await t.children();
    const applying = t.command(STACK_COMMANDS.apply, row);
    await settled();
    // The apply's start ticks its own root.
    expect(t.panels.tick.mock.calls).toEqual([[prod]]);

    await t.command(STACK_COMMANDS.preview, {
      kind: 'stack',
      root: staging,
      stack: stack('stk_s', 'staging'),
    });
    await settled();
    t.commands.held.find((c) => c.path === 'stack apply')?.finish([applyResult()]);
    await applying;
    await settled();

    expect(t.panels.tick.mock.calls).toEqual([[prod], [prod]]);
  });

  test("settled while the view names another root, reads the tree again and tells the view's canvas and its own once each", async () => {
    const t = setup({
      root: prod,
      scripts: {
        'stack list': { documents: [stacks(stack('stk_1', 'prod'))] },
        'stack apply': { held: true },
      },
    });
    const [row] = await t.children();
    const applying = t.command(STACK_COMMANDS.apply, row);
    await settled();
    expect(t.panels.tick.mock.calls).toEqual([[prod]]);

    t.active.fire(staging);
    await t.children();
    t.commands.held.find((c) => c.path === 'stack apply')?.finish([applyResult()]);
    await applying;
    await settled();

    expect(t.panels.tick.mock.calls).toEqual([[prod], [staging], [prod]]);
  });

  test('held for approval, says what it waits on and offers the page of each record, which the window opens', async () => {
    const page = 'https://acme.atlassian.net/browse/CHG-42';
    const said =
      'The change to prod awaits approval: change request chg_1, awaiting approval. Requirement creq_policy: approved, decided in Lace. Requirement creq_jsm: awaiting approval, decided in Jira Service Management CHG-42. Record Jira Service Management CHG-42: awaiting its decision, https://acme.atlassian.net/browse/CHG-42.';
    const t = setup({
      root: prod,
      scripts: {
        'stack list': { documents: [stacks(stack('stk_1', 'prod'))] },
        'stack apply': {
          documents: [
            { type: 'stage', name: 'submit' },
            { type: 'stage', name: 'awaiting_approval' },
            {
              type: 'gate',
              resolution: { mode: 'awaiting_approval' },
              changeRequest: {
                id: 'chg_1',
                state: 'pending',
                stateWords: 'awaiting approval',
                requirements: [
                  {
                    id: 'creq_policy',
                    state: 'approved',
                    shownState: 'approved',
                    shownStateWords: 'approved',
                    decidedBy: 'lace',
                    deciderWords: 'decided in Lace',
                    recordId: null,
                  },
                  {
                    id: 'creq_jsm',
                    state: 'pending',
                    shownState: 'pending',
                    shownStateWords: 'awaiting approval',
                    decidedBy: 'ecm',
                    deciderWords: 'decided in Jira Service Management CHG-42',
                    recordId: 'crec_jsm',
                  },
                ],
                records: [
                  {
                    id: 'crec_jsm',
                    changeManagementSystemId: 'cms_jsm',
                    kind: 'jsm',
                    systemWords: 'Jira Service Management',
                    externalRef: 'CHG-42',
                    externalUrl: page,
                    state: 'open',
                    decision: null,
                    shownState: 'awaiting_decision',
                    line: `Jira Service Management CHG-42: awaiting its decision, ${page}`,
                  },
                ],
              },
            },
            { ...applyResult(), run: run('run_9', 'awaiting_approval') },
          ],
        },
      },
      answers: { [said]: 'Open Jira Service Management CHG-42' },
    });
    const [row] = await t.children();
    await t.command(STACK_COMMANDS.apply, row);
    await settled();

    expect(t.messages).toContainEqual({
      level: 'info',
      text: said,
      buttons: ['Open Jira Service Management CHG-42', 'Show Output'],
    });
    expect(t.offers.openRecord).toHaveBeenCalledWith({
      kind: 'openRecord',
      record: 'Jira Service Management CHG-42',
      url: page,
    });
    expect(t.shownChannels).toEqual([]);
  });

  test('its Cancel is the run’s explicit cancel', async () => {
    const t = setup({
      root: prod,
      scripts: {
        'stack list': { documents: [stacks(stack('stk_1', 'prod'))] },
        'stack apply': { held: true },
      },
    });
    const [row] = await t.children();
    const applying = t.command(STACK_COMMANDS.apply, row);
    await settled();
    t.progress.find((p) => p.title === 'Applying prod')?.cancel();
    const applyCall = t.commands.held.find((c) => c.path === 'stack apply');
    expect(applyCall?.cancelled).toBe(1);
    applyCall?.finish([], new CommandExitError(130, ''));
    await applying;
    expect(t.messages).toContainEqual({
      level: 'info',
      text: 'Cancelled the apply of prod.',
      buttons: ['Show Output'],
    });
  });
});

describe('a stack row as its apply settles', () => {
  const ended = (status: string) => ({
    ...applyResult(),
    run: run('run_1', status, { completedAt: COMPLETED }),
  });
  const readFails = { fails: new CommandUnobservedError('run list') };

  // A stack at stage `runner` of an apply, its run listed as `auto_apply`.
  // Reads answer at once until `holdReads` (or `inFlight`), then `answer` does.
  async function applying({
    expand = true,
    inFlight = false,
    staged = true,
    written,
    listed = [runs(run('run_1', 'auto_apply'))],
    later,
  }: {
    expand?: boolean;
    inFlight?: boolean;
    staged?: boolean;
    written?: object[];
    listed?: ReturnType<typeof runs>[];
    later?: Script;
  } = {}) {
    let held = false;
    let readsAtSettle = 0;
    const reads: ((script: Script) => void)[] = [];
    const t = setup({
      root: prod,
      scripts: {
        // The read of the whole tree a tick starts stays under way, so what
        // redraws the row is the store alone.
        'stack list': () =>
          held ? new Promise<Script>(() => {}) : { documents: [stacks(stack('stk_1', 'prod'))] },
        'run list': () => {
          if (!held) return { documents: listed };
          return (
            later ??
            new Promise<Script>((resolve) => {
              reads.push(resolve);
            })
          );
        },
        'stack apply': {
          held: true,
          written: written ?? (staged ? [{ type: 'stage', name: 'runner' }] : []),
        },
      },
    });
    const tree = t.shownTree();
    await tree.show();
    const [stackHandle] = tree.drawn();
    if (expand) await tree.expand(stackHandle);
    const row = tree.argument(stackHandle) as Row;
    held = inFlight;
    void t.command(STACK_COMMANDS.apply, row);
    await settled();
    await tree.answered();
    expect(t.item(row).description).toBe(
      staged ? 'prod · platform (production) · applying: runner' : 'prod · platform (production)',
    );
    return {
      t,
      tree,
      row,
      holdReads: () => {
        held = true;
      },
      // The apply settles with `result`, and the notice and the redraws that follow are in.
      async settle(result: object, failure?: Error) {
        const before = t.redrawn.length;
        readsAtSettle = reads.length;
        t.commands.held.find((c) => c.path === 'stack apply')?.finish([result], failure);
        await settled();
        await tree.answered();
        return t.redrawn.slice(before).flat();
      },
      // The reads of the runs started after the settle answer `documents`.
      answer: async (documents: object[]) => {
        for (const read of reads.slice(readsAtSettle)) read({ documents });
        await settled();
        await tree.answered();
      },
      // The ones under way at the settle answer `documents`.
      answerUnderWay: async (documents: object[]) => {
        for (const read of reads.slice(0, readsAtSettle)) read({ documents });
        await settled();
        await tree.answered();
      },
      runRows: () => tree.drawn(stackHandle).map((handle) => t.item(tree.argument(handle) as Row)),
    };
  }

  test('expanded, with its runs read again, is redrawn without applying when the notice says it applied, and its run row says apply_succeeded', async () => {
    const a = await applying();
    a.holdReads();
    const redrawn = await a.settle(ended('apply_succeeded'));

    expect(a.t.messages.map(({ text }) => text)).toContain('Applied prod.');
    expect(redrawn).toContain(a.row);
    expect(a.t.item(a.row)).toMatchObject({
      description: 'prod · platform (production)',
      iconPath: { id: 'layers' },
    });
    expect(a.runRows()).toMatchObject([
      { description: expect.stringMatching(/^applied /), contextValue: 'laceRun ended' },
    ]);
  });

  test('expanded, its runs read again once they are listed: the list answers what the row says', async () => {
    const a = await applying();
    a.holdReads();
    await a.settle(ended('apply_succeeded'));
    await a.answer([
      runs(
        run('run_1', 'apply_succeeded', { completedAt: COMPLETED }),
        run('run_0', 'apply_failed'),
      ),
    ]);

    expect(a.t.item(a.row).description).toBe('prod · platform (production)');
    expect(a.runRows().map(({ label }) => label)).toEqual([
      'apply Run · run_1',
      'apply Run · run_0',
    ]);
    expect(a.runRows()[1]).toMatchObject({ description: expect.stringMatching(/^apply failed /) });
  });

  test('expanded, with a read of its runs already under way when it settles, is redrawn at once all the same', async () => {
    const a = await applying({ inFlight: true });
    const redrawn = await a.settle(ended('apply_succeeded'));

    expect(redrawn).toContain(a.row);
    expect(a.t.item(a.row).description).toBe('prod · platform (production)');
    expect(a.runRows()).toMatchObject([{ contextValue: 'laceRun ended' }]);

    await a.answerUnderWay([runs(run('run_1', 'auto_apply'))]);
    expect(a.t.item(a.row).description).toBe('prod · platform (production)');
    expect((await a.t.children(a.row)).map((row) => a.t.item(row))).toMatchObject([
      { description: expect.stringMatching(/^applied /) },
    ]);
    expect(a.runRows()).toMatchObject([
      { description: expect.stringMatching(/^applied /), contextValue: 'laceRun ended' },
    ]);

    await a.answer([
      runs(
        run('run_1', 'apply_succeeded', { completedAt: COMPLETED }),
        run('run_0', 'apply_failed'),
      ),
    ]);
    expect(a.runRows().map(({ label }) => label)).toEqual([
      'apply Run · run_1',
      'apply Run · run_0',
    ]);
  });

  test('expanded, cancelled by someone else while it ran, is redrawn without applying when the notice says so, and its run row says cancelled', async () => {
    const a = await applying();
    a.holdReads();
    const redrawn = await a.settle(
      ended('cancelled'),
      new CommandExitError(1, 'Source: /work/repo/infra/prod\nRun cancelled.\n'),
    );

    expect(a.t.messages.map(({ text }) => text)).toContain('Cancelled the apply of prod.');
    expect(redrawn).toContain(a.row);
    expect(a.t.item(a.row).description).toBe('prod · platform (production)');
    expect(a.runRows()).toMatchObject([
      { description: expect.stringMatching(/^cancelled /), iconPath: { id: 'circle-slash' } },
    ]);
  });

  test('expanded, with no run listed yet, is redrawn without applying, and its runs are what the read lists', async () => {
    const a = await applying({ listed: [runs()] });
    a.holdReads();
    const redrawn = await a.settle(ended('apply_succeeded'));

    expect(redrawn).toContain(a.row);
    expect(a.t.item(a.row).description).toBe('prod · platform (production)');
    expect(a.runRows()).toMatchObject([{ label: 'No runs yet' }]);

    await a.answer([runs(run('run_1', 'apply_succeeded', { completedAt: COMPLETED }))]);
    expect(a.runRows()).toMatchObject([{ label: 'apply Run · run_1' }]);
  });

  test("another stack's row, expanded, says nothing of the apply, and its runs are left as they were", async () => {
    const t = setup({
      root: prod,
      scripts: {
        'stack list': { documents: [stacks(stack('stk_1', 'prod'), stack('stk_2', 'qa'))] },
        'run list': { documents: [runs(run('run_1', 'auto_apply'))] },
        'stack apply': { held: true, written: [{ type: 'stage', name: 'runner' }] },
      },
    });
    const [prodRow, qaRow] = await t.children();
    await t.children(qaRow);
    void t.command(STACK_COMMANDS.apply, prodRow);
    await settled();
    expect(t.item(prodRow).description).toBe('prod · platform (production) · applying: runner');
    expect(t.item(qaRow).description).toBe('qa · platform (production)');
    t.commands.held.find((c) => c.path === 'stack apply')?.finish([ended('apply_succeeded')]);
    await settled();

    expect(t.item(prodRow).description).toBe('prod · platform (production)');
    expect(t.item(qaRow).description).toBe('qa · platform (production)');
    expect((await t.children(qaRow)).map((row) => t.item(row))).toMatchObject([
      { description: expect.stringMatching(/^auto-applying /) },
    ]);
  });

  test('expanded, cancelled before its first stage, shows its run as cancelled when the notice says so', async () => {
    const a = await applying({ staged: false });
    a.holdReads();
    const redrawn = await a.settle(
      ended('cancelled'),
      new CommandExitError(1, 'Source: /work/repo/infra/prod\nRun cancelled.\n'),
    );

    expect(a.t.messages.map(({ text }) => text)).toContain('Cancelled the apply of prod.');
    expect(redrawn).toContain(a.row);
    expect(a.t.item(a.row).description).toBe('prod · platform (production)');
    expect(a.runRows()).toMatchObject([
      { description: expect.stringMatching(/^cancelled /), iconPath: { id: 'circle-slash' } },
    ]);
  });

  test('expanded, a later tick of the store does not draw the settled Run over what the list since answered', async () => {
    const a = await applying({ staged: false });
    a.holdReads();
    await a.settle(ended('apply_succeeded'));
    await a.answer([runs(run('run_1', 'awaiting_approval'))]);
    expect(a.runRows()).toMatchObject([
      { description: expect.stringMatching(/^awaiting approval /) },
    ]);

    a.t.runner.store.detach('notify', {});
    await settled();
    await a.tree.answered();
    expect(a.runRows()).toMatchObject([
      { description: expect.stringMatching(/^awaiting approval /) },
    ]);
  });

  test('expanded, its apply still running when a result frame arrives, keeps its run row as the list read it', async () => {
    const a = await applying({
      inFlight: true,
      written: [
        { type: 'stage', name: 'runner' },
        { ...applyResult('still going'), run: run('run_1', 'policy_eval') },
      ],
    });
    expect(a.t.item(a.row).description).toBe('prod · platform (production) · applying: runner');
    expect(a.runRows()).toMatchObject([{ description: expect.stringMatching(/^auto-applying /) }]);
  });

  test('collapsed, is redrawn without applying when it settles', async () => {
    const a = await applying({ expand: false });
    a.holdReads();
    const redrawn = await a.settle(ended('apply_succeeded'));

    expect(a.t.messages.map(({ text }) => text)).toContain('Applied prod.');
    expect(redrawn).toContain(a.row);
    expect(a.t.item(a.row).description).toBe('prod · platform (production)');
  });

  test('expanded, with its runs read failing, is redrawn without applying, and the failure is what its runs say', async () => {
    const a = await applying({ later: readFails });
    a.holdReads();
    const redrawn = await a.settle(ended('apply_succeeded'));

    expect(redrawn).toContain(a.row);
    expect(a.t.item(a.row).description).toBe('prod · platform (production)');
    expect(a.runRows()).toMatchObject([
      {
        label: "the engine's stream ended before `lace run list` exited; run it again",
        iconPath: { id: 'error' },
      },
    ]);
    expect(a.t.report).not.toHaveBeenCalled();
  });
});

describe("the view's progress", () => {
  const listed = { 'stack list': { documents: [stacks(stack('stk_1', 'prod'))] } };
  const overView = (t: ReturnType<typeof setup>) =>
    t.progress.filter((p) => p.view === 'laceStacks').map(({ ended }) => ({ ended }));

  test('is drawn while the tree reads the whole tree again, and ends once the read is held, as the view is redrawn', async () => {
    let answer: (listed: ReturnType<typeof stacks>) => void = () => {};
    let lists = 0;
    const t = setup({
      root: prod,
      scripts: {
        'stack list': () =>
          lists++ === 0
            ? { documents: [stacks(stack('stk_1', 'prod'))] }
            : new Promise<Script>((resolve) => {
                answer = (listed) => resolve({ documents: [listed] });
              }),
      },
    });
    await t.children();
    const before = overView(t).length;

    void t.command(STACK_COMMANDS.refresh);
    await settled();
    expect(overView(t).slice(before)).toEqual([{ ended: false }]);
    expect(t.redrawn).toEqual([]);

    answer(stacks(stack('stk_1', 'prod'), stack('stk_2', 'qa')));
    await settled();
    expect(overView(t).slice(before)).toEqual([{ ended: true }]);
    expect(t.redrawn).toEqual([undefined]);
  });

  // The Registry draws its loading before the account is read; so does this view.
  test.each([
    ['Refresh Stacks', (t: ReturnType<typeof setup>) => t.command(STACK_COMMANDS.refresh)],
    [
      'the view shown again',
      (t: ReturnType<typeof setup>) => t.view.visibility.fire({ visible: true }),
    ],
  ])('%s draws it once, before the account is read, and ends it with the tree read', async (_, ask) => {
    const t = setup({ root: prod, scripts: { ...listed } });
    await t.children();
    const before = overView(t).length;
    let readAccount = () => {};
    t.standIn.refreshWith.mockImplementation(async (refresh) => {
      await new Promise<void>((resolve) => {
        readAccount = resolve;
      });
      await refresh();
    });

    void ask(t);
    await settled();
    expect(overView(t).slice(before)).toEqual([{ ended: false }]);

    readAccount();
    await settled();
    expect(overView(t).slice(before)).toEqual([{ ended: true }]);
  });

  test('the view shown again has the account read itself first, and hidden does not', async () => {
    const t = setup({ root: prod, scripts: { ...listed } });
    await t.children();
    t.standIn.refreshWith.mockClear();

    t.view.visibility.fire({ visible: false });
    await settled();
    expect(t.standIn.refreshWith).not.toHaveBeenCalled();

    t.view.visibility.fire({ visible: true });
    await settled();
    expect(t.standIn.refreshWith).toHaveBeenCalledTimes(1);
  });

  test('a change the account read finds is read by the tree under the one progress it drew first', async () => {
    const account = { team: 'platform' };
    const t = setup({
      root: prod,
      windowAccount: true,
      scripts: {
        ...listed,
        'team current': () => ({ documents: [{ slug: account.team, source: 'config' }] }),
      },
    });
    await t.children();
    await settled();
    const before = overView(t).length;

    account.team = 'data';
    await t.command(STACK_COMMANDS.refresh);
    await settled();
    expect(overView(t).slice(before)).toEqual([{ ended: true }]);
    expect(t.view.description).toBe('infra/prod · data');
  });

  test("is drawn from the store's running mark, from the moment it is set until it is cleared", async () => {
    const t = setup({ root: prod, scripts: { ...listed } });
    await t.children();
    const shown = overView(t).length;
    const token = {};
    t.runner.store.begin(
      'notify',
      token,
      { stack: 'stk_1' },
      { target: {}, on: 'stack:stk_1', path: 'drift scan', label: 'Scan for drift' },
    );
    await settled();
    expect(overView(t).slice(shown)).toEqual([{ ended: false }]);

    t.runner.store.detach('notify', token);
    await settled();
    expect(overView(t).slice(shown)).toEqual([{ ended: true }]);
  });

  test('is drawn while a scan of a stack runs, and ends when it ends, however it ends', async () => {
    const t = setup({ root: prod, scripts: { ...listed, 'drift scan': { held: true } } });
    const [row] = await t.children();
    const shown = overView(t).length;

    await t.command(STACK_COMMANDS.scan, row);
    await settled();
    expect(overView(t).slice(shown)).toEqual([{ ended: false }]);

    t.commands.held[0].finish([], new CommandExitError(1, 'Error: no\n'));
    await settled();
    expect(overView(t).slice(shown)).toEqual([{ ended: true }]);
  });

  test('is drawn while a preview runs, and ends when its plan lands, which opens then', async () => {
    const t = setup({ root: prod, scripts: { ...listed, 'stack preview': { held: true } } });
    const [row] = await t.children();
    const shown = overView(t).length;

    const previewing = t.command(STACK_COMMANDS.preview, row);
    await settled();
    expect(overView(t).slice(shown)).toEqual([{ ended: false }]);
    expect(t.opened).toEqual([]);

    t.commands.held[0].finish([PROD_PREVIEW]);
    await previewing;
    await settled();
    expect(overView(t).slice(shown)).toEqual([{ ended: true }]);
    expect(t.opened).toEqual([PROD_PREVIEW_TEXT]);
  });

  test('ends when a preview fails, which opens nothing', async () => {
    const t = setup({ root: prod, scripts: { ...listed, 'stack preview': { held: true } } });
    const [row] = await t.children();
    const shown = overView(t).length;

    const previewing = t.command(STACK_COMMANDS.preview, row);
    await settled();
    t.commands.held[0].finish([], new CommandExitError(1, 'Error: no\n'));
    await previewing;
    await settled();
    expect(overView(t).slice(shown)).toEqual([{ ended: true }]);
    expect(t.opened).toEqual([]);
  });

  // Catches a preview that waits for a runner with nothing said of the wait,
  // or no way to stop it, or a stop shown as a failure in the command's own
  // progress lines.
  test('a preview says it waits for a runner, under a notification whose Cancel stops the wait', async () => {
    const t = setup({ root: prod, scripts: { ...listed, 'stack preview': { held: true } } });
    const [row] = await t.children();

    const previewing = t.command(STACK_COMMANDS.preview, row);
    await settled();
    const [shown] = t.progress.filter(({ title }) => title === 'Preview: prod');
    expect(shown.ended).toBe(false);
    expect(shown.reports).toEqual(["waiting for a runner's plan"]);

    shown.cancel();
    await settled();
    expect(t.commands.held[0].cancelled).toBe(1);
    t.commands.held[0].finish([], new CommandExitError(130, 'Plan requested: preq_1\n'));
    await previewing;
    await settled();
    expect(shown.ended).toBe(true);
    expect(t.opened).toEqual([]);
    expect(t.messages).toEqual([]);
  });

  // A follow is a subscription to a run's logs, not a command under way.
  test("is not drawn while a run's logs are followed", async () => {
    const t = setup({
      root: prod,
      scripts: {
        ...listed,
        'run list': { documents: [runs(run('run_1', 'applying'))] },
        'run logs': { held: true },
      },
    });
    const [row] = await t.children();
    const [runRow] = await t.children(row);
    const shown = overView(t).length;

    await t.command(STACK_COMMANDS.followLogs, runRow);
    await settled();
    expect(overView(t).slice(shown)).toEqual([]);
  });

  test('is drawn while an apply runs, and ends when its run settles; the read of the tree its settling starts draws its own', async () => {
    const t = setup({ root: prod, scripts: { ...listed, 'stack apply': { held: true } } });
    const [row] = await t.children();
    const shown = overView(t).length;

    const applying = t.command(STACK_COMMANDS.apply, row);
    await settled();
    expect(overView(t).slice(shown)).toEqual([{ ended: false }]);

    t.commands.held[0].finish([applyResult()]);
    await applying;
    await settled();
    expect(overView(t).slice(shown)).toEqual([{ ended: true }, { ended: true }]);
  });
});

describe("the stacks made from a Registry module's version", () => {
  // A stack made from `lace.cloud/acme/network/<system>` v1.2.0, which a
  // Runner plans, on a deployment's connection in the account `account` of
  // the cloud `system` names.
  const made = (id: string, slug: string, system: string, account: string): Stack => ({
    ...stack(id, slug),
    source: {
      kind: 'module_version',
      author: 'acme',
      name: 'network',
      system,
      registryVersion: 'v1.2.0',
    },
    planTree: PUBLISHED_TREE,
    connection: {
      name: `${slug}-connection`,
      account: { cloud: system, id: account },
      host: null,
    },
  });
  const AKAMAI_ACCOUNT = 'E1F2A3B4-C5D6-4E7F-8A9B-0C1D2E3F4A5B';
  const edge = made('stk_8', 'edge', 'linode', AKAMAI_ACCOUNT);
  const prodListed = { 'stack list': { documents: [stacks(stack('stk_1', 'prod'))] } };

  test("are listed under From the Registry, after the root's, each with its release and where its connection reaches", async () => {
    const t = setup({ root: prod, scripts: prodListed, made: [edge] });
    const rows = await t.children();
    expect(rows.map((row) => t.item(row).label)).toEqual(['Prod', 'From the Registry']);
    expect(t.item(rows[1])).toMatchObject({ collapsibleState: 2, iconPath: { id: 'package' } });
    const [edgeRow] = await t.children(rows[1]);
    expect(t.item(edgeRow)).toMatchObject({
      label: 'Edge',
      description: `edge · platform (production) · acme/network/linode v1.2.0 · Akamai Cloud account ${AKAMAI_ACCOUNT}`,
      contextValue: 'laceStack',
      collapsibleState: 1,
    });
    expect(t.contexts).toEqual(['stacks']);
  });

  // The read of every page of `stack list` holds the stacks deployed from a
  // directory too; only those made from a version are this row's.
  test('keeps only the stacks made from a version, of every page stack list reads', async () => {
    const pages: Record<string, object> = {
      first: { items: [stack('stk_1', 'prod'), edge], nextCursor: 'c2', hasMore: true },
      c2: { items: [made('stk_9', 'core', 'gcp', 'acme-prod')], nextCursor: null, hasMore: false },
    };
    const t = setup({
      root: prod,
      scripts: prodListed,
      made: (args) => ({
        documents: [pages[typeof args.cursor === 'string' ? args.cursor : 'first']],
      }),
    });
    const [, group] = await t.children();
    const rows = await t.children(group);
    expect(rows.map((row) => t.item(row).label)).toEqual(['Edge', 'Core']);
    expect(t.item(rows[1]).description).toBe(
      'core · platform (production) · acme/network/gcp v1.2.0 · Google Cloud project acme-prod',
    );
    expect(
      t.commands.invoked
        .filter((call) => call.path === 'stack list' && call.args.source === undefined)
        .map((call) => call.args),
    ).toEqual([{ limit: 500 }, { limit: 500, cursor: 'c2' }]);
  });

  test('with no stack deployed from the root, they are listed, and Create Stack is in the title bar', async () => {
    const [entry, ...more] = contributes.menus['view/title'].filter(
      (each) => each.command === STACK_COMMANDS.create,
    );
    expect(more).toEqual([]);
    expect(entry.when).toBe('view == laceStacks && lace.stacks.state == noStack');

    const t = setup({
      root: prod,
      scripts: { 'stack list': { documents: [stacks()] } },
      made: [edge],
    });
    const rows = await t.children();
    expect(t.contexts).toEqual(['noStack']);
    expect(rows.map((row) => t.item(row).label)).toEqual(['From the Registry']);
  });

  test('none made from a version lists no From the Registry row', async () => {
    const t = setup({ root: prod, scripts: prodListed });
    const rows = await t.children();
    expect(rows.map((row) => t.item(row).label)).toEqual(['Prod']);
  });

  // Its badges on the root's canvas would be another module's.
  test("selecting one picks nothing for the root's canvas", async () => {
    const t = setup({ root: prod, scripts: prodListed, made: [edge] });
    const [, group] = await t.children();
    const [edgeRow] = await t.children(group);
    t.view.selection.fire({ selection: [edgeRow] });
    await settled();
    expect(t.rootState.stack(prod)).toBeUndefined();
    expect(t.redrawn).toEqual([]);
  });

  test("a stack's row runs its actions on its stack, as any stack row's do", async () => {
    const t = setup({
      root: prod,
      scripts: {
        ...prodListed,
        'drift scan': { documents: [{ triggered: true, reason: null, settled: null }] },
      },
      made: [edge],
    });
    const [, group] = await t.children();
    const [edgeRow] = await t.children(group);
    await t.command(STACK_COMMANDS.scan, edgeRow);
    await settled();
    expect(t.commands.invoked.find((call) => call.path === 'drift scan')?.args).toEqual({
      stack: 'stk_8',
      wait: true,
    });
  });

  test('a read that finds a stack among other rows than before redraws the whole tree', async () => {
    let reads = 0;
    const moved = { ...edge, id: 'stk_1' };
    const t = setup({
      root: prod,
      scripts: {
        'stack list': () => ({
          documents: [stacks(...(reads === 0 ? [stack('stk_1', 'prod')] : []))],
        }),
      },
      made: () => ({ documents: [stacks(...(reads++ === 0 ? [] : [moved]))] }),
    });
    await t.children();

    await t.command(STACK_COMMANDS.refresh);
    await settled();
    expect(t.redrawn).toEqual([undefined]);
    const [group] = await t.children();
    expect(t.item(group).label).toBe('From the Registry');
  });
});

describe("a stack made from a Registry module's version", () => {
  // `acme/dns/cloudflare` v1.2.0 as `registry describe` reads it: the zone it
  // writes records in, required, and the records' time to live.
  const DESCRIBED = {
    author: 'acme',
    name: 'dns',
    system: 'cloudflare',
    version: 'v1.2.0',
    source: 'lace.cloud/acme/dns/cloudflare',
    treeHash: 'h',
    verdict: 'already-lace-style',
    interface: {
      inputs: [
        {
          name: 'zone_id',
          type: 'string',
          required: true,
          description: 'The zone the records are in',
          default: null,
          sensitive: false,
          ephemeral: false,
        },
        {
          name: 'ttl',
          type: 'number',
          required: false,
          description: '',
          default: 300,
          sensitive: false,
          ephemeral: false,
        },
      ],
      outputs: [],
    },
    domains: [],
    publishedFrom: null,
  };
  const ZONE = 'stk_z';
  // The stack of the team `platform`'s deployment in `production`, deployed
  // from a directory elsewhere, whose outputs the stack below reads.
  const zone = stack(ZONE, 'zone');
  // A stack made from that version, with the wires and values `lace stack
  // list` says it has, each wire reading from that stack of `platform`,
  // which its deployment may read (`wiredFrom`): its source names the version in
  // terraform form and as the Registry writes it, and a Runner plans it.
  const dns = (wires: Stack['wires'], variables: Stack['variables'] = null): Stack => ({
    ...stack('stk_8', 'dns'),
    source: {
      kind: 'module_version',
      author: 'acme',
      name: 'dns',
      system: 'cloudflare',
      registryVersion: 'v1.2.0',
    },
    planTree: PUBLISHED_TREE,
    wires,
    wiredFrom: Object.fromEntries(
      Object.keys(wires ?? {}).map((input) => [
        input,
        {
          stackId: ZONE,
          stackSlug: 'zone',
          stackName: 'Zone',
          deployment: deploymentRef('platform'),
          readable: true,
        },
      ]),
    ),
    variables,
  });
  const ZONE_WIRE = { zone_id: { stack: ZONE, output: 'zone_id' } };
  const prodListed = { 'stack list': { documents: [stacks(stack('stk_1', 'prod'))] } };
  const described = { 'registry describe': { documents: [DESCRIBED] } };
  const noRuns = { 'run list': { documents: [runs()] } };
  // What an input row draws.
  const drawn = (t: Setup, rows: Row[]) =>
    rows.map((row) => {
      const { label, description, contextValue } = t.item(row);
      return { label, description, contextValue };
    });
  // The stack's row under From the Registry, its Inputs row and its inputs.
  async function inputsOf(t: Setup) {
    const [, group] = await t.children();
    const [row] = await t.children(group);
    const [inputs, ...after] = await t.children(row);
    return { row, inputs, after, rows: await t.children(inputs) };
  }

  // A Runner's preview of the stack, as `lace stack preview` carries it: its
  // plan as its Plan line, an auto-applying gate, no Advisory, and who
  // planned it; a Runner's Preview names no count of the Agents it activated.
  const DNS_PREVIEW = {
    stack: { id: 'stk_8', slug: 'dns' },
    treeHash: 'h8',
    plan: {
      summary: {
        resourceImport: 0,
        resourceAdd: 1,
        resourceChange: 0,
        resourceDestroy: 0,
        outputChange: 0,
      },
      human: 'Plan: +1',
    },
    resolution: NO_GATE,
    advisories: {
      queue: { manifestation: 'preview', floor: 0.5, entries: [], belowFloor: 0 },
      truncated: false,
      window: null,
      pending: 0,
      human: 'Advisories: none',
    },
    planTree: PUBLISHED_TREE,
  };

  // Catches a stack whose Preview or Apply needs a root its version's plan
  // never reads, or its Preview said to be planned from sent files.
  test('Preview and Apply run it in the home, reading no root, and its Preview says it was planned from its version', async () => {
    const t = setup({
      root: prod,
      scripts: {
        ...prodListed,
        'stack preview': { documents: [DNS_PREVIEW] },
        'stack apply': { documents: [applyResult()] },
      },
      made: [dns(null)],
    });
    const [, group] = await t.children();
    const [row] = await t.children(group);

    await t.command(STACK_COMMANDS.preview, row);
    await settled();
    expect(t.opened).toEqual([
      `Preview of dns (tree h8)\n\nPlan: +1\n\nGate: auto-apply — no binding decided\n\nAdvisories: none\n\n${PUBLISHED_TREE.human}\n`,
    ]);

    await t.command(STACK_COMMANDS.apply, row);
    await settled();
    const planned = new Set(['stack preview', 'stack apply']);
    expect(t.commands.invoked.filter((call) => planned.has(call.path))).toEqual([
      { cwd: HOME, path: 'stack preview', args: { stack: 'stk_8' } },
      { cwd: HOME, path: 'stack apply', args: { stack: 'stk_8' } },
    ]);
  });

  // Catches an input left out, a wire or value not said, or Unwire offered
  // on an input the stack wires none of.
  test('lists Inputs before its runs: each input its version declares, wired or set as the stack says, then each wired input the version does not declare', async () => {
    const legacy = { legacy: { stack: ZONE, output: 'old' } };
    const t = setup({
      root: prod,
      scripts: { ...prodListed, ...described, ...noRuns },
      made: [dns({ ...ZONE_WIRE, ...legacy }, { ttl: 60 }), zone],
    });
    const { inputs, after, rows } = await inputsOf(t);

    expect(t.item(inputs)).toMatchObject({ label: 'Inputs', collapsibleState: 1 });
    expect(after.map((row) => t.item(row).label)).toEqual(['No runs yet']);
    expect(drawn(t, rows)).toEqual([
      {
        label: 'zone_id',
        description: 'wired to platform/zone.zone_id (production)',
        contextValue: 'laceInput wired',
      },
      { label: 'ttl', description: 'set on the stack', contextValue: 'laceInput' },
      {
        label: 'legacy',
        description:
          'wired to platform/zone.old (production) · not declared by acme/dns/cloudflare v1.2.0',
        contextValue: 'laceInput wired',
      },
    ]);
    expect(t.commands.invoked.filter((call) => call.path === 'registry describe')).toEqual([
      {
        cwd: HOME,
        path: 'registry describe',
        args: { artifact: 'module/acme/dns/cloudflare', version: 'v1.2.0' },
      },
    ]);
  });

  test('asks registry describe for its version as the Registry writes it, which the Registry resolves, never the terraform form its source carries', async () => {
    const t = setup({
      root: prod,
      scripts: {
        ...prodListed,
        ...noRuns,
        'registry describe': (args) =>
          args.version === DESCRIBED.version
            ? { documents: [DESCRIBED] }
            : refusal('unspecified', { message: 'Manifest version not found' }),
      },
      made: [dns(null)],
    });
    const { inputs, rows } = await inputsOf(t);

    expect(drawn(t, rows).map(({ label }) => label)).toEqual(['zone_id', 'ttl']);
    expect(t.item(inputs).tooltip).toBe(
      'The inputs acme/dns/cloudflare v1.2.0 declares, and those the stack wires or has not applied yet',
    );
    expect(t.commands.invoked.filter((call) => call.path === 'registry describe')).toEqual([
      {
        cwd: HOME,
        path: 'registry describe',
        args: { artifact: 'module/acme/dns/cloudflare', version: 'v1.2.0' },
      },
    ]);
  });

  // Catches Inputs left saying "not applied yet" after an apply carried them:
  // the apply's read changes no wire, value or version of the stack, only
  // the inputs it has not applied.
  test('an apply that carries the inputs it had not applied redraws its Inputs, which no longer say so', async () => {
    let current: Stack = { ...dns(ZONE_WIRE, { ttl: 60 }), unappliedInputs: ['ttl', 'zone_id'] };
    const t = setup({
      root: prod,
      scripts: {
        ...prodListed,
        ...described,
        ...noRuns,
        'stack apply': () => {
          current = { ...current, unappliedInputs: [] };
          return { documents: [applyResult()] };
        },
      },
      made: () => ({ documents: [stacks(current, zone)] }),
    });
    const { row, inputs, rows } = await inputsOf(t);
    expect(drawn(t, rows)).toEqual([
      {
        label: 'zone_id',
        description: 'wired to platform/zone.zone_id (production), not applied yet',
        contextValue: 'laceInput wired',
      },
      { label: 'ttl', description: 'set on the stack, not applied yet', contextValue: 'laceInput' },
    ]);

    await t.command(STACK_COMMANDS.apply, row);
    await settled();
    await settled();

    expect(t.redrawn.flat()).toContain(inputs);
    expect(drawn(t, await t.children(inputs))).toEqual([
      {
        label: 'zone_id',
        description: 'wired to platform/zone.zone_id (production)',
        contextValue: 'laceInput wired',
      },
      { label: 'ttl', description: 'set on the stack', contextValue: 'laceInput' },
    ]);
  });

  test('a stack deployed from the root lists its runs alone', async () => {
    const t = setup({ root: prod, scripts: { ...prodListed, ...noRuns } });
    const [row] = await t.children();
    expect((await t.children(row)).map((each) => t.item(each).label)).toEqual(['No runs yet']);
  });

  // Catches a wire that cannot be removed while its version cannot be read.
  test('a version that cannot be read says why, and still lists the inputs the stack wires', async () => {
    const t = setup({
      root: prod,
      scripts: { ...prodListed, ...noRuns, 'registry describe': refusal('registry_unavailable') },
      made: [dns(ZONE_WIRE), zone],
    });
    const { rows } = await inputsOf(t);
    expect(drawn(t, rows)).toEqual([
      { label: 'registry_unavailable', description: '', contextValue: '' },
      {
        label: 'zone_id',
        description:
          'wired to platform/zone.zone_id (production) · not declared by acme/dns/cloudflare v1.2.0',
        contextValue: 'laceInput wired',
      },
    ]);
  });

  test('Wire picks another stack and its output, runs stack update --wire in the home, and draws the wired input', async () => {
    let current = dns(null);
    const t = setup({
      root: prod,
      scripts: {
        ...prodListed,
        ...described,
        ...noRuns,
        'output list': {
          documents: [
            {
              outputs: [
                { name: 'zone_id', type: 'string', sensitive: false },
                { name: 'token', type: 'string', sensitive: true },
              ],
            },
          ],
        },
        'stack update': () => {
          current = dns(ZONE_WIRE);
          return { documents: [current] };
        },
      },
      made: () => ({ documents: [stacks(current, zone)] }),
      picks: ['zone', 'zone_id'],
    });
    const { inputs, rows } = await inputsOf(t);

    await t.command(STACK_COMMANDS.wireInput, rows[0]);
    await settled();
    await settled();

    const [upstream, output] = t.picks;
    expect(upstream).toMatchObject({
      title: 'Wire zone_id: dns',
      placeholder: 'The stack whose output zone_id reads',
    });
    expect(upstream.items.map((item) => item.label)).toEqual(['Zone']);
    expect(output).toMatchObject({
      title: 'Wire zone_id: dns',
      placeholder: 'The output of zone that zone_id reads',
    });
    expect(output.items).toEqual([
      { label: 'zone_id', description: 'string' },
      { label: 'token', description: 'string · sensitive' },
    ]);
    expect(t.commands.invoked.filter((call) => call.path === 'output list')).toEqual([
      { cwd: HOME, path: 'output list', args: { stack: ZONE } },
    ]);
    expect(t.commands.invoked.filter((call) => call.path === 'stack update')).toEqual([
      {
        cwd: HOME,
        path: 'stack update',
        args: { stack: 'stk_8', wire: ['zone_id=stk_z.zone_id'] },
      },
    ]);
    expect(t.progress).toContainEqual(
      expect.objectContaining({ title: 'Wire zone_id: dns', ended: true }),
    );
    expect(t.messages.map(({ level, text }) => [level, text])).toContainEqual([
      'info',
      'Wired zone_id of platform/dns (production) to platform/zone.zone_id (production)',
    ]);
    expect(t.redrawn).toContainEqual([inputs]);
    expect(drawn(t, await t.children(inputs))[0]).toEqual({
      label: 'zone_id',
      description: 'wired to platform/zone.zone_id (production)',
      contextValue: 'laceInput wired',
    });
  });

  // A wire's upstream may lie in another deployment, or in none. Catches a
  // notice that names either stack by its slug alone, where the input rows
  // name it by its team and environment, so a team's stacks of one slug in
  // two environments read alike.
  test.each<[string, Pick<Stack, 'deploymentId' | 'teamSlug' | 'environment'>, string]>([
    [
      'a stack of another deployment',
      { deploymentId: 'dep_data_staging', teamSlug: 'data', environment: 'staging' },
      'data/zone.zone_id (staging)',
    ],
    [
      'an administration stack',
      { deploymentId: null, teamSlug: null, environment: null },
      'zone.zone_id',
    ],
  ])("Wire's notice names the stack it wired and %s it reads as the input rows do", async (_upstream, place, words) => {
    const upstream: Stack = { ...zone, ...place };
    const t = setup({
      root: prod,
      scripts: {
        ...prodListed,
        ...described,
        ...noRuns,
        'output list': {
          documents: [{ outputs: [{ name: 'zone_id', type: 'string', sensitive: false }] }],
        },
        'stack update': { documents: [dns(ZONE_WIRE)] },
      },
      made: [dns(null), upstream],
      picks: ['zone', 'zone_id'],
    });
    const { rows } = await inputsOf(t);

    await t.command(STACK_COMMANDS.wireInput, rows[0]);
    await settled();
    await settled();

    expect(t.messages.map(({ level, text }) => [level, text])).toContainEqual([
      'info',
      `Wired zone_id of platform/dns (production) to ${words}`,
    ]);
  });

  // With no team selected `stack list` lists the stacks of every deployment
  // the developer reads. Catches stacks of one name in two deployments, the
  // same team's in two environments or two teams', offered alike, and a read
  // beside the list to name them.
  test('Wire says the deployment each stack it offers lies in, as stack list does in its STACK column', async () => {
    const t = setup({
      root: prod,
      scripts: { ...prodListed, ...described, ...noRuns, ...NONE_SELECTED },
      made: [
        dns(null),
        zone,
        {
          ...stack('stk_x', 'zone'),
          deploymentId: 'dep_platform_staging',
          environment: 'staging',
        },
        {
          ...stack('stk_y', 'zone'),
          deploymentId: 'dep_data_production',
          teamSlug: 'data',
        },
      ],
    });
    const { rows } = await inputsOf(t);
    const before = t.commands.invoked.length;

    await t.command(STACK_COMMANDS.wireInput, rows[0]);

    expect(t.picks[0].items).toMatchObject([
      { label: 'Zone', description: 'zone · platform (production)' },
      { label: 'Zone', description: 'zone · platform (staging)' },
      { label: 'Zone', description: 'zone · data (production)' },
    ]);
    // Each stack names its own deployment: the list is the one read.
    expect(t.commands.invoked.slice(before).map((call) => call.path)).toEqual(['stack list']);
  });

  // A share withdrawn changes no wire of the stack, only whether its
  // deployment may read the output the wire names. Catches Inputs left
  // saying a wire reads an output its deployment may no longer read, whose
  // plan is refused.
  test('a read that finds only where a wire reads from changed redraws its Inputs, which say the output is no longer shared', async () => {
    let readable = true;
    const wired = dns(ZONE_WIRE);
    const t = setup({
      root: prod,
      scripts: { ...prodListed, ...described, ...noRuns },
      made: () => ({
        documents: [
          stacks(
            { ...wired, wiredFrom: { zone_id: { ...wired.wiredFrom.zone_id, readable } } },
            zone,
          ),
        ],
      }),
    });
    const { inputs, rows } = await inputsOf(t);
    expect(drawn(t, rows)[0].description).toBe('wired to platform/zone.zone_id (production)');

    readable = false;
    await t.command(STACK_COMMANDS.refresh);
    await settled();

    expect(t.redrawn).toContainEqual([inputs]);
    expect(drawn(t, await t.children(inputs))[0].description).toBe(
      'wired to platform/zone.zone_id (production) (not shared with this deployment)',
    );
  });

  test('Wire closes the picker and says why when the current stack is the only one', async () => {
    const t = setup({
      root: prod,
      scripts: { ...prodListed, ...described, ...noRuns },
      made: [dns(null)],
    });
    const { rows } = await inputsOf(t);

    await t.command(STACK_COMMANDS.wireInput, rows[0]);

    expect(t.picks).toMatchObject([{ visible: false, items: [] }]);
    expect(t.messages.map(({ level, text }) => [level, text])).toContainEqual([
      'info',
      'There is no other stack to wire from.',
    ]);
    expect(timesRun(t.commands.invoked, 'output list')).toBe(0);
    expect(timesRun(t.commands.invoked, 'stack update')).toBe(0);
  });

  // A stack that has not applied holds no output to check a name against,
  // and the API admits the wire; a plan checks it.
  test('Wire to a stack that lists no output asks for the output’s name', async () => {
    const t = setup({
      root: prod,
      scripts: {
        ...prodListed,
        ...described,
        ...noRuns,
        'output list': { documents: [{ outputs: [] }] },
        'stack update': { documents: [dns(ZONE_WIRE)] },
      },
      made: [dns(null), zone],
      picks: ['zone'],
      inputs: ['zone_id'],
    });
    const { rows } = await inputsOf(t);

    await t.command(STACK_COMMANDS.wireInput, rows[0]);
    await settled();
    expect(t.api.window.showInputBox).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Wire zone_id: dns',
        prompt:
          'zone lists no output yet. The name of its output that zone_id reads, which a plan checks when it reads the wire',
      }),
    );
    expect(t.commands.invoked.find((call) => call.path === 'stack update')?.args).toEqual({
      stack: 'stk_8',
      wire: ['zone_id=stk_z.zone_id'],
    });
  });

  test('Unwire runs stack update --unwire on the input, in the home', async () => {
    const t = setup({
      root: prod,
      scripts: {
        ...prodListed,
        ...described,
        ...noRuns,
        'stack update': { documents: [dns(null)] },
      },
      made: [dns(ZONE_WIRE), zone],
    });
    const { rows } = await inputsOf(t);

    await t.command(STACK_COMMANDS.unwireInput, rows[0]);
    await settled();
    expect(t.commands.invoked.filter((call) => call.path === 'stack update')).toEqual([
      { cwd: HOME, path: 'stack update', args: { stack: 'stk_8', unwire: ['zone_id'] } },
    ]);
    expect(t.progress).toContainEqual(
      expect.objectContaining({ title: 'Unwire zone_id: dns', ended: true }),
    );
    expect(t.messages.map(({ level, text }) => [level, text])).toContainEqual([
      'info',
      'Unwired zone_id of dns',
    ]);
  });

  test('Wire and Unwire with no input row say where they act and run nothing', async () => {
    const t = setup({ root: prod, scripts: prodListed });
    await t.command(STACK_COMMANDS.wireInput);
    await t.command(STACK_COMMANDS.unwireInput);
    expect(t.messages.map(({ text }) => text)).toEqual([
      "This command acts on an input of a stack listed in the Stacks view; choose it from that input's menu.",
      "This command acts on an input of a stack listed in the Stacks view; choose it from that input's menu.",
    ]);
    expect(timesRun(t.commands.invoked, 'stack update')).toBe(0);
  });
});
