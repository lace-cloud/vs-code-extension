import type { CommandRun, LaceReason } from '@lace-cloud/canvas/engine';
import { describe, expect, test, vi } from 'vitest';
import type * as vscode from 'vscode';
import { fakeCommands, HOME, refused, type Scripts } from '../../engine/__tests__/fake-commands';
import { createRunnerHost } from '../../engine/runner-host';
import { folder } from '../../roots/__tests__/fake-uri';
import { type Button, clicked, titleOf } from '../../vscode/__tests__/fake-messages';
import { fakeQuickPicks } from '../../vscode/__tests__/fake-quick-pick';
import { formAnswerer } from '../../vscode/form-answerer';
import { type OfferActions, offeringPresenter } from '../../vscode/offers';
import { moduleRelease, stackFromVersion } from '../stack-from-version';
import { stack } from './stack-fixtures';

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

const repo = folder('/work/repo');
// A module of the registry at one of its versions, as the registry writes it.
const EDGE = { author: 'acme', name: 'network', system: 'linode', version: 'v1.2.0' };
const RELEASE = 'module/acme/network/linode@v1.2.0';
const TITLE = 'Create stack in team platform from acme/network/linode v1.2.0';
// What `lace team current` reports with the team `platform` selected, and
// with none.
const PLATFORM = { 'team current': { documents: [{ slug: 'platform', source: 'config' }] } };
const NONE_SELECTED = { 'team current': { documents: [{ slug: null, source: null }] } };
// The stack `stack create` answers: `edge`, in the deployment of the team
// `team` in the environment `environment`.
const created = (team: string, environment = 'production') => ({
  ...stack('stk_9', 'edge'),
  deploymentId: `dep_${team}_${environment}`,
  teamId: `team_${team}`,
  teamSlug: team,
  environmentId: `env_${environment}`,
  environment,
});
// The one cloud connection `lace connection list` lists: the team
// `platform`'s deployment's in `production`.
const CONNECTIONS = {
  items: [
    {
      id: 'conn_1',
      name: 'akamai-prod',
      deploymentId: 'dep_platform_production',
      cloud: 'linode',
      kind: 'deployment',
      account: { cloud: 'linode', id: 'E1F2A3B4-C5D6-4E7F-8A9B-0C1D2E3F4A5B' },
      host: null,
      status: 'connected',
      status_reason: null,
      created_at: '2026-09-01T00:00:00Z',
      updated_at: '2026-09-01T00:00:00Z',
      metadata: {},
    },
  ],
  createUrl: 'https://portal/o/acme/connections/new',
};

// An item of the connection pick.
type PickItem = { label: string; description?: string; id: string };

