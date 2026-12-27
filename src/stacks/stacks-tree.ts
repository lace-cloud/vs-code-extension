// The Stacks tree: the stacks deployed from the current authoring root
// (`lace stack list --source <root>`), each with its recent runs (`lace run
// list --stack`), and after them, under From the Registry, the stacks made
// from a published version of a Registry module, which a runner plans
// and no directory deploys, so `--source` lists none of them (every page of
// `lace stack list`, kept by their source). A stack made from a version is
// no stack of the root's module: selecting it picks nothing for the root.
// The lists are of the selected team's deployments; with no team selected
// they span the organization, the stacks of every deployment the developer
// reads and, for an org admin, the organization's administration stacks.
// Each row says the deployment its stack lies in, by its team and its
// environment, as Lace's stack label names it, "<stack> · <team>
// (<environment>)" (`stackLook`), read from the stack itself, so a team's
// stacks of one slug in two environments are told apart.
// The view's description names the root (`rootLabel`, among
// the workspace's folders open when the tree is read), then the team the
// lists are of, or the organization with none selected; it follows the
// canvas or the Terraform file the developer turns to (a canvas whose
// folder has left the workspace is no root, and turning to it changes
// nothing), and its title action, there while more than one root is a
// candidate (the context key `lace.stacks.choice`, set each time the tree is
// read), is the pick Open Canvas uses. When the workspace's folders change, the tree is read again,
// and a root whose folder left the workspace is dropped and found again.
//
// A row's actions are the package's bindings — Preview, Apply and Scan for
// drift on a stack, Follow logs and Cancel on a run — each run through the
// window's runner over a `RunCtx` naming the root and the stack, the stack
// with the tree a runner plans it from (`stackRef`), so a stack a runner plans from a Registry
// module's version is previewed and applied with nothing read from the root;
// the tree restates no argument and no confirmation. The tree opens no
// session: the commands run on the Terraform on disk. Open in portal opens the
// page the CLI gave the run. From the palette, Preview, Apply and Scan act on
// a stack of the root `rootToAct` names, picked by the one stack pick
// (`pickStack`); a run's actions act only on a run row, and invoked with none
// they say so.
// A run row offers Cancel only while its run is running (`runLook`); Cancel
// runs under a progress notification titled by the run until its run ends
// (`runUnderProgress`), and the package's notice says how it ended: the
// run's status, or the failure's message.
//
// With no stack deployed from the root, the view's action is Create Stack,
// its welcome's and, while stacks made from a version fill the view, its
// title bar's: the package's `create` binding run through the runner over
// the view's root, under a progress notification until its run ends
// (`runUnderProgress`), titled, as its prompts are, with whose stack it
// makes (`createsWords`): a stack in the selected team's deployment, the
// team as `lace team current` reports it before the run. With no team
// selected `stack create` would ask for a stack of the organization, which
// the API admits from a published module release alone, never a directory:
// Create Stack says so before it asks anything, offering Select Team, and
// runs nothing. The runner's form asks for what `stack create` needs; the
// package's notice says the stack was created, and its tick reads the tree
// again, which lists it.
//
// A stack made from a Registry module's version lists, before its runs, the
// inputs its version declares and the inputs it wires or has not applied yet
// (`stack-wires.ts`), under Inputs: Wire on each, Unwire on each wired one,
// each the CLI's own `stack update` run through the runner; the edit's tick
// reads the tree again, as an apply's does, and a read that finds a stack's
// wires, values, inputs not applied yet or version changed redraws its inputs.
//
// Selecting a stack picks it for the root, and the root's canvas draws its
// badges; the tree redraws the row picked before and the row picked now.
// VS Code redraws an element it was given, by identity, and names each by
// its id (a stack by its root and id, a run by its stack and id), so a menu
// opened on a row before a redraw names the same row after it. It drops what
// it holds under a row it redraws, and every row when it redraws the whole
// tree, until the provider answers its ask again, and a row's menu command
// chosen meanwhile arrives with no row: so the tree reads first and tells
// VS Code to redraw once it holds the answer, and answers VS Code's asks
// from what it read, the stacks and the runs of each stack VS Code asked
// for. A read's answer redraws the whole tree only when it names another
// root or other stacks; else it redraws the rows VS Code holds whose look or
// runs it changed, each kept with its stack as the read found it, and a read
// that changed nothing redraws nothing, so no row loses its element. Only
// what may change the list reads it whole: a tick of the runner's
// store, a change of the account (made in this window or found outside it),
// the view shown again and Refresh (each has the account read itself first),
// a `lace` command that may change something (any the CLI declares more than
// a read) ended in an integrated terminal, a change of the workspace's
// folders, and a change of the root it names. A
// stack row whose look changes with the store (an apply of it started,
// reached a stage or settled) is redrawn at once, with its settled Run, when
// its runs are held, drawn as the store says it ended; they are then read again.
//
// The tree and the root's canvas, whose badges are the picked stack's, read
// the same facts, so one invalidation serves both: each read of the tree
// for what may have changed the stacks (all of the above but a change of
// the folders or of the root, which change no stack) tells the canvas of
// the view's root that its reads are stale, and a tick tells the canvas of
// the root its run was about, whatever root the tree names since; a canvas
// both name is told once.
//
// An apply runs under a progress notification and says how it settled
// (`outcomeNotice`), with the ways out its failure names (Validate is the
// palette's, on the root the apply ran in), or, held for approval, the
// change request it waits on, offering the page of each record that has
// one; a preview opens as a read-only document in the Lace plan language
// (`PREVIEW_LANGUAGE`), whose lines wrap. Each tick of the runner's store
// (a run started or settled, a scan or a cancel done) names its run, whose
// `RunCtx` names the root it was about. The view draws its progress while
// a read of the whole tree is under way, since it shows the tree it holds
// until the read's answer is held, while Refresh or the view shown again has
// the account read itself first, and while the store says a command is
// under way (the package's `commandUnderWay`); it ends it when neither is.
//
// With no root found, the view says why, by the reason finding one gave: no
// folder is open; no directory holds a module yet, and Open Canvas starts
// one; or several do, and Choose Module picks one. When the stacks cannot be
// listed, the view says why by the failure's reason, with the one action
// that gets past it.
import {
  type ActionContribution,
  COMMANDS,
  type CommandsPort,
  commandUnderWay,
  type RunCtx,
  type StackRef,
} from '@lace-cloud/canvas/engine';
import type * as vscode from 'vscode';
import type { Account } from '../account/account';
import type { CanvasPanels } from '../canvas/canvas-panels';
import { commandDocument, failureOf, failureText } from '../engine/command-outcome';
import type { CommandsMapping } from '../engine/commands-mapping';
import { binding, failureAnswers, type RunnerHost } from '../engine/runner-host';
import {
  type AuthoringRoot,
  candidates,
  findRoot,
  folderOpen,
  type RootSources,
  rootAt,
  rootLabel,
  rootOfRun,
  rootPath,
  rootToAct,
  rootUri,
  sameRoot,
} from '../roots/authoring-roots';
import type { RootState } from '../state/root-state';
import { registerCommands } from '../vscode/commands';
import { onDidEndLaceCommand } from '../vscode/lace-command-lines';
import { notice, type OfferActions, offersFor, runNotice } from '../vscode/offers';
import { runUnderProgress } from '../vscode/run-progress';
import type { RunOutput } from './run-output';
import { createsWords, NO_ORGANIZATION_STACK_OF_A_DIRECTORY, selectedTeam } from './stack-owner';
import type { PickStack } from './stack-pick';
import {
  admittedLines,
  fromModuleVersion,
  outcomeNotice,
  previewText,
  type RowLook,
  type Run,
  refusedState,
  rootlessState,
  runLook,
  type Stack,
  type StacksState,
  sameLook,
  stackLook,
  stackRef,
} from './stack-rows';
import {
  inputLook,
  inputsLook,
  listedStacks,
  type StackInput,
  stackInputs,
  stackWires,
  versionOf,
} from './stack-wires';

