import {
  type ActionContribution,
  CORE_COMMAND_ACTIONS,
  type CommandFailure,
  type LaceReason,
} from '@lace-cloud/canvas/engine';
import { describe, expect, test, vi } from 'vitest';
import { failedWith } from '../../engine/command-outcome';
import type { Noticed } from '../../engine/runner-host';
import { PLANNED_HERE } from '../../stacks/__tests__/stack-fixtures';
import {
  notice,
  type Offer,
  type OfferActions,
  offeringPresenter,
  offersFor,
  runNotice,
  sayingFailure,
} from '../offers';
import { type Button, clicked, shownBy, titleOf } from './fake-messages';

const STACK = { id: 'stk_1', slug: 'prod', plannedBy: PLANNED_HERE };
const CERTIFICATION: CommandFailure = {
  reason: 'no_certification',
  message: 'no certification',
};

const actions = (): OfferActions => ({
  signIn: vi.fn(),
  selectOrganization: vi.fn(),
  selectTeam: vi.fn(),
  openPortal: vi.fn(),
  install: vi.fn(),
  openRecord: vi.fn(),
});

// A window whose boxes click the button titled `answer`.
const window = (answer?: string) => {
  const box = () => vi.fn(async (_text: string, ...buttons: Button[]) => clicked(buttons, answer));
  return { showErrorMessage: box(), showWarningMessage: box(), showInformationMessage: box() };
};

// A window whose boxes click, one box after another as each is shown, the
// buttons titled `answers`, and none once they are used up; `said` is each
// box in the order shown, its text and its buttons' titles.
const clicking = (...answers: string[]) => {
  const said: string[][] = [];
  const box = () =>
    vi.fn(async (text: string, ...buttons: Button[]) => {
      said.push([text, ...buttons.map(titleOf)]);
      return clicked(buttons, answers.shift());
    });
  return {
    said,
    window: { showErrorMessage: box(), showWarningMessage: box(), showInformationMessage: box() },
  };
};

const rejecting = (error: Error) =>
  vi.fn(async () => {
    throw error;
  });
const NO_ORGANIZATION = failedWith({
  reason: 'no_organization',
  message: 'no organization selected',
});
const SIGNED_OUT = failedWith({ reason: 'unauthenticated', message: 'no credentials found' });

