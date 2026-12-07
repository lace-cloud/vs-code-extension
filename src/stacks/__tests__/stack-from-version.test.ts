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
const TITLE = 'Create stack from acme/network/linode v1.2.0';
// The team's one connection, as `lace connection list` lists it.
const CONNECTIONS = {
  items: [
    {
      id: 'conn_1',
      name: 'akamai-prod',
      cloud: 'linode',
      kind: 'team',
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

function setup(scripts: Scripts, answers: { inputs?: string[]; picks?: string[] } = {}) {
  const commands = fakeCommands(scripts);
  const messages: { level: string; text: string; buttons: string[] }[] = [];
  const message = (level: string) =>
    vi.fn(async (text: string, ...buttons: Button[]) => {
      messages.push({ level, text, buttons: buttons.map(titleOf) });
      return clicked(buttons, undefined);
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
    create: stackFromVersion(api as never, runner),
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
        'stack create': { documents: [stack('stk_9', 'edge')] },
      },
      { inputs: ['edge'], picks: ['conn_1'] },
    );
    await t.create(EDGE);
    await settled();

    expect(t.commands.invoked).toEqual([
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
    expect(t.messages).toContainEqual({ level: 'info', text: 'Created stack edge', buttons: [] });
    // Its tick is what reads the Stacks tree again.
    expect(t.ticks).toHaveLength(1);
  });

  test('a dismissed slug creates nothing, and the progress ends', async () => {
    const t = setup({ 'connection list': { documents: [CONNECTIONS] } });
    await t.create(EDGE);
    expect(t.commands.paths()).toEqual([]);
    expect(t.progress).toEqual([{ title: TITLE, ended: true }]);
  });

  // A version's stack is made in no directory, so no notice offers Validate.
  test.each<[LaceReason, string]>([
    ['unauthenticated', 'Sign In'],
    ['no_team', 'Select Team'],
  ])('a refusal for %s says the CLI message and offers the way out its reason names', async (reason, way) => {
    const message = `the CLI says ${reason}`;
    const t = setup(
      {
        'connection list': { documents: [CONNECTIONS] },
        'stack create': refused({ reason, message }),
      },
      { inputs: ['edge'], picks: ['conn_1'] },
    );
    await t.create(EDGE);
    await settled();
    expect(t.messages).toEqual([{ level: 'error', text: message, buttons: [way] }]);
  });
});