export const STACKS_VIEW = 'laceStacks';
export const STACKS_STATE = 'lace.stacks.state';
export const STACKS_CHOICE = 'lace.stacks.choice';
export const PREVIEW_SCHEME = 'lace-preview';
// The language of a preview's document, which the manifest contributes with
// its word wrap on. It claims no file: the document is set to it when it
// opens.
export const PREVIEW_LANGUAGE = 'lace-plan';

export const STACK_COMMANDS = {
  refresh: 'lace.refreshStacks',
  chooseModule: 'lace.stacks.chooseModule',
  preview: 'lace.previewStack',
  apply: 'lace.applyStack',
  scan: 'lace.scanStack',
  followLogs: 'lace.followRunLogs',
  cancel: 'lace.cancelRun',
  openInPortal: 'lace.openRunInPortal',
  create: 'lace.stacks.create',
  wireInput: 'lace.stacks.wireInput',
  unwireInput: 'lace.stacks.unwireInput',
} as const;

// How many of a stack's runs its row lists.
const RECENT_RUNS = 10;
const SHOW_OUTPUT = 'Show Output';
// What a preview's progress says while it runs ("Preview waits for one of your
// organization's runners", `lace stack preview --help`).
const PREVIEW_WAITS = "waiting for a runner's plan";

type StackRow = { kind: 'stack'; root: AuthoringRoot; stack: Stack };

export type Row =
  | StackRow
  // The inputs of a stack made from a Registry module's version, and each
  // input; `of` is the stack's row, whose stack the tree's reads keep current.
  | { kind: 'inputs'; of: StackRow }
  | { kind: 'input'; of: StackRow; input: StackInput }
  | { kind: 'run'; root: AuthoringRoot; stack: StackRef; run: Run }
  | { kind: 'registry' }
  | { kind: 'note'; text: string; icon: string };

// The row the stacks made from a Registry module's version are listed under,
// one object for as long as the tree is, so VS Code keeps it expanded across
// redraws.
const FROM_REGISTRY: Row = { kind: 'registry' };

export type StacksTreeApi = {
  window: Pick<
    typeof vscode.window,
    | 'createTreeView'
    | 'withProgress'
    | 'showInformationMessage'
    | 'showWarningMessage'
    | 'showErrorMessage'
    | 'onDidChangeActiveTextEditor'
    | 'onDidEndTerminalShellExecution'
    | 'showTextDocument'
    | 'createQuickPick'
    | 'showInputBox'
  >;
  workspace: Pick<
    typeof vscode.workspace,
    | 'registerTextDocumentContentProvider'
    | 'openTextDocument'
    | 'onDidChangeWorkspaceFolders'
    | 'workspaceFolders'
  >;
  languages: Pick<typeof vscode.languages, 'setTextDocumentLanguage'>;
  commands: Pick<typeof vscode.commands, 'registerCommand' | 'executeCommand'>;
  env: { openExternal: (uri: vscode.Uri) => Thenable<boolean> };
  Uri: Pick<typeof vscode.Uri, 'parse' | 'from'>;
  EventEmitter: typeof vscode.EventEmitter;
  ThemeIcon: typeof vscode.ThemeIcon;
  TreeItemCollapsibleState: typeof vscode.TreeItemCollapsibleState;
  ProgressLocation: typeof vscode.ProgressLocation;
};

