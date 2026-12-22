import {
  type CommandFailure,
  CommandUnobservedError,
  type RunCtx,
  stackSlugRule,
} from '@lace-cloud/canvas/engine';
import { describe, expect, test, vi } from 'vitest';
import type * as vscode from 'vscode';
import { fakeCommands, refused, VALID_SOURCE } from '../../engine/__tests__/fake-commands';
import { binding, createRunnerHost, type Form } from '../../engine/runner-host';
import { folder, fsPath, uri } from '../../roots/__tests__/fake-uri';
import { PLANNED_HERE } from '../../stacks/__tests__/stack-fixtures';
import { formAnswerer } from '../form-answerer';
import { type OfferActions, offeringPresenter } from '../offers';
import { type Button, clicked, titleOf } from './fake-messages';
import { fakeQuickPicks } from './fake-quick-pick';

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

const repo = folder('/work/repo');
const PROD = '/work/repo/infra/prod';
const STACK = { id: 'stk_1', slug: 'prod', plannedBy: PLANNED_HERE };
const PORTAL = 'https://portal/o/acme/t/platform/connections/new';

// The account a connection of each cloud is in, by its id there.
const ACCOUNTS: Readonly<Record<string, string>> = {
  aws: '123456789012',
  gcp: 'acme-prod',
  linode: 'E1F2A3B4-C5D6-4E7F-8A9B-0C1D2E3F4A5B',
  kubernetes: 'prod-1',
};

// A connection of the team `platform`'s deployment in `production` as `lace
// connection list` lists it: the cloud it is in, the API's status (`pending`,
// `connected` or `error`), the reason its last check gave, null for none, the
// account it is in and the account that hosts it, null for none.
const connection = (
  id: string,
  name: string,
  status = 'connected',
  cloud = 'aws',
  reason: string | null = null,
  host: { cloud: string; id: string } | null = null,
) => ({
  id,
  name,
  deploymentId: 'dep_platform_production',
  cloud,
  kind: 'deployment',
  account: { cloud, id: ACCOUNTS[cloud] },
  host,
  status,
  status_reason: reason,
  created_at: '2026-09-01T00:00:00Z',
  updated_at: '2026-09-01T00:00:00Z',
  metadata: {},
});
const connections = (...items: ReturnType<typeof connection>[]) => ({ items, createUrl: PORTAL });

// The developer presses Enter on what an input box was opened with: VS Code
// hands back the box's value.
const accept = (opened: vscode.InputBoxOptions) => opened.value;

type Options = {
  // The workspace's folders.
  folders?: vscode.WorkspaceFolder[];
  scripts?: Parameters<typeof fakeCommands>[0];
  // What each input box answers, in order: a value, a promise of one, or
  // what the developer makes of the box as it was opened.
  inputs?: (
    | string
    | undefined
    | Promise<string | undefined>
    | ((opened: vscode.InputBoxOptions) => string | undefined)
  )[];
  // The id of the item each quick pick picks, in order.
  picks?: (string | undefined)[];
  // The files each open dialog answers, in order.
  files?: (string[] | undefined)[];
  // What each message answers, by its text.
  answers?: Record<string, string>;
};