describe('the ways out of a failure', () => {
  test('are read from its reason, and the page to open from the URL it carries', () => {
    const failure = (reason: LaceReason, url?: string) => ({ reason, message: 'text', url });
    expect(offersFor(undefined)).toEqual([]);
    expect(offersFor(failure('unauthenticated'))).toEqual([{ kind: 'signIn' }]);
    expect(offersFor(failure('no_organization'))).toEqual([{ kind: 'selectOrganization' }]);
    expect(offersFor(failure('no_certification'))).toEqual([{ kind: 'validate' }]);
    expect(offersFor(failure('stale_certification'))).toEqual([{ kind: 'validate' }]);
    expect(offersFor(failure('source_refused'))).toEqual([{ kind: 'validate' }]);
    expect(offersFor(failure('not_git_repository'))).toEqual([]);
    expect(offersFor(failure('tool_missing', 'https://terraform-docs.io'))).toEqual([
      { kind: 'install', url: 'https://terraform-docs.io' },
    ]);
    expect(offersFor(failure('tool_missing'))).toEqual([]);
    expect(offersFor(failure('unspecified'))).toEqual([]);
    expect(offersFor({ ...failure('unspecified'), apiCode: 'not_found' })).toEqual([]);
  });

  // The failure `lace module docs` ends on where terraform-docs is not
  // installed, as the CLI writes it.
  const TOOL_MISSING: CommandFailure = {
    reason: 'tool_missing',
    message:
      'terraform-docs is not installed or not on PATH; install it from https://github.com/terraform-docs/terraform-docs',
    url: 'https://github.com/terraform-docs/terraform-docs',
    tool: 'terraform-docs',
  };

  test('a notice shows them at its level, then its own buttons, and the offer chosen runs', async () => {
    const shown = window('Install');
    const act = actions();
    const answer = await notice(
      { window: shown } as never,
      act,
      'error',
      TOOL_MISSING.message,
      offersFor(TOOL_MISSING),
      [{ title: 'Show Output' }],
    );
    expect(shownBy(shown.showErrorMessage)).toEqual([
      [TOOL_MISSING.message, 'Install', 'Show Output'],
    ]);
    expect(answer).toBeUndefined();
    expect(act.install).toHaveBeenCalledWith({ kind: 'install', url: TOOL_MISSING.url });
    expect(act.signIn).not.toHaveBeenCalled();
  });

  // The portal page a list names for what it lacks (a team's cloud
  // connections) and a held Run's page are offered by the surface that holds
  // the page. Catches a page offered from a failure's reason, which names
  // none.
  test('a portal page is offered where a surface names it, and Open Portal opens it', async () => {
    const shown = window('Open Portal');
    const act = actions();
    const page = { kind: 'openPortal', url: 'https://portal/connections/new' } as const;
    await notice({ window: shown } as never, act, 'info', 'no connection yet', [page]);
    expect(shownBy(shown.showInformationMessage)).toEqual([['no connection yet', 'Open Portal']]);
    expect(act.openPortal).toHaveBeenCalledWith(page);
  });

  test('Validate is offered only by a notice that names its root, and validates that root', async () => {
    const failure: CommandFailure = { reason: 'no_certification', message: 'no certification' };
    const unnamed = window('Validate');
    await notice(
      { window: unnamed } as never,
      actions(),
      'error',
      'no certification',
      offersFor(failure),
    );
    expect(shownBy(unnamed.showErrorMessage)).toEqual([['no certification']]);

    const named = window('Validate');
    const validate = vi.fn();
    await notice(
      { window: named } as never,
      { ...actions(), validate },
      'error',
      'no certification',
      offersFor(failure),
    );
    expect(shownBy(named.showErrorMessage)).toEqual([['no certification', 'Validate']]);
    expect(validate).toHaveBeenCalledWith({ kind: 'validate' });
  });

  // Catches a host table that names a reason a package action answers, such
  // as a Lock providers of the host's own on `no_lockfile` beside the
  // package's `lock-missing`: two definitions of one way out.
  test("name none for a reason a package action answers: the package's action is its way out", () => {
    const answered = CORE_COMMAND_ACTIONS.flatMap((action) => action.answers ?? []);
    expect(answered).toContain('no_lockfile');
    for (const reason of answered) expect(offersFor({ reason, message: reason })).toEqual([]);
  });

  test("one click is one choice: a button of the notice's own titled as an offer runs no offer", async () => {
    const shown = window();
    const act = actions();
    const own = { title: 'Sign In' };
    shown.showErrorMessage.mockImplementation(async (_text, ...buttons) => buttons.at(-1));
    const answer = await notice(
      { window: shown } as never,
      act,
      'error',
      'sign in first',
      offersFor({ reason: 'unauthenticated', message: 'sign in first' }),
      [own],
    );
    expect(shownBy(shown.showErrorMessage)).toEqual([['sign in first', 'Sign In', 'Sign In']]);
    expect(answer).toBe(own);
    expect(act.signIn).not.toHaveBeenCalled();
  });
});