export type StacksTreeOptions = {
  api: StacksTreeApi;
  commands: CommandsMapping;
  runner: RunnerHost;
  runOutput: RunOutput;
  account: Pick<Account, 'onDidChange' | 'refreshWith'>;
  offers: OfferActions;
  rootState: RootState;
  panels: Pick<CanvasPanels, 'tick' | 'onDidChangeActive'>;
  sources: RootSources;
  pickStack: PickStack;
  // Lace: Validate Module on a root: what an apply's notice offers.
  validate: (root: AuthoringRoot) => Promise<void>;
  report: (what: string, error: unknown) => void;
};

// Whether a read changed what a stack's inputs draw: its wires and where
// each reads from, the values set on it, the inputs it has not applied yet
// (which an apply settles), or the version it is made from.
const sameInputs = (a: Stack, b: Stack): boolean =>
  JSON.stringify([a.wires, a.wiredFrom, a.variables, a.unappliedInputs, a.source]) ===
  JSON.stringify([b.wires, b.wiredFrom, b.variables, b.unappliedInputs, b.source]);

// Whose stacks one read of the lists is of, as the view's description says
// it after the root: the team selected now (`selectedTeam`), by its slug, or,
// with none selected, the organization `lace org current` reports, each read
// in the developer's home; undefined where neither is selected.
async function whoseLists(home: Pick<CommandsPort, 'invoke'>): Promise<string | undefined> {
  const team = await selectedTeam(home);
  if (team !== null) return team;
  const organization = await commandDocument(home, 'org current', {});
  return organization.slug === null ? undefined : `organization ${organization.slug}`;
}

// A stack row's place among the tree's rows: deployed from the root, or made
// from a Registry module's version, then its stack's id.
const placeOf = (stack: Stack): string =>
  `${fromModuleVersion(stack) ? 'registry' : 'root'} ${stack.id}`;

// The rows with the Run `ended` drawn in place of its row, or undefined when
// they list none: an apply's result says how it ended before a read does.
function settledRows(rows: readonly Row[], ended: Run): Row[] | undefined {
  if (!rows.some((row) => row.kind === 'run' && row.run.id === ended.id)) return undefined;
  return rows.map((row) =>
    row.kind === 'run' && row.run.id === ended.id ? { ...row, run: ended } : row,
  );
}