function setup(options: Options = {}) {
  const commands = fakeCommands(options.scripts ?? {});
  const asked: { kind: string; options: unknown; items?: unknown }[] = [];
  const messages: { level: string; text: string; buttons: string[] }[] = [];
  const message = (level: string) =>
    vi.fn(async (text: string, ...buttons: Button[]) => {
      messages.push({ level, text, buttons: buttons.map(titleOf) });
      return clicked(buttons, await options.answers?.[text]);
    });
  // A pick asks once its items are in: what it says, and the items.
  const quickPicks = fakeQuickPicks<{ label: string; id: string }>((items, pick) => {
    asked.push({
      kind: 'pick',
      options: { title: pick.title, placeholder: pick.placeholder },
      items,
    });
    const id = options.picks?.shift();
    return items.find((item) => item.id === id);
  });
  const window = {
    showInputBox: vi.fn(async (opened: vscode.InputBoxOptions) => {
      asked.push({ kind: 'input', options: opened });
      const input = options.inputs?.shift();
      return typeof input === 'function' ? input(opened) : input;
    }),
    createQuickPick: quickPicks.createQuickPick,
    withProgress: vi.fn(async (_opened: unknown, task: () => Promise<unknown>) => task()),
    showOpenDialog: vi.fn(async (opened: vscode.OpenDialogOptions) => {
      asked.push({ kind: 'file', options: opened });
      return options.files?.shift()?.map((path) => uri(path));
    }),
    showInformationMessage: message('info'),
    showWarningMessage: message('warn'),
    showErrorMessage: message('error'),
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
  const report = vi.fn();
  const answerer = formAnswerer({
    api: { window: window as never },
    commands: commands.commands,
    offers,
    sources: { folders: () => options.folders ?? [repo] },
    report,
  });
  // Answers a form of the package's action `id` over `ctx`.
  const answer = (id: string, missing: string[], ctx: RunCtx) => {
    const form = { path: 'stack create', missing, submit: vi.fn(), cancel: vi.fn() } as Form & {
      submit: ReturnType<typeof vi.fn>;
      cancel: ReturnType<typeof vi.fn>;
    };
    answerer(form, { action: binding(id), ctx, target: {} });
    return form;
  };
  return {
    commands,
    window,
    asked,
    picks: quickPicks.picks,
    messages,
    offers,
    report,
    answerer,
    answer,
  };
}

describe('the answerer', () => {
  test("asks for the slug in an input box titled by the action and the root, saying what a slug is, proposing the root's directory name selected, which refuses an empty value and a slug the rule refuses", async () => {
    const t = setup({ inputs: ['prod-eu'] });
    const form = t.answer('create', ['slug'], { root: PROD });
    await settled();

    expect(t.asked).toEqual([
      {
        kind: 'input',
        options: {
          title: 'Create stack: infra/prod',
          prompt: "The stack's slug: its id in lace commands and in the portal",
          placeHolder: 'payments-prod',
          value: 'prod',
          valueSelection: [0, 4],
          validateInput: expect.any(Function),
        },
      },
    ]);
    const { validateInput } = t.window.showInputBox.mock.calls[0][0];
    expect(validateInput?.('')).toBe('Type the slug');
    expect(validateInput?.('prod')).toBeUndefined();
    expect(validateInput?.('payments-prod')).toBeUndefined();
    expect(validateInput?.('Bad Slug!')).toBe(stackSlugRule.description);
    expect(validateInput?.('trailing-')).toBe(stackSlugRule.description);
    expect(form.submit).toHaveBeenCalledWith({ slug: 'prod-eu' });
  });

  // The slug's rule is the API's: the box proposes the folder's name made a
  // slug the rule accepts.
  test.each([
    ['qa-1651', 'qa-1651'],
    ['1foo', 'foo'],
    ['My Stack', 'my-stack'],
    ['terraform_data_marker', 'terraform-data-marker'],
  ])('the slug box of the workspace folder %s opens on %s, selected, and submits it accepted', async (name, slug) => {
    const path = `/work/${name}`;
    const t = setup({ folders: [folder(path)], inputs: [accept] });
    const form = t.answer('create', ['slug'], { root: fsPath(path) });
    await settled();

    expect(t.asked).toMatchObject([
      {
        kind: 'input',
        options: {
          title: `Create stack: ${name}`,
          value: slug,
          valueSelection: [0, slug.length],
        },
      },
    ]);
    expect(stackSlugRule.pattern.test(slug)).toBe(true);
    expect(form.submit).toHaveBeenCalledWith({ slug });
  });

  test.each([
    ['a run whose root is under no workspace folder', [], { root: PROD }],
    ['a run that names no root', undefined, {}],
  ] as const)('the slug box of %s opens empty, proposing nothing', async (_, folders, ctx) => {
    const t = setup({ ...(folders ? { folders: [...folders] } : {}), inputs: ['prod'] });
    const form = t.answer('create', ['slug'], ctx);
    await settled();

    expect(t.asked).toMatchObject([
      { kind: 'input', options: { value: '', valueSelection: [0, 0] } },
    ]);
    expect(form.submit).toHaveBeenCalledWith({ slug: 'prod' });
  });

  // Each item says where its connection reaches in the cloud's own words:
  // its account by the cloud's noun for one, and the account hosting a
  // cluster; never the code the CLI's document carries, nor its status code
  // or its id. Catches a raw cloud id, a status code, or a dropped host.
  test('asks for the connection by a pick of what the CLI lists, nothing filtered, each with where it reaches in its words, and submits the id picked', async () => {
    const t = setup({
      scripts: {
        'connection list': {
          documents: [
            connections(
              connection('conn_1', 'AWS prod'),
              connection('conn_2', 'Old', 'error', 'gcp'),
              connection('conn_3', 'Cluster', 'connected', 'kubernetes', null, {
                cloud: 'gcp',
                id: 'acme-prod',
              }),
            ),
          ],
        },
      },
      picks: ['conn_2'],
    });
    const form = t.answer('create', ['connection'], { root: PROD });
    await settled();

    expect(t.commands.invoked).toEqual([{ cwd: '/home/dev', path: 'connection list', args: {} }]);
    expect(t.asked).toEqual([
      {
        kind: 'pick',
        options: {
          title: 'Create stack: infra/prod',
          placeholder: 'The cloud connection',
        },
        items: [
          { label: 'AWS prod', description: 'AWS account 123456789012', id: 'conn_1' },
          { label: 'Old', description: 'Google Cloud project acme-prod', id: 'conn_2' },
          {
            label: 'Cluster',
            description: 'Kubernetes cluster prod-1 · hosted in Google Cloud project acme-prod',
            id: 'conn_3',
          },
        ],
      },
    ]);
    expect(form.submit).toHaveBeenCalledWith({ connection: 'conn_2' });
  });

  // The reason a connection's last check gave is what tells a broken one
  // apart before a stack is made on it; one with none is detailed by nothing.
  test('details a connection by the reason its last check gave', async () => {
    const reason = 'Lace could not assume the role: AccessDenied';
    const t = setup({
      scripts: {
        'connection list': {
          documents: [
            connections(
              connection('conn_1', 'Akamai prod', 'connected', 'linode'),
              connection('conn_2', 'Old', 'error', 'aws', reason),
            ),
          ],
        },
      },
      picks: ['conn_1'],
    });
    t.answer('create', ['connection'], { root: PROD });
    await settled();

    expect(t.asked[0].items).toEqual([
      {
        label: 'Akamai prod',
        description: 'Akamai Cloud account E1F2A3B4-C5D6-4E7F-8A9B-0C1D2E3F4A5B',
        id: 'conn_1',
      },
      { label: 'Old', description: 'AWS account 123456789012', detail: reason, id: 'conn_2' },
    ]);
  });

  test('the connection pick is on screen, busy and titled by the run, while the connections are listed', async () => {
    const t = setup({ scripts: { 'connection list': { held: true } }, picks: ['conn_1'] });
    const form = t.answer('create', ['connection'], { root: PROD });
    await settled();
    expect(t.picks).toHaveLength(1);
    expect(t.picks[0]).toMatchObject({
      visible: true,
      shownBusy: true,
      busy: true,
      items: [],
      title: 'Create stack: infra/prod',
      placeholder: 'The cloud connection',
    });

    t.commands.held[0].finish([connections(connection('conn_1', 'AWS prod'))]);
    await settled();
    expect(form.submit).toHaveBeenCalledWith({ connection: 'conn_1' });
  });

  test('asks for each argument in the order the form lists them, and submits them together', async () => {
    const t = setup({
      scripts: { 'connection list': { documents: [connections(connection('conn_1', 'AWS'))] } },
      inputs: ['prod'],
      picks: ['conn_1'],
    });
    const form = t.answer('create', ['slug', 'connection'], { root: PROD });
    await settled();

    expect(t.asked.map(({ kind }) => kind)).toEqual(['input', 'pick']);
    expect(form.submit).toHaveBeenCalledOnce();
    expect(form.submit).toHaveBeenCalledWith({ slug: 'prod', connection: 'conn_1' });
    expect(form.cancel).not.toHaveBeenCalled();
  });

  test('asks for the statefile in an open dialog for one file of any name, at the root, titled by the action and the stack', async () => {
    const t = setup({ files: [['/home/dev/pulled.tfstate']] });
    const form = t.answer('import', ['state'], { root: PROD, stack: STACK });
    await settled();

    expect(t.asked).toEqual([
      {
        kind: 'file',
        options: {
          title: 'Import existing resources: prod',
          canSelectFiles: true,
          canSelectFolders: false,
          canSelectMany: false,
          openLabel: 'Select Statefile',
          defaultUri: expect.objectContaining({ path: PROD }),
        },
      },
    ]);
    expect(form.submit).toHaveBeenCalledWith({ state: fsPath('/home/dev/pulled.tfstate') });
  });

  test.each([
    ['the slug', ['slug', 'connection'], {}],
    ['the connection', ['connection'], { picks: [undefined] }],
    ['the statefile', ['state'], { files: [undefined] }],
  ])('a dismissed prompt for %s cancels the form and asks nothing after it', async (_what, missing, given) => {
    const t = setup({
      scripts: { 'connection list': { documents: [connections(connection('conn_1', 'AWS'))] } },
      ...given,
    });
    const form = t.answer('create', missing, { root: PROD });
    await settled();

    expect(form.cancel).toHaveBeenCalledOnce();
    expect(form.submit).not.toHaveBeenCalled();
    expect(t.asked).toHaveLength(1);
  });

  test("an empty connection list cancels the form and says so as the CLI's empty list does, with Open Portal on the page the list names", async () => {
    const said = 'No connections found. Connections are made in the portal.';
    const t = setup({
      scripts: { 'connection list': { documents: [connections()] } },
      inputs: ['prod'],
      answers: { [said]: 'Open Portal' },
    });
    const form = t.answer('create', ['slug', 'connection'], { root: PROD });
    await settled();

    expect(form.cancel).toHaveBeenCalledOnce();
    expect(form.submit).not.toHaveBeenCalled();
    expect(t.picks).toMatchObject([{ visible: false, items: [] }]);
    expect(t.messages).toEqual([{ level: 'info', text: said, buttons: ['Open Portal'] }]);
    expect(t.offers.openPortal).toHaveBeenCalledWith({ kind: 'openPortal', url: PORTAL });
  });

  test('a connection list that cannot be read closes the pick, cancels the form and says why, with the ways out its reason names', async () => {
    const failure: CommandFailure = { reason: 'unauthenticated', message: 'Sign in to Lace first' };
    const t = setup({
      scripts: { 'connection list': refused(failure) },
      answers: { 'Sign in to Lace first': 'Sign In' },
    });
    const form = t.answer('create', ['connection'], { root: PROD });
    await settled();

    expect(form.cancel).toHaveBeenCalledOnce();
    expect(t.messages).toEqual([
      { level: 'error', text: 'Sign in to Lace first', buttons: ['Sign In'] },
    ]);
    expect(t.offers.signIn).toHaveBeenCalled();
    expect(t.picks).toMatchObject([{ visible: false, items: [] }]);
    expect(t.asked).toEqual([]);
  });

  test('a connection list whose stream ended before it finished closes the pick, cancels the form and says to list again', async () => {
    const t = setup({
      scripts: { 'connection list': { fails: new CommandUnobservedError('connection list') } },
    });
    const form = t.answer('create', ['connection'], { root: PROD });
    await settled();

    expect(form.cancel).toHaveBeenCalledOnce();
    expect(t.messages).toEqual([
      {
        level: 'error',
        text: "the engine's stream ended before `lace connection list` exited; run it again",
        buttons: [],
      },
    ]);
    expect(t.picks).toMatchObject([{ visible: false, items: [] }]);
  });

  test('an argument with no prompt cancels the form, asks nothing and says this window cannot ask for it', async () => {
    const t = setup();
    const form = t.answer('create', ['slug', 'region'], { root: PROD });
    await settled();

    expect(form.cancel).toHaveBeenCalledOnce();
    expect(t.asked).toEqual([]);
    expect(t.messages).toEqual([
      {
        level: 'warn',
        text: 'Create stack needs region, which this window cannot ask for',
        buttons: [],
      },
    ]);
  });
});

describe("the answerer of the window's runner", () => {
  // The window's runner over `scripts`, with the answerer of `t`.
  function window(t: ReturnType<typeof setup>) {
    return createRunnerHost({
      commands: () => t.commands.commands.anywhere(),
      presenter: offeringPresenter({
        api: {
          window: t.window as never,
          workspace: { workspaceFolders: [repo] },
          ProgressLocation: { Notification: 15 } as never,
        },
        actions: t.offers,
        confirm: async () => true,
        validate: vi.fn(),
        sources: { folders: () => [repo] },
        report: t.report,
      }),
      answerer: t.answerer,
      onRunLog: () => {},
    });
  }

  test("asks no statefile of a run over a failed run's context: Import the rest reads the one that run was given", async () => {
    const t = setup({
      scripts: {
        'module import': (args) =>
          args.allowPartial
            ? { documents: [] }
            : refused({
                reason: 'import_residual',
                message: '1 resource has no import id',
                importResiduals: [
                  {
                    address: 'aws_s3_bucket.logs',
                    type: 'aws_s3_bucket',
                    reason: 'no id',
                    to: 'module.aws_s3_bucket_logs.aws_s3_bucket.logs',
                    form: '',
                    page: '',
                  },
                ],
              }),
      },
      files: [['/home/dev/pulled.tfstate']],
      answers: { '1 resource has no import id': 'Import the rest' },
    });
    await window(t).run(binding('import'), { root: PROD, stack: STACK });
    await settled();
    await settled();

    expect(t.asked.map(({ kind }) => kind)).toEqual(['file']);
    expect(t.commands.invoked.map(({ args }) => args)).toEqual([
      { stack: 'stk_1', state: fsPath('/home/dev/pulled.tfstate') },
      { stack: 'stk_1', allowPartial: true, state: fsPath('/home/dev/pulled.tfstate') },
    ]);
  });

  test("a superseded form's prompts settle to nothing: only the newer form's run starts", async () => {
    let typeFirst: (slug: string) => void = () => {};
    const t = setup({
      scripts: {
        'connection list': { documents: [connections(connection('conn_1', 'AWS'))] },
        'stack validate': { documents: [VALID_SOURCE] },
        'stack create': { documents: [] },
      },
      inputs: [new Promise((resolve) => (typeFirst = resolve)), 'b'],
      picks: ['conn_1', 'conn_1'],
    });
    const runner = window(t);
    await runner.run(binding('create'), { root: '/work/repo/a' });
    await runner.run(binding('create'), { root: '/work/repo/b' });
    await settled();
    typeFirst('a');
    await settled();

    expect(t.commands.invoked).toEqual([
      { cwd: '/work/repo/a', path: 'stack validate', args: { source: '/work/repo/a' } },
      { cwd: '/work/repo/b', path: 'stack validate', args: { source: '/work/repo/b' } },
      { cwd: '/home/dev', path: 'connection list', args: {} },
      {
        cwd: '/work/repo/b',
        path: 'stack create',
        args: { source: '/work/repo/b', slug: 'b', connection: 'conn_1' },
      },
      // The superseded form's own connection read, after the newer run started: no create follows.
      { cwd: '/home/dev', path: 'connection list', args: {} },
    ]);
  });
});