// `answers.click` is the button each message the window shows is answered with.
function setup(
  scripts: Scripts,
  answers: { inputs?: string[]; picks?: string[]; click?: string } = {},
) {
  const commands = fakeCommands({ ...PLATFORM, ...scripts });
  const messages: { level: string; text: string; buttons: string[] }[] = [];
  const message = (level: string) =>
    vi.fn(async (text: string, ...buttons: Button[]) => {
      messages.push({ level, text, buttons: buttons.map(titleOf) });
      return clicked(buttons, answers.click);
    });
  // Each input box as it was opened, and each pick as it was titled.
  const boxes: vscode.InputBoxOptions[] = [];
  const quickPicks = fakeQuickPicks<PickItem>((items) => {
    const id = answers.picks?.shift();
    return items.find((item) => item.id === id);
  });
  // Each progress notification's title, and whether its task has ended.
  const progress: { title: string; ended: boolean }[] = [];
  const api = {
    window: {
      showInputBox: vi.fn(async (opened: vscode.InputBoxOptions) => {
        boxes.push(opened);
        return answers.inputs?.shift();
      }),
      createQuickPick: quickPicks.createQuickPick,
      showOpenDialog: vi.fn(),
      withProgress: vi.fn(async (opened: { title: string }, task: () => Promise<unknown>) => {
        const entry = { title: opened.title, ended: false };
        progress.push(entry);
        try {
          return await task();
        } finally {
          entry.ended = true;
        }
      }),
      showInformationMessage: message('info'),
      showWarningMessage: message('warn'),
      showErrorMessage: message('error'),
    },
    workspace: { workspaceFolders: [repo] },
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
  const sources = { folders: () => [repo] };
  const runner = createRunnerHost({
    commands: () => commands.commands.anywhere(),
    presenter: offeringPresenter({
      api: api as never,
      actions: offers,
      confirm: async () => true,
      validate: vi.fn(),
      sources,
      report: vi.fn(),
    }),
    answerer: formAnswerer({
      api: api as never,
      commands: commands.commands,
      offers,
      sources,
      report: vi.fn(),
    }),
    onRunLog: vi.fn(),
  });
  const ticks: CommandRun[] = [];
  runner.onDidTick((run) => ticks.push(run));
  return {
    create: stackFromVersion(api as never, commands.commands, runner, offers),
    api,
    runner,
    commands,
    messages,
    boxes,
    picks: quickPicks.picks,
    progress,
    offers,
    ticks,
  };
}

describe('Create Stack on a version of a Registry module', () => {
  // The release as `lace stack describe` prints a stack's source and
  // `--source-module` reads it, the version as the registry writes it.
  test('names the release by the module axis, its address and its version', () => {
    expect(moduleRelease(EDGE)).toBe(RELEASE);
  });

  test("runs stack create from the release, in the developer's home, with the slug and connection the form asks for, under a progress notification until its run ends", async () => {
    const t = setup(
      {
        'connection list': { documents: [CONNECTIONS] },
        'stack create': { documents: [created('platform')] },
      },
      { inputs: ['edge'], picks: ['conn_1'] },
    );
    await t.create(EDGE);
    await settled();

    expect(t.commands.invoked).toEqual([
      // The selection, read to say whose stack it makes.
      { cwd: HOME, path: 'team current', args: {} },
      { cwd: HOME, path: 'connection list', args: {} },
      {
        cwd: HOME,
        path: 'stack create',
        args: { sourceModule: RELEASE, slug: 'edge', connection: 'conn_1' },
      },
    ]);
    // The slug box asks as Create Stack's does; it proposes nothing, since
    // no directory names the stack.
    expect(t.boxes).toMatchObject([{ title: TITLE, value: '' }]);
    expect(t.picks).toMatchObject([
      {
        title: TITLE,
        items: [
          {
            label: 'akamai-prod',
            description: 'Akamai Cloud account E1F2A3B4-C5D6-4E7F-8A9B-0C1D2E3F4A5B',
            id: 'conn_1',
          },
        ],
      },
    ]);
    expect(t.progress).toEqual([{ title: TITLE, ended: true }]);
    expect(t.messages).toContainEqual({
      level: 'info',
      text: 'Created stack edge (Team: platform, Environment: production)',
      buttons: [],
    });
    // Its tick is what reads the Stacks tree again.
    expect(t.ticks).toHaveLength(1);
  });

  // The team and the environment are the CLI's to send when the create
  // runs: one selected in a terminal while the prompts were open is the
  // stack's. Catches a notice that names the team read before the prompts
  // where the stack lies in another's deployment, one that names the team
  // alone where the team deploys to several environments, and one that calls
  // the deployment a team, where `lace stack create` prints its Team and
  // Environment lines.
  test('its notice names where the stack the CLI answers lies, its team and its environment as stack create prints them, whatever team was selected when it began', async () => {
    const t = setup(
      {
        'connection list': { documents: [CONNECTIONS] },
        'stack create': { documents: [created('data', 'staging')] },
      },
      { inputs: ['edge'], picks: ['conn_1'] },
    );
    await t.create(EDGE);
    await settled();
    expect(t.progress).toEqual([{ title: TITLE, ended: true }]);
    expect(t.messages).toContainEqual({
      level: 'info',
      text: 'Created stack edge (Team: data, Environment: staging)',
      buttons: [],
    });
    // The stack names its own deployment: no read follows its answer.
    expect(t.commands.paths()).toEqual(['team current', 'connection list', 'stack create']);
  });

  // `lace team current` reads only the saved selection, so what it fails on
  // is that file. Catches a create whose own read fails with only a line in
  // a log, or that goes on to ask.
  test('a selection that cannot be read is said, and nothing is asked', async () => {
    const message = 'load current team: read the saved selection: permission denied';
    const t = setup({
      'team current': refused({ reason: 'unspecified', message }),
      'connection list': { documents: [CONNECTIONS] },
    });
    await t.create(EDGE);
    await settled();
    expect(t.messages).toEqual([{ level: 'error', text: message, buttons: [] }]);
    expect(t.boxes).toEqual([]);
    expect(t.progress).toEqual([]);
  });

  // Catches a create whose engine cannot be reached, or whose run rejects,
  // with only a line in a log: each caller of a create logs a rejection and
  // shows nothing.
  test('an engine that cannot be reached is said, and nothing is asked', async () => {
    const t = setup({ 'connection list': { documents: [CONNECTIONS] } });
    const unreachable = { anywhere: () => Promise.reject(new Error('the engine stopped')) };
    await stackFromVersion(t.api as never, unreachable, t.runner, t.offers)(EDGE);
    expect(t.messages).toEqual([{ level: 'error', text: 'the engine stopped', buttons: [] }]);
    expect(t.boxes).toEqual([]);
    expect(t.progress).toEqual([]);
  });

  test('a run that rejects is said once, and its progress ends', async () => {
    const t = setup({ 'connection list': { documents: [CONNECTIONS] } });
    const rejecting = { run: () => Promise.reject(new Error('the engine stopped')) };
    await stackFromVersion(t.api as never, t.commands.commands, rejecting, t.offers)(EDGE);
    expect(t.messages).toEqual([{ level: 'error', text: 'the engine stopped', buttons: [] }]);
    expect(t.progress).toEqual([{ title: TITLE, ended: true }]);
  });

  // With no team selected `lace stack create` asks for a stack of the
  // organization, which deploys through a cloud account's own connection:
  // the API refuses one on any connection `lace connection list` lists.
  // Catches a create that asks for a slug and a team's connection and is
  // then refused, whatever is answered, and a warning that says a team is
  // needed with no way on to select one.
  test('with no team selected, says before it asks anything what a stack of the organization deploys through, names the command that creates one, offers Select Team, and runs nothing', async () => {
    const t = setup(
      {
        ...NONE_SELECTED,
        'connection list': { documents: [CONNECTIONS] },
        'stack create': { documents: [] },
      },
      { inputs: ['shared'], picks: ['conn_1'], click: 'Select Team' },
    );
    await t.create(EDGE);
    await settled();

    expect(t.messages).toEqual([
      {
        level: 'warn',
        text: `No team is selected, so Create Stack would ask for a stack of the organization, which only an org admin creates and which deploys through a cloud account's own connection. An org admin runs: lace stack create <slug> --source-module ${RELEASE} --connection <an id lace account list lists>`,
        buttons: ['Select Team'],
      },
    ]);
    // The button opens the team pick; the create is not run after it.
    expect(t.offers.selectTeam).toHaveBeenCalledTimes(1);
    expect(t.commands.paths()).toEqual(['team current']);
    expect(t.boxes).toEqual([]);
    expect(t.picks).toEqual([]);
    expect(t.progress).toEqual([]);
  });

  test('a dismissed slug creates nothing, and the progress ends', async () => {
    const t = setup({ 'connection list': { documents: [CONNECTIONS] } });
    await t.create(EDGE);
    expect(t.commands.paths()).toEqual(['team current']);
    expect(t.progress).toEqual([{ title: TITLE, ended: true }]);
  });

  // A version's stack is made in no directory, so no notice offers Validate.
  // The refusals are the CLI's: a command with no credentials, one with no
  // organization selected, and the API's refusal of a create naming no team
  // by a caller who is no org admin, which carries no reason of Lace's.
  // Catches a refusal reworded, or offered a way out its reason does not
  // name.
  test.each<[LaceReason, string, string[]]>([
    ['unauthenticated', 'no credentials found', ['Sign In']],
    [
      'no_organization',
      "--org is required (or set LACE_ORGANIZATION, or run 'lace org use <org>')",
      ['Select Organization'],
    ],
    [
      'unspecified',
      "Not an org admin. A stack of a team's deployment is created naming its team, and its environment where the team has several deployments: the `x-team-slug` and `x-environment` headers, or in the CLI the team `lace team use` selected or `--team`, and the environment `lace environment use` selected or `--environment`.",
      [],
    ],
  ])('a refusal for %s says the CLI message and offers the ways out its reason names', async (reason, message, ways) => {
    const t = setup(
      {
        'connection list': { documents: [CONNECTIONS] },
        'stack create': refused({ reason, message }),
      },
      { inputs: ['edge'], picks: ['conn_1'] },
    );
    await t.create(EDGE);
    await settled();
    expect(t.messages).toEqual([{ level: 'error', text: message, buttons: ways }]);
  });

  // The API's refusals of the environment the create named, or did not name
  // for a team with deployments in several, as the CLI ends on them: Lace's
  // `unspecified` reason beside the API's code. Catches either said with no
  // way out, where choosing the environment is it.
  test.each([
    [
      'environment_required',
      'team platform has a deployment in more than one environment: name the environment (production, staging)',
    ],
    [
      'environment_has_no_deployment',
      'Team platform has no deployment in environment qa. Its deployments are in production, staging.',
    ],
  ])('a create the API refuses %s offers Select Environment, which opens the environment pick', async (apiCode, message) => {
    const t = setup(
      {
        'connection list': { documents: [CONNECTIONS] },
        'stack create': refused({ reason: 'unspecified', message, apiCode }),
      },
      { inputs: ['edge'], picks: ['conn_1'], click: 'Select Environment' },
    );
    await t.create(EDGE);
    await settled();
    expect(t.messages).toEqual([
      { level: 'error', text: message, buttons: ['Select Environment'] },
    ]);
    expect(t.offers.selectEnvironment).toHaveBeenCalledWith({ kind: 'selectEnvironment' });
  });
});