export function stacksTree(options: StacksTreeOptions): vscode.Disposable {
  const { api, commands, runner, runOutput, rootState, panels, sources, pickStack, report } =
    options;
  const wires = stackWires({ api, commands, runner, offers: options.offers });
  const BINDINGS = {
    preview: binding('preview'),
    apply: binding('apply'),
    scan: binding('scan'),
    followLogs: binding('follow-logs'),
    cancel: binding('run-cancel'),
    create: binding('create'),
  };

  let root: AuthoringRoot | undefined;
  // The root the tree as last read is of, which `root`, the root the next
  // read is of, leaves until that read is held.
  let heldRoot: AuthoringRoot | undefined;
  // The tree as last read, what VS Code's asks are answered from: the stack
  // rows of the view's root, by stack id (the objects VS Code holds, which a
  // pick, an apply's progress and a read that changed a row redraw), the runs
  // of each stack VS Code has asked runs of (`heldRuns`, their one owner),
  // and the look each stack row was last drawn with.
  let shown = new Map<string, StackRow>();
  const drawn = new Map<string, RowLook>();
  // The Inputs row of each stack made from a version VS Code has asked the
  // children of, by stack id: the object a read that changed the stack's
  // inputs redraws.
  const inputsRows = new Map<string, Extract<Row, { kind: 'inputs' }>>();

  // The runs the tree holds of each stack VS Code has asked runs of, by stack
  // id: the read of them started last (`at`, in the order reads of runs
  // start), the answer VS Code's ask reads, and its rows once it is read. A
  // read of the whole tree reads them again for each stack held once its
  // stacks are listed and holds what it read when it lands, keeping a stack
  // asked for meanwhile; a read started earlier never replaces one started
  // later, and no read holds the runs of a stack the tree no longer holds.
  type HeldRuns = { at: number; asked: Promise<Row[]>; read?: Row[] };
  const heldRuns = new Map<string, HeldRuns>();
  let runReadsStarted = 0;
  const nextReadAt = () => ++runReadsStarted;
  // A read of a stack's runs: when it started among them, and its rows.
  type RunsRead = { at: number; rows: Row[] };

  // Holds `rows`, the runs of the stack `id` a read started at `at` read,
  // while the tree holds runs of that stack and no read of them started
  // later is held; answers whether it held them. A stack the tree dropped
  // (a read of the whole tree no longer listed it) takes no read that was
  // under way, so one that comes back has its runs read again.
  function holdRuns(id: string, { at, rows }: RunsRead): boolean {
    const held = heldRuns.get(id);
    if (held === undefined || held.at > at) return false;
    heldRuns.set(id, { at, asked: Promise.resolve(rows), read: rows });
    return true;
  }

  // Reads the runs of a stack row's stack.
  async function readRuns(row: StackRow): Promise<RunsRead> {
    const at = nextReadAt();
    return { at, rows: await runRows(row) };
  }

  // A stack row's runs as the tree holds them, read when VS Code first asks
  // for them.
  function askRuns(row: StackRow): Promise<Row[]> {
    const held = heldRuns.get(row.stack.id);
    if (held) return held.asked;
    const asking: HeldRuns = { at: nextReadAt(), asked: runRows(row) };
    heldRuns.set(row.stack.id, asking);
    void asking.asked.then((rows) => holdRuns(row.stack.id, { at: asking.at, rows }));
    return asking.asked;
  }

  const changed = new api.EventEmitter<Row | Row[] | undefined>();

  // VS Code drops what it holds under a row it is told to redraw, and every
  // row when told to redraw the whole tree, until the provider answers its
  // ask again: a row's menu command chosen meanwhile arrives with no row. So
  // the tree reads what may have changed first, and tells VS Code once it
  // holds the answer, which VS Code's ask then reads with nothing run in
  // between. A read started later supersedes one still under way.
  let readsStarted = 0;
  let latest: Promise<Redraw | undefined> | undefined;
  // Reads of the whole tree under way, and refreshes whose account read is.
  let readsUnderWay = 0;
  let accountReadsUnderWay = 0;
  // Reads the tree and holds what it found, unless a read started later
  // meanwhile; resolves with what VS Code is to redraw of it (`hold`), or
  // undefined when it was superseded. The view draws its progress while it
  // reads.
  function readAndHold(): Promise<Redraw | undefined> {
    const at = ++readsStarted;
    readsUnderWay += 1;
    drawProgress();
    const done = readTree()
      .then((tree) => (at === readsStarted ? hold(tree) : undefined))
      .finally(() => {
        readsUnderWay -= 1;
        drawProgress();
      });
    latest = done;
    return done;
  }

  // The view's progress, drawn while a read of the tree (or of the account ahead of it) or a command
  // of the runner's store is under way; `endProgress` ends the one drawn.
  let endProgress: (() => void) | undefined;
  function drawProgress(): void {
    const busy =
      readsUnderWay > 0 || accountReadsUnderWay > 0 || commandUnderWay(runner.store.getSnapshot());
    if (busy && !endProgress) {
      const ended = new Promise<void>((resolve) => {
        endProgress = resolve;
      });
      void api.window.withProgress({ location: { viewId: STACKS_VIEW } }, () => ended);
    } else if (!busy && endProgress) {
      endProgress();
      endProgress = undefined;
    }
  }
  // The tree read again, and once its answer is held, redrawn as far as it
  // changed: VS Code drops every row when told to redraw the whole tree, so
  // only a change of the root or of its stacks does; a read that changed some
  // rows redraws those, and one that changed nothing redraws nothing.
  function reread(): void {
    void readAndHold().then((toRedraw) => {
      if (toRedraw === 'tree') changed.fire(undefined);
      else if (toRedraw !== undefined && toRedraw.length > 0) changed.fire([...toRedraw]);
    });
  }
  // What may have changed the stacks: the tree is read again and redrawn as
  // far as its answer changed it (`reread`), and the canvas of the view's
  // root and the canvas of the root `ran` names, a ticking run's, are each
  // told their reads are stale, once.
  const refresh = (ran?: AuthoringRoot) => {
    reread();
    if (root) panels.tick(root);
    if (ran && !(root && sameRoot(root, ran))) panels.tick(ran);
  };
  // Refresh and the view shown again: progress at once, then the account
  // reads itself, then the tree is read.
  async function reload(): Promise<void> {
    accountReadsUnderWay += 1;
    drawProgress();
    try {
      await options.account.refreshWith(async () => refresh());
    } finally {
      accountReadsUnderWay -= 1;
      drawProgress();
    }
  }
  // Redraws the shown rows of the stacks `ids` names, each drawn with its
  // look as it is now; VS Code's ask of each one's runs is answered from
  // what the tree holds.
  const redraw = (ids: readonly (string | undefined)[]) => {
    const rows = [...new Set(ids)]
      .map((id) => (id === undefined ? undefined : shown.get(id)))
      .filter((row): row is StackRow => row !== undefined);
    for (const row of rows) drawn.set(row.stack.id, look(row));
    if (rows.length > 0) changed.fire(rows);
  };

  const rootKey = (of: AuthoringRoot) => rootUri(of).toString();

  function setState(state: StacksState, message?: string): void {
    void api.commands.executeCommand('setContext', STACKS_STATE, state);
    view.message = message;
  }

  // The root the developer picks among the workspace's modules.
  const picking: RootSources = {
    ...sources,
    activeCanvas: () => undefined,
    activeTerraformDirectory: () => undefined,
  };

  // What one read of the tree found: whether more than one root is a
  // candidate (`lace.stacks.choice`), the root it names, the view's state
  // and message, and the root's stacks, then the stacks made from a Registry
  // module's version, with the runs of each stack whose runs are held, read
  // again with it, and whose stacks they are (`whose`); or why there are
  // none. A read that failed, whatever step failed, holds no stack and says
  // why by the failure's reason, else its message (`failed`, whose welcome
  // offers Retry).
  type TreeRead = {
    choice: boolean;
    root: AuthoringRoot | undefined;
    whose?: string;
    state: StacksState;
    message?: string;
    stacks: readonly StackRow[];
    runs: ReadonlyMap<string, RunsRead>;
  };

  // What VS Code is to redraw of a read: the whole tree, or these rows.
  type Redraw = 'tree' | readonly Row[];

  async function readTree(): Promise<TreeRead> {
    let choice = false;
    let of = root;
    try {
      // One read of the candidates per read of the tree: the choice, and the
      // root found when the view has none.
      const known = await candidates(sources);
      choice = known.length > 1;
      if (!of) {
        const found = await findRoot(sources, async () => known);
        if (found.kind !== 'root') {
          return {
            choice,
            root: undefined,
            state: rootlessState(found),
            stacks: [],
            runs: new Map(),
          };
        }
        of = found.root;
      }
      const at = of;
      const anywhere = await commands.anywhere();
      // What is named beside the root is whose stacks these lists are.
      // Every page of `stack list` holds the stacks made from a Registry
      // module's version, which `--source` never lists, since no directory
      // deploys one.
      const [listed, all, whose] = await Promise.all([
        commandDocument(anywhere, 'stack list', { source: rootPath(at) }),
        listedStacks(anywhere),
        whoseLists(anywhere),
      ]);
      const made = all.filter(fromModuleVersion);
      const stacks = [...listed.items, ...made].map(
        (stack): StackRow => ({ kind: 'stack', root: at, stack }),
      );
      const runs = new Map(
        await Promise.all(
          stacks
            .filter((row) => heldRuns.has(row.stack.id))
            .map(async (row) => [row.stack.id, await readRuns(row)] as const),
        ),
      );
      return {
        choice,
        root: at,
        whose,
        state: listed.items.length === 0 ? 'noStack' : 'stacks',
        stacks,
        runs,
      };
    } catch (error) {
      const state = refusedState(failureOf(error));
      return {
        choice,
        root: of,
        state,
        message: state === 'failed' ? failureText(error) : undefined,
        stacks: [],
        runs: new Map(),
      };
    }
  }

  // The tree holds what a read found, and the view says it. It answers what
  // VS Code is to redraw: the whole tree when the read names another root or
  // other stacks (which stacks, in which order, and which of them are made
  // from a Registry module's version), with the read's own rows;
  // else the rows VS Code holds, each with its stack as the read found it,
  // and of them those whose look or held runs changed.
  function hold(tree: TreeRead): Redraw {
    void api.commands.executeCommand('setContext', STACKS_CHOICE, tree.choice);
    const sameRoots =
      heldRoot === undefined || tree.root === undefined
        ? heldRoot === tree.root
        : sameRoot(heldRoot, tree.root);
    const places = [...shown.values()].map((row) => placeOf(row.stack));
    const sameStacks =
      sameRoots &&
      places.length === tree.stacks.length &&
      tree.stacks.every((row, at) => placeOf(row.stack) === places[at]);
    root = tree.root;
    heldRoot = tree.root;
    view.description =
      tree.root &&
      [rootLabel(tree.root, sources.folders()), tree.whose]
        .filter((part) => part !== undefined)
        .join(' · ');
    setState(tree.state, tree.message);
    if (!sameStacks) {
      shown = new Map(tree.stacks.map((row) => [row.stack.id, row]));
      inputsRows.clear();
      for (const id of [...heldRuns.keys()]) if (!shown.has(id)) heldRuns.delete(id);
      for (const [id, read] of tree.runs) holdRuns(id, read);
      drawn.clear();
      for (const row of tree.stacks) drawn.set(row.stack.id, look(row));
      return 'tree';
    }
    const redrawn: StackRow[] = [];
    // The Inputs rows of the stacks whose inputs the read changed.
    const rewired: Row[] = [];
    for (const { stack } of tree.stacks) {
      const row = shown.get(stack.id);
      if (row === undefined) continue;
      const inputs = inputsRows.get(stack.id);
      if (inputs !== undefined && !sameInputs(row.stack, stack)) rewired.push(inputs);
      // The row stays the object VS Code holds and redraws, with its stack as
      // the read found it.
      row.stack = stack;
      const read = tree.runs.get(stack.id);
      let runsChanged = false;
      if (read !== undefined) {
        const before = heldRuns.get(stack.id)?.read;
        const held = holdRuns(stack.id, read);
        runsChanged = held && !sameRuns(before, read.rows);
      }
      if (runsChanged || !sameLook(look(row), drawn.get(stack.id))) redrawn.push(row);
    }
    for (const row of redrawn) drawn.set(row.stack.id, look(row));
    return [...redrawn, ...rewired];
  }

  // Whether two reads of a stack's runs draw the same rows: one for one, the
  // same row with the same look.
  function sameRuns(a: readonly Row[] | undefined, b: readonly Row[]): boolean {
    return (
      a !== undefined &&
      a.length === b.length &&
      a.every((row, at) => idOf(row) === idOf(b[at]) && sameLook(look(row), look(b[at])))
    );
  }

  async function runRows(row: StackRow): Promise<Row[]> {
    try {
      const listed = await commandDocument(await commands.anywhere(), 'run list', {
        stack: row.stack.id,
        limit: RECENT_RUNS,
      });
      if (listed.items.length === 0) return [{ kind: 'note', text: 'No runs yet', icon: 'info' }];
      return listed.items.map((run) => ({
        kind: 'run',
        root: row.root,
        stack: stackRef(row.stack),
        run,
      }));
    } catch (error) {
      return [{ kind: 'note', text: failureText(error), icon: 'error' }];
    }
  }

  // The run slot, when it is about the stack `id`.
  const slotOf = (id: string) => {
    const { run } = runner.store.getSnapshot();
    return run?.readOver.stack === id ? run : null;
  };

  // The token of the settled slot whose Run was last held.
  let settledToken: object | undefined;
  // Holds the Run an apply of stack `id` settled with, once per settled slot, as
  // the newest read of its runs until a read started after answers; whether it did.
  function holdSettledRun(id: string): boolean {
    const slot = slotOf(id);
    if (!slot?.run || slot.outcome.kind === 'running' || slot.token === settledToken) return false;
    settledToken = slot.token;
    const read = heldRuns.get(id)?.read;
    const rows = read && settledRows(read, slot.run);
    return rows !== undefined && holdRuns(id, { at: nextReadAt(), rows });
  }

  // A stack row whose look changed with the store, or whose settled Run was drawn,
  // is redrawn at once; its held runs are read again, one read at a time.
  const restacking = new Set<string>();
  const restackAgain = new Set<string>();
  async function restack(id: string | undefined): Promise<void> {
    const row = id === undefined ? undefined : shown.get(id);
    if (!row) return;
    const settled = holdSettledRun(row.stack.id);
    if (!settled && sameLook(look(row), drawn.get(row.stack.id))) return;
    redraw([row.stack.id]);
    if (!heldRuns.has(row.stack.id)) return;
    if (restacking.has(row.stack.id)) {
      restackAgain.add(row.stack.id);
      return;
    }
    restacking.add(row.stack.id);
    try {
      do {
        restackAgain.delete(row.stack.id);
        holdRuns(row.stack.id, await readRuns(row));
      } while (restackAgain.has(row.stack.id));
    } finally {
      restacking.delete(row.stack.id);
    }
    redraw([row.stack.id]);
  }

  // The Inputs row of a stack made from a version, one object for as long as
  // the tree holds the stack's row.
  function inputsRowOf(of: StackRow): Row {
    const held = inputsRows.get(of.stack.id);
    if (held?.of === of) return held;
    const made: Extract<Row, { kind: 'inputs' }> = { kind: 'inputs', of };
    inputsRows.set(of.stack.id, made);
    return made;
  }

  // The inputs of the stack of `of`, as its version declares them and as the
  // stack wires them or has not applied them yet; when the version cannot be
  // read, why, then the inputs the stack wires or has not applied yet.
  async function inputRows(of: StackRow): Promise<Row[]> {
    const version = versionOf(of.stack);
    if (version === undefined) return [];
    const rows = (declared: Parameters<typeof stackInputs>[0]): Row[] =>
      stackInputs(declared, of.stack).map((input) => ({ kind: 'input', of, input }));
    try {
      return rows(await wires.declared(version));
    } catch (error) {
      return [{ kind: 'note', text: failureText(error), icon: 'error' }, ...rows([])];
    }
  }

  const look = (row: Row): RowLook => {
    if (row.kind === 'inputs') return inputsLook(row.of.stack);
    if (row.kind === 'input') return inputLook(row.input, row.of.stack);
    if (row.kind === 'stack') {
      const picked = rootState.stack(row.root)?.id === row.stack.id;
      return stackLook(row.stack, picked, slotOf(row.stack.id));
    }
    if (row.kind === 'run') return runLook(row.run);
    if (row.kind === 'registry') {
      return {
        label: 'From the Registry',
        description: '',
        tooltip: 'The stacks made from a published version of a Registry module',
        icon: 'package',
        contextValue: '',
      };
    }
    return {
      label: row.text,
      description: '',
      tooltip: row.text,
      icon: row.icon,
      contextValue: '',
    };
  };

  // A row's identity across reads, so an expanded stack stays expanded and
  // a menu opened on a row before a redraw names the same row after it.
  const idOf = (row: Row): string | undefined =>
    row.kind === 'stack'
      ? `stack ${rootKey(row.root)} ${row.stack.id}`
      : row.kind === 'run'
        ? `run ${row.stack.id} ${row.run.id}`
        : row.kind === 'registry'
          ? 'registry'
          : row.kind === 'inputs'
            ? `inputs ${rootKey(row.of.root)} ${row.of.stack.id}`
            : row.kind === 'input'
              ? `input ${rootKey(row.of.root)} ${row.of.stack.id} ${row.input.name}`
              : undefined;

  // The rows of the stacks the tree holds that are made from a Registry
  // module's version, or, with `made` false, deployed from the root.
  const heldRows = (made: boolean): StackRow[] =>
    [...shown.values()].filter((row) => fromModuleVersion(row.stack) === made);

  const provider: vscode.TreeDataProvider<Row> = {
    onDidChangeTreeData: changed.event,
    getTreeItem(row) {
      const { label, description, tooltip, icon, contextValue } = look(row);
      return {
        id: idOf(row),
        label,
        description,
        tooltip,
        contextValue,
        iconPath: new api.ThemeIcon(icon),
        collapsibleState:
          row.kind === 'stack' || row.kind === 'inputs'
            ? api.TreeItemCollapsibleState.Collapsed
            : row.kind === 'registry'
              ? api.TreeItemCollapsibleState.Expanded
              : api.TreeItemCollapsibleState.None,
      };
    },
    async getChildren(row) {
      if (row?.kind === 'stack') {
        const runs = askRuns(row);
        return versionOf(row.stack) === undefined ? runs : [inputsRowOf(row), ...(await runs)];
      }
      if (row?.kind === 'inputs') return inputRows(row.of);
      if (row?.kind === 'registry') return heldRows(true);
      if (row) return [];
      // The tree as the latest read holds it, read first when nothing is.
      let answered: Promise<Redraw | undefined>;
      do {
        answered = latest ?? readAndHold();
        await answered;
      } while (answered !== latest);
      return [...heldRows(false), ...(heldRows(true).length > 0 ? [FROM_REGISTRY] : [])];
    },
  };

  const view = api.window.createTreeView(STACKS_VIEW, { treeDataProvider: provider });

  function show(next: AuthoringRoot): void {
    if (root && sameRoot(root, next)) return;
    root = next;
    reread();
  }

  // Runs a stack row's binding over the root and the stack.
  async function runOnStack(
    action: ActionContribution,
    of: AuthoringRoot,
    stack: StackRef,
  ): Promise<void> {
    await runner.run(action, { root: rootPath(of), stack });
  }

  // A preview: under a progress notification that says a runner makes the
  // plan, which waits until one is free, and whose Cancel stops the wait.
  async function preview(of: AuthoringRoot, stack: StackRef): Promise<void> {
    const ctx: RunCtx = { root: rootPath(of), stack };
    await runUnderProgress(
      api,
      runner,
      BINDINGS.preview,
      ctx,
      {},
      { message: PREVIEW_WAITS, cancel: () => void runner.cancel('preview') },
    );
  }

  // An apply: under a progress notification until the run slot settles,
  // then the provider versions its Run ran under an admission, written to
  // the stack's Output channel, and what it settled as, with the ways out
  // its failure names, the package's actions that answer it over the
  // apply's own `RunCtx`, and Show Output. Cancel is the run's explicit
  // cancel.
  async function apply(of: AuthoringRoot, stack: StackRef): Promise<void> {
    const before = runner.store.getSnapshot().run?.token;
    const ctx: RunCtx = { root: rootPath(of), stack };
    await runner.run(BINDINGS.apply, ctx);
    const started = runner.store.getSnapshot().run;
    // The runner refused it (another run is under way) or did not start it.
    if (!started || started.token === before) return;
    const settled = await api.window.withProgress(
      {
        location: api.ProgressLocation.Notification,
        title: `Applying ${stack.slug}`,
        cancellable: true,
      },
      (progress, token) =>
        new Promise<NonNullable<typeof started>>((resolve) => {
          token.onCancellationRequested(() => void runner.cancel('run'));
          const check = () => {
            const slot = runner.store.getSnapshot().run;
            if (!slot || slot.token !== started.token) return;
            if (slot.outcome.kind !== 'running') {
              unsubscribe();
              resolve(slot);
              return;
            }
            const stage = slot.stages.at(-1)?.name;
            if (stage !== undefined) progress.report({ message: stage });
          };
          const unsubscribe = runner.store.subscribe(check);
          check();
        }),
    );
    const { outcome } = settled;
    if (outcome.kind === 'running') return;
    runOutput.write(stack.slug, admittedLines(settled));
    const said = outcomeNotice(stack.slug, { outcome, run: settled.run });
    const offers = { ...options.offers, validate: () => options.validate(of) };
    const answers = said.failure === undefined ? [] : failureAnswers(ctx, said.failure);
    const showOutput = { title: SHOW_OUTPUT };
    const chosen = await runNotice(api, runner, offers, said, answers, [showOutput]);
    if (chosen === showOutput) runOutput.show(stack.slug);
  }

  // A stack row, or, from the palette, a stack of the root the developer
  // names to `verb` a stack of, by the one stack pick. A root not named is
  // said as `rootToAct` says it.
  async function stackOf(
    row: StackRow | undefined,
    verb: string,
  ): Promise<{ of: AuthoringRoot; stack: StackRef } | undefined> {
    if (row) return { of: row.root, stack: stackRef(row.stack) };
    const of = await rootToAct(sources, api.window, `${verb} a stack of`);
    if (!of) return undefined;
    const stack = await pickStack(of, verb);
    return stack && { of, stack };
  }

  const onStack =
    (verb: string, act: (of: AuthoringRoot, stack: StackRef) => Promise<void>) =>
    async (row?: StackRow) => {
      const chosen = await stackOf(row, verb);
      if (chosen) await act(chosen.of, chosen.stack);
    };

  // A run row's action. Invoked with no row (from a keybinding, or a menu
  // whose row the tree no longer holds), it says where it acts and stops.
  const onRun =
    (act: (row: Extract<Row, { kind: 'run' }>) => Promise<unknown>) =>
    async (row?: Extract<Row, { kind: 'run' }>) => {
      if (row) {
        await act(row);
        return;
      }
      void api.window.showInformationMessage(
        "This command acts on a run listed in the Stacks view; choose it from that run's menu.",
      );
    };

  // An input row's action. Invoked with no input row, it says where it acts
  // and stops.
  const onInput =
    (act: (row: Extract<Row, { kind: 'input' }>) => Promise<unknown>) => async (row?: Row) => {
      if (row?.kind === 'input') {
        await act(row);
        return;
      }
      void api.window.showInformationMessage(
        "This command acts on an input of a stack listed in the Stacks view; choose it from that input's menu.",
      );
    };

  // Previews open as read-only documents, one per preview, each in the
  // preview's language.
  const previews = new Map<string, string>();
  let previewCount = 0;
  const previewProvider = api.workspace.registerTextDocumentContentProvider(PREVIEW_SCHEME, {
    provideTextDocumentContent: (uri) => previews.get(uri.path) ?? '',
  });

  // What the runner's store says, as it says it: a preview opens once its
  // plan lands; a run redraws its stack's row; the view's progress follows
  // what is under way; each tick is what may have changed the stacks of the
  // root its run was about.
  let shownPreview: object | undefined;
  const offStore = runner.store.subscribe(() => {
    const slots = runner.store.getSnapshot();
    const { preview, run } = slots;
    drawProgress();
    void restack(run?.readOver.stack);
    if (preview?.outcome.kind === 'succeeded' && preview.token !== shownPreview) {
      const { data } = preview.outcome;
      shownPreview = preview.token;
      previewCount += 1;
      const path = `/${data.stack.slug}-${previewCount}.plan`;
      previews.set(path, previewText(data));
      void api.workspace
        .openTextDocument(api.Uri.from({ scheme: PREVIEW_SCHEME, path }))
        .then((document) => api.languages.setTextDocumentLanguage(document, PREVIEW_LANGUAGE))
        .then((document) => api.window.showTextDocument(document, { preview: false }))
        .then(undefined, (error) => report('opening a stack preview', error));
    }
  });
  const offTick = runner.onDidTick(({ ctx }) => refresh(rootOfRun(sources.folders(), ctx)));

  const subscriptions: vscode.Disposable[] = [
    view,
    changed,
    previewProvider,
    view.onDidChangeSelection(({ selection: [row] }) => {
      if (row?.kind !== 'stack' || fromModuleVersion(row.stack)) return;
      const before = rootState.stack(row.root)?.id;
      rootState.pickStack(row.root, stackRef(row.stack)).then(
        () => redraw([before, row.stack.id]),
        (error) => report('picking a stack', error),
      );
    }),
    view.onDidChangeVisibility(({ visible }) => {
      if (visible) void reload();
    }),
    onDidEndLaceCommand(api.window, ({ path }) => {
      if (path !== undefined && COMMANDS[path].effect !== 'read') refresh();
    }),
    api.window.onDidChangeActiveTextEditor(() => {
      const directory = sources.activeTerraformDirectory();
      const of = directory && rootAt(sources.folders(), directory);
      if (of) show(of);
    }),
    api.workspace.onDidChangeWorkspaceFolders(() => {
      if (root && !folderOpen(root, sources.folders())) root = undefined;
      reread();
    }),
    ...registerCommands(api, {
      [STACK_COMMANDS.refresh]: reload,
      [STACK_COMMANDS.chooseModule]: async () => {
        const chosen = await rootToAct(picking, api.window, 'show the stacks of');
        if (chosen) show(chosen);
      },
      [STACK_COMMANDS.preview]: onStack('preview', preview),
      [STACK_COMMANDS.apply]: onStack('apply', apply),
      [STACK_COMMANDS.scan]: onStack('scan', (of, stack) => runOnStack(BINDINGS.scan, of, stack)),
      [STACK_COMMANDS.followLogs]: onRun(async (row) => {
        runOutput.show(row.stack.slug);
        const ctx: RunCtx = { root: rootPath(row.root), stack: row.stack };
        await runner.run(BINDINGS.followLogs, ctx, { runId: row.run.id });
      }),
      [STACK_COMMANDS.cancel]: onRun(async (row) => {
        const ctx: RunCtx = { root: rootPath(row.root), stack: row.stack };
        await runUnderProgress(api, runner, BINDINGS.cancel, ctx, { runId: row.run.id });
      }),
      [STACK_COMMANDS.openInPortal]: onRun(async (row) => {
        if (row.run.url !== undefined) await api.env.openExternal(api.Uri.parse(row.run.url));
      }),
      [STACK_COMMANDS.create]: async () => {
        if (!root) return;
        const of = root;
        let team: string | null;
        try {
          team = await selectedTeam(await commands.anywhere());
        } catch (error) {
          // The selection cannot be read: said with the ways out its reason names.
          const ways = offersFor(failureOf(error));
          await notice(api, options.offers, 'error', failureText(error), ways);
          return;
        }
        if (team === null) {
          await notice(api, options.offers, 'warn', NO_ORGANIZATION_STACK_OF_A_DIRECTORY, [
            { kind: 'selectTeam' },
          ]);
          return;
        }
        const create = {
          ...BINDINGS.create,
          label: `${BINDINGS.create.label} ${createsWords(team)}`,
        };
        await runUnderProgress(api, runner, create, { root: rootPath(of) });
      },
      [STACK_COMMANDS.wireInput]: onInput((row) => wires.wire(row.of.stack, row.input.name)),
      [STACK_COMMANDS.unwireInput]: onInput((row) => wires.unwire(row.of.stack, row.input.name)),
    }),
  ];
  const offActive = panels.onDidChangeActive((of) => {
    if (folderOpen(of, sources.folders())) show(of);
  });
  const offAccount = options.account.onDidChange(() => refresh());

  return {
    dispose() {
      offActive();
      offAccount();
      offStore();
      offTick();
      endProgress?.();
      for (const subscription of subscriptions) subscription.dispose();
    },
  };
}