describe("a notice's button that fails", () => {
  // Every offer the window makes. Catches an offer whose failure reaches the
  // notice's caller, which can only write it to a log: a Validate, an Open
  // Portal, an Install or an Open record clicked with the engine down showing
  // nothing.
  test.each<[string, Offer]>([
    ['Sign In', { kind: 'signIn' }],
    ['Select Organization', { kind: 'selectOrganization' }],
    ['Select Team', { kind: 'selectTeam' }],
    ['Validate', { kind: 'validate' }],
    ['Open Portal', { kind: 'openPortal', url: 'https://portal/teams/new' }],
    ['Install', { kind: 'install', url: 'https://terraform-docs.io' }],
    ['Open GLPI 118', { kind: 'openRecord', record: 'GLPI 118', url: 'https://glpi/118' }],
  ])('%s that fails says why in a notice of its own, and its notice does not reject', async (title, offer) => {
    const shown = clicking(title);
    const failing = rejecting(new Error('the engine stopped'));
    const act: OfferActions = { ...actions(), validate: vi.fn() };
    Object.assign(act, { [offer.kind]: failing });
    await expect(
      notice({ window: shown.window } as never, act, 'warn', 'what happened', [offer]),
    ).resolves.toBeUndefined();
    expect(failing).toHaveBeenCalledWith(offer);
    expect(shown.said).toEqual([['what happened', title], ['the engine stopped']]);
    expect(shownBy(shown.window.showErrorMessage)).toEqual([['the engine stopped']]);
  });

  // Catches a failed offer said with no way on: a team pick with no
  // organization selected, then an organization pick with no credentials.
  test('says the ways out its failure names, each of which says its own failure the same way', async () => {
    const shown = clicking('Select Team', 'Select Organization', 'Sign In');
    const act = {
      ...actions(),
      selectTeam: rejecting(NO_ORGANIZATION),
      selectOrganization: rejecting(SIGNED_OUT),
    };
    await notice({ window: shown.window } as never, act, 'warn', 'needs a team', [
      { kind: 'selectTeam' },
    ]);
    expect(shown.said).toEqual([
      ['needs a team', 'Select Team'],
      ['no organization selected', 'Select Organization'],
      ['no credentials found', 'Sign In'],
    ]);
    expect(act.signIn).toHaveBeenCalledTimes(1);
  });

  // Catches a notice whose offer fails for the reason that offers it, raised
  // again with that offer at each click.
  test('an offer whose own failure names it again is not offered again', async () => {
    const shown = clicking('Select Organization', 'Select Organization');
    const act = { ...actions(), selectOrganization: rejecting(NO_ORGANIZATION) };
    await notice(
      { window: shown.window } as never,
      act,
      'error',
      'no organization selected',
      offersFor(NO_ORGANIZATION.failure),
    );
    expect(shown.said).toEqual([
      ['no organization selected', 'Select Organization'],
      ['no organization selected'],
    ]);
    expect(act.selectOrganization).toHaveBeenCalledTimes(1);
  });

  // Two offers that each fail for the reason that offers the other.
  test('nor is an offer that failed earlier in the chain of notices', async () => {
    const shown = clicking('Select Organization', 'Sign In', 'Select Organization');
    const act = {
      ...actions(),
      selectOrganization: rejecting(SIGNED_OUT),
      signIn: rejecting(NO_ORGANIZATION),
    };
    await notice(
      { window: shown.window } as never,
      act,
      'error',
      'no organization selected',
      offersFor(NO_ORGANIZATION.failure),
    );
    expect(shown.said).toEqual([
      ['no organization selected', 'Select Organization'],
      ['no credentials found', 'Sign In'],
      ['no organization selected'],
    ]);
    expect(act.selectOrganization).toHaveBeenCalledTimes(1);
    expect(act.signIn).toHaveBeenCalledTimes(1);
  });

  // Catches a button a surface adds beside the offers (the publishing guide
  // of an empty registry) whose page cannot be opened, with nothing shown.
  test("a button of the notice's own that carries its run is run by the notice, which says its failure and resolves with the button", async () => {
    const shown = clicking('How to publish a module');
    const guide = { title: 'How to publish a module', run: rejecting(new Error('no browser')) };
    const answer = await notice(
      { window: shown.window } as never,
      actions(),
      'info',
      'No modules are published yet.',
      [],
      [guide],
    );
    expect(guide.run).toHaveBeenCalledTimes(1);
    expect(answer).toBe(guide);
    expect(shown.said).toEqual([
      ['No modules are published yet.', 'How to publish a module'],
      ['no browser'],
    ]);
  });

  // Catches a package answer (Import the rest, Lock providers) whose run
  // rejects, as with the engine down, with nothing shown.
  test('a package answer whose run rejects is said, and its notice does not reject', async () => {
    const shown = clicking('Import the rest');
    const run = rejecting(new Error('the engine stopped'));
    const answer = {
      action: { label: 'Import the rest' } as ActionContribution,
      ctx: { stack: STACK },
      target: {},
    };
    const api = {
      window: {
        ...shown.window,
        withProgress: vi.fn(async (_opened: unknown, task: () => Promise<unknown>) => task()),
      },
      workspace: { workspaceFolders: [] },
      ProgressLocation: { Notification: 15 },
    };
    await expect(
      runNotice(
        api as never,
        { run },
        actions(),
        { level: 'error', text: 'the import stopped', offers: [] },
        [answer],
      ),
    ).resolves.toBeUndefined();
    expect(run).toHaveBeenCalledTimes(1);
    expect(shown.said).toEqual([['the import stopped', 'Import the rest'], ['the engine stopped']]);
  });

  test('a command that fails is said the same way, with the ways out its reason names', async () => {
    const shown = clicking('Sign In');
    const act = actions();
    await sayingFailure({ window: shown.window } as never, act, rejecting(SIGNED_OUT))();
    expect(shown.said).toEqual([['no credentials found', 'Sign In']]);
    expect(act.signIn).toHaveBeenCalledTimes(1);
  });
});

describe("a change request's records", () => {
  test('are offered by the record each opens, and the one chosen opens its page', async () => {
    const shown = window('Open Jira Service Management CHG-7');
    const act = actions();
    const page = {
      kind: 'openRecord',
      record: 'Jira Service Management CHG-7',
      url: 'https://jsm/CHG-7',
    } as const;
    const answer = await notice(
      { window: shown } as never,
      act,
      'info',
      'awaits approval',
      [{ kind: 'openRecord', record: 'GLPI 118', url: 'https://glpi/118' }, page],
      [{ title: 'Show Output' }],
    );
    expect(shownBy(shown.showInformationMessage)).toEqual([
      ['awaits approval', 'Open GLPI 118', 'Open Jira Service Management CHG-7', 'Show Output'],
    ]);
    expect(answer).toBeUndefined();
    expect(act.openRecord).toHaveBeenCalledOnce();
    expect(act.openRecord).toHaveBeenCalledWith(page);
  });
});

describe("the presenter of the window's runner", () => {
  const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
  const repo = {
    uri: { scheme: 'file', path: '/work/repo', fsPath: '/work/repo' },
    name: 'repo',
    index: 0,
  };

  // The presenter over `shown`, telling it `noticed`, with the runner's run
  // and each progress notification recorded: its title, and whether its
  // task has ended.
  function presenter(shown: ReturnType<typeof window>, noticed: () => Noticed | undefined) {
    const validate = vi.fn(async () => {});
    const run = vi.fn(async () => ({ ended: Promise.resolve() }));
    const progress: { title?: string; ended: boolean }[] = [];
    const withProgress = vi.fn(async (opened: { title?: string }, task: () => Promise<unknown>) => {
      const entry = { title: opened.title, ended: false };
      progress.push(entry);
      await task();
      entry.ended = true;
    });
    const report = vi.fn();
    const made = offeringPresenter({
      api: {
        window: { ...shown, withProgress },
        workspace: { workspaceFolders: [repo] },
        ProgressLocation: { Notification: 15 },
      } as never,
      actions: actions(),
      confirm: vi.fn(),
      validate,
      sources: { folders: () => [repo as never] },
      report,
    })({ run, noticed });
    return { made, validate, run, progress, report };
  }

  test("offers, after the failure's ways out, the package actions that answer it, and runs the one chosen", async () => {
    const failure: CommandFailure = {
      reason: 'unauthenticated',
      message: 'no credentials found',
    };
    const shown = window('Answer');
    const ctx = { stack: STACK };
    const answer = { action: { label: 'Answer' } as ActionContribution, ctx, target: { failure } };
    const answers = vi.fn(() => [answer]);
    const { made, run, progress } = presenter(shown, () => ({ ctx, answers }));

    made.notify('error', 'no credentials found', failure);
    await settled();
    expect(answers).toHaveBeenCalledWith(failure);
    expect(shownBy(shown.showErrorMessage)).toEqual([
      ['no credentials found', 'Sign In', 'Answer'],
    ]);
    expect(run).toHaveBeenCalledWith(answer.action, ctx, { failure });
    expect(progress).toEqual([{ title: 'Answer: prod', ended: true }]);
  });

  test('a failure of a run whose RunCtx names a root offers Validate on that root, which the one chosen validates', async () => {
    const shown = window('Validate');
    const { made, validate } = presenter(shown, () => ({
      ctx: { root: '/work/repo/infra/prod', stack: STACK },
      answers: () => [],
    }));

    made.notify('error', 'no certification', CERTIFICATION);
    await settled();
    expect(shownBy(shown.showErrorMessage)).toEqual([['no certification', 'Validate']]);
    expect(validate).toHaveBeenCalledWith({ folder: repo, relative: 'infra/prod' });
  });

  // Catches a Validate clicked on a run's failure while the engine is down,
  // with a line in the log and nothing shown.
  test('a Validate that rejects is said in a notice, and nothing is only reported', async () => {
    const shown = clicking('Validate');
    const { made, validate, report } = presenter(shown.window, () => ({
      ctx: { root: '/work/repo/infra/prod', stack: STACK },
      answers: () => [],
    }));
    validate.mockRejectedValueOnce(new Error('the engine stopped'));

    made.notify('error', 'no certification', CERTIFICATION);
    await settled();
    expect(shown.said).toEqual([['no certification', 'Validate'], ['the engine stopped']]);
    expect(report).not.toHaveBeenCalled();
  });

  test.each([
    ['names no root', { stack: STACK }],
    ['names a root under no workspace folder', { root: '/elsewhere/infra', stack: STACK }],
  ])('a failure of a run whose RunCtx %s offers no Validate', async (_why, ctx) => {
    const shown = window('Validate');
    const { made, validate } = presenter(shown, () => ({ ctx, answers: () => [] }));

    made.notify('error', 'no certification', CERTIFICATION);
    await settled();
    expect(shownBy(shown.showErrorMessage)).toEqual([['no certification']]);
    expect(validate).not.toHaveBeenCalled();
  });

  test('a package action titled as an offer runs alone when its own button is clicked', async () => {
    const shown = window();
    shown.showErrorMessage.mockImplementation(async (_text, ...buttons) => buttons.at(-1));
    const ctx = { root: '/work/repo/infra/prod', stack: STACK };
    const answer = {
      action: { label: 'Validate' } as ActionContribution,
      ctx,
      target: { failure: CERTIFICATION },
    };
    const { made, validate, run } = presenter(shown, () => ({ ctx, answers: () => [answer] }));

    made.notify('error', 'no certification', CERTIFICATION);
    await settled();
    expect(shownBy(shown.showErrorMessage)).toEqual([['no certification', 'Validate', 'Validate']]);
    expect(run).toHaveBeenCalledWith(answer.action, ctx, { failure: CERTIFICATION });
    expect(validate).not.toHaveBeenCalled();
  });

  test('asks for no answer of a notice that carries no failure', async () => {
    const shown = window();
    const answers = vi.fn(() => []);
    const { made } = presenter(shown, () => ({ ctx: { stack: STACK }, answers }));

    made.notify('info', 'Created stack prod');
    await settled();
    expect(answers).not.toHaveBeenCalled();
    expect(shown.showInformationMessage).toHaveBeenCalledWith('Created stack prod');
  });
});
