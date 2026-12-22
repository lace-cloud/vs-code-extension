import { CommandExitError, CommandUnobservedError } from '@lace-cloud/canvas/engine';
import { describe, expect, test, vi } from 'vitest';
import {
  failsWith,
  fakeCommands,
  type Invoked,
  refused,
  type Script,
  type Scripts,
  timesRun,
} from '../../engine/__tests__/fake-commands';
import { windowOffers } from '../../features';
import { type Button, clicked, shownBy } from '../../vscode/__tests__/fake-messages';
import { fakeQuickPicks } from '../../vscode/__tests__/fake-quick-pick';
import {
  type Account,
  accountControls,
  createAccount,
  SELECT_ENVIRONMENT,
  SELECT_ORGANIZATION,
  SELECT_TEAM,
} from '../account';
import { selectionStatus } from '../scope';
import { outsideSignals, signedInAs } from './fake-outside';
import { statusBarOver } from './fake-status-bar';

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

const ORGS = {
  items: [
    { slug: 'acme', name: 'Acme', role: 'owner' },
    { slug: 'globex', name: 'Globex', role: 'member' },
  ],
};
// A deployment in `environment`, as `lace team list` names each of a team's
// deployments: by its environment, and whether the developer may act in it,
// which they may unless `mayAct` says otherwise.
const deployment = (environment: string, mayAct = true) => ({
  environment,
  reader: { mayAct },
});
// A team as `lace team list` lists it, with a deployment in each of
// `environments`: one, in production, unless they are named.
const team = (slug: string, environments: readonly string[] = ['production']) => ({
  name: slug[0].toUpperCase() + slug.slice(1),
  slug,
  description: '',
  deployments: environments.map((environment) => deployment(environment)),
});
const TEAM_CREATE_URL = 'https://portal/o/globex/teams/new';
const teams = (...slugs: string[]) => ({
  items: slugs.map((slug) => team(slug)),
  nextCursor: null,
  hasMore: false,
  createUrl: TEAM_CREATE_URL,
});
type Current = { slug: string; source: 'config' | 'env' } | { slug: null; source: null };
const current = (slug: string | null, source: 'config' | 'env' = 'config'): Current =>
  slug === null ? { slug: null, source: null } : { slug, source };

const SIGNED_OUT = refused({ reason: 'unauthenticated', message: 'no credentials found' });

// The selection `org use`, `team use`, `team clear`, `environment use` and
// `environment clear` leave saved in `organization`.
const saved = (organization: string, team: string | null, environment: string | null = null) => ({
  organization,
  team,
  environment,
});

// The account a developer signed in as `usr_1` with `acme` selected has:
// scripts the test changes as a terminal would.
const signedIn = (): Record<string, Script> => ({
  whoami: { documents: [signedInAs('usr_1')] },
  'org current': { documents: [current('acme')] },
  'team current': { documents: [current('platform')] },
  'environment current': { documents: [current(null)] },
});
const reads = (invoked: readonly Invoked[]) => timesRun(invoked, 'whoami');

// What a command of the account ran: the invocations it made, up to the
// account's own read that follows a change, which begins with `whoami`.
const ranBy = (invoked: readonly Invoked[]): Invoked[] => {
  const read = invoked.findIndex((call) => call.path === 'whoami');
  return read === -1 ? [...invoked] : invoked.slice(0, read);
};

// An account over scripted commands, once its first read of the account
// has settled; `since()` is what was invoked after that.
async function setup(
  scripts: Parameters<typeof fakeCommands>[0],
  picks: (string | undefined)[] = [],
) {
  const commands = fakeCommands(scripts);
  const outside = outsideSignals();
  // Each pick answers with the item of the next slug in `picks`, or, for the item that names no
  // team, of its label; none dismisses it.
  const quickPicks = fakeQuickPicks<{ label: string; description?: string; slug: string | null }>(
    (items) => {
      const named = picks.shift();
      return items.find((item) => (item.slug ?? item.label) === named);
    },
  );
  const api = {
    window: {
      ...outside.window,
      withProgress: vi.fn(async (_options, task) =>
        task({ report: vi.fn() }, { onCancellationRequested: () => ({ dispose: () => {} }) }),
      ),
      showInformationMessage: vi.fn(
        async (_text: string, ..._actions: string[]): Promise<string | undefined> => undefined,
      ),
      showWarningMessage: vi.fn(
        async (_text: string, ..._actions: string[]): Promise<string | undefined> => undefined,
      ),
      showErrorMessage: vi.fn(async () => undefined),
      createQuickPick: quickPicks.createQuickPick,
    },
    env: { openExternal: vi.fn(async () => true), clipboard: { writeText: vi.fn(async () => {}) } },
    Uri: { parse: (url: string) => ({ url }) },
    ProgressLocation: { Notification: 15 },
  };
  const report = vi.fn();
  const account = createAccount(commands.commands, api as never, report);
  const changed = vi.fn();
  account.onDidChange(changed);
  await settled();
  const from = commands.invoked.length;
  const since = () => ranBy(commands.invoked.slice(from));
  return { commands, api, account, changed, picks: quickPicks.picks, outside, report, since };
}

describe('selecting the organization', () => {
  test('picks from org list, marks the current one, runs org use and goes on to the team', async () => {
    const { account, changed, picks, since } = await setup(
      {
        'org list': { documents: [ORGS] },
        'org current': { documents: [current('acme')] },
        'org use': { documents: [saved('globex', null)] },
        'team list': { documents: [teams('platform', 'data')] },
        'team current': { documents: [current(null)] },
        'team use': { documents: [saved('globex', 'data')] },
        'environment current': { documents: [current(null)] },
      },
      ['globex', 'data'],
    );
    await account.selectOrganization();

    expect(picks[0].items.map((item) => [item.label, item.description])).toEqual([
      ['Acme', 'acme · current · owner'],
      ['Globex', 'globex · member'],
    ]);
    expect(picks[0].items.some((item) => 'detail' in item)).toBe(false);
    expect(picks[1].items.map((item) => [item.label, item.description])).toEqual([
      ['Platform', 'platform'],
      ['Data', 'data'],
      ['No team', 'current · commands act in the organization'],
    ]);
    expect(picks[0].placeholder).toBe('Select a Lace organization');
    expect(picks[1].placeholder).toBe('Select a Lace team');
    expect(
      since()
        .filter((c) => c.path.startsWith('team '))
        .map((c) => [c.path, c.args]),
    ).toEqual([
      ['team list', { org: 'globex', limit: 500 }],
      ['team current', { org: 'globex' }],
      ['team use', { team: 'data', org: 'globex' }],
    ]);
    expect(
      since()
        .filter((c) => c.path.endsWith(' use'))
        .map((c) => c.path),
    ).toEqual(['org use', 'team use']);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  test('a row whose name is its slug names it once, with the current mark and the role on the same line', async () => {
    const { account, picks } = await setup(
      {
        'org list': {
          documents: [
            {
              items: [
                { slug: 'raji', name: 'raji', role: 'admin' },
                { slug: 'new-qxf2-qa', name: 'new-qxf2-qa', role: 'admin' },
              ],
            },
          ],
        },
        'org current': { documents: [current('raji')] },
        'org use': { documents: [saved('new-qxf2-qa', null)] },
        'team list': {
          documents: [
            {
              ...teams('new-delhi-qa'),
              items: [{ ...team('new-delhi-qa'), name: 'new-delhi-qa' }],
            },
          ],
        },
        'team current': { documents: [current('new-delhi-qa')] },
        'team use': { documents: [saved('new-qxf2-qa', 'new-delhi-qa')] },
        'environment current': { documents: [current(null)] },
      },
      ['new-qxf2-qa', 'new-delhi-qa'],
    );
    await account.selectOrganization();

    expect(picks[0].items.map((item) => [item.label, item.description])).toEqual([
      ['raji', 'current · admin'],
      ['new-qxf2-qa', 'admin'],
    ]);
    expect(picks[1].items.map((item) => [item.label, item.description])).toEqual([
      ['new-delhi-qa', 'current'],
      ['No team', 'commands act in the organization'],
    ]);
  });

  test('the organization pick is on screen, busy, while the organizations are read', async () => {
    const { commands, account, picks } = await setup({
      'org list': { held: true },
      'org current': { documents: [current('acme')] },
    });
    const selecting = account.selectOrganization();
    await settled();
    expect(picks).toHaveLength(1);
    expect(picks[0]).toMatchObject({
      visible: true,
      shownBusy: true,
      busy: true,
      items: [],
      placeholder: 'Select a Lace organization',
    });

    commands.held[0].finish([ORGS]);
    await settled();
    expect(picks[0].busy).toBe(false);
    expect(picks[0].items.map((item) => item.label)).toEqual(['Acme', 'Globex']);
    picks[0].dismiss();
    await selecting;
  });

  test('the team pick is on screen, busy, while the organization is saved and its teams are read', async () => {
    const { commands, account, changed, picks, since } = await setup(
      {
        'org list': { documents: [ORGS] },
        'org current': { documents: [current('acme')] },
        'org use': { held: true },
        'team list': { documents: [teams('platform', 'data')] },
        'team current': { documents: [current(null)] },
        'team use': { documents: [saved('globex', 'data')] },
        'environment current': { documents: [current(null)] },
      },
      ['globex', 'data'],
    );
    const selecting = account.selectOrganization();
    await settled();
    expect(picks).toHaveLength(2);
    expect(picks[1]).toMatchObject({
      visible: true,
      shownBusy: true,
      busy: true,
      items: [],
      placeholder: 'Select a Lace team',
    });
    expect(since().map((c) => c.path)).toEqual(['org list', 'org current', 'org use']);

    commands.held[0].finish([saved('globex', null)]);
    await selecting;
    expect(picks[1].items.map((item) => item.label)).toEqual(['Platform', 'Data', 'No team']);
    expect(since().map((c) => c.path)).toEqual([
      'org list',
      'org current',
      'org use',
      'team list',
      'team current',
      'team use',
      'environment current',
    ]);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  test('an organization saved while its team pick was dismissed is still announced', async () => {
    const { commands, account, changed, picks } = await setup(
      {
        'org list': { documents: [ORGS] },
        'org current': { documents: [current('acme')] },
        'org use': { held: true },
      },
      ['globex'],
    );
    const selecting = account.selectOrganization();
    await settled();
    picks[1].dismiss();
    commands.held[0].finish([saved('globex', null)]);
    await selecting;
    expect(commands.paths()).not.toContain('team use');
    expect(changed).toHaveBeenCalledTimes(1);
  });

  test('an organization that cannot be saved closes the team pick and fails the command', async () => {
    const { commands, account, changed, picks } = await setup(
      {
        'org list': { documents: [ORGS] },
        'org current': { documents: [current('acme')] },
        'org use': refused({ reason: 'unauthenticated', message: 'no credentials' }),
      },
      ['globex'],
    );
    await expect(account.selectOrganization()).rejects.toThrow('no credentials');
    expect(picks[1]).toMatchObject({ visible: false, disposed: true });
    expect(commands.paths()).not.toContain('team list');
    expect(changed).not.toHaveBeenCalled();
  });

  test('with the organization set by the environment, the pick says so', async () => {
    const { account, picks } = await setup({
      'org list': { documents: [ORGS] },
      'org current': { documents: [current('acme', 'env')] },
    });
    await account.selectOrganization();
    expect(picks[0].placeholder).toBe(
      'LACE_ORGANIZATION sets the organization; the choice made here is saved and applies once that variable is unset',
    );
  });

  test('dismissing the pick saves nothing and announces nothing', async () => {
    const { commands, account, changed } = await setup({
      'org list': { documents: [ORGS] },
      'org current': { documents: [current('acme')] },
    });
    await account.selectOrganization();
    expect(commands.paths()).not.toContain('org use');
    expect(changed).not.toHaveBeenCalled();
  });

  test('an account in no organization says so and leaves no pick open', async () => {
    const { api, account, changed, picks } = await setup({
      'org list': { documents: [{ items: [] }] },
      'org current': { documents: [current(null)] },
    });
    await account.selectOrganization();
    expect(picks[0]).toMatchObject({ visible: false, items: [] });
    expect(api.window.showInformationMessage).toHaveBeenCalledWith(
      'Your Lace account belongs to no organization yet. Organizations are created in the portal.',
    );
    expect(changed).not.toHaveBeenCalled();
  });
});

describe('selecting the team', () => {
  test('lists and saves a team of the current organization, naming none', async () => {
    const { account, since } = await setup(
      {
        'team list': { documents: [teams('platform', 'data')] },
        'team current': { documents: [current('platform')] },
        'team use': { documents: [saved('acme', 'data')] },
        'environment current': { documents: [current(null)] },
      },
      ['data'],
    );
    await account.selectTeam();
    expect(since().map((c) => [c.path, c.args])).toEqual([
      ['team list', { limit: 500 }],
      ['team current', {}],
      ['team use', { team: 'data' }],
      ['environment current', {}],
    ]);
  });

  // Catches a pick that offers no way back to the organization once a team
  // is selected, one that marks a team current while none is, and a No team
  // saved as a team's slug.
  test('offers the organization itself beside the teams, No team, which clears the saved team with team clear', async () => {
    const { account, changed, picks, since } = await setup(
      {
        'team list': { documents: [teams('platform', 'data')] },
        'team current': { documents: [current('platform')] },
        'team clear': { documents: [saved('acme', null)] },
      },
      ['No team'],
    );
    await account.selectTeam();
    expect(picks[0].items.map(({ label, description }) => ({ label, description }))).toEqual([
      { label: 'Platform', description: 'platform · current' },
      { label: 'Data', description: 'data' },
      { label: 'No team', description: 'commands act in the organization' },
    ]);
    expect(since().map((c) => [c.path, c.args])).toEqual([
      ['team list', { limit: 500 }],
      ['team current', {}],
      ['team clear', {}],
    ]);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  test('with no team selected, No team is the current one', async () => {
    const { account, picks } = await setup({
      'team list': { documents: [teams('platform')] },
      'team current': { documents: [current(null)] },
    });
    await account.selectTeam();
    expect(picks[0].items.map(({ label, description }) => ({ label, description }))).toEqual([
      { label: 'Platform', description: 'platform' },
      { label: 'No team', description: 'current · commands act in the organization' },
    ]);
  });

  // Catches a No team chosen after an organization cleared in the current
  // organization, not the one just picked.
  test('No team chosen after an organization clears the team in that organization', async () => {
    const { account, since } = await setup(
      {
        'org list': { documents: [ORGS] },
        'org current': { documents: [current('acme')] },
        'org use': { documents: [saved('globex', null)] },
        'team list': { documents: [teams('platform', 'data')] },
        'team current': { documents: [current(null)] },
        'team clear': { documents: [saved('globex', null)] },
      },
      ['globex', 'No team'],
    );
    await account.selectOrganization();
    expect(since().at(-1)).toMatchObject({ path: 'team clear', args: { org: 'globex' } });
  });

  test('the team pick is on screen, busy, while the teams are read', async () => {
    const { commands, account, picks } = await setup({
      'team list': { held: true },
      'team current': { documents: [current('platform', 'env')] },
    });
    const selecting = account.selectTeam();
    await settled();
    expect(picks[0]).toMatchObject({ visible: true, shownBusy: true, busy: true, items: [] });

    commands.held[0].finish([teams('platform', 'data')]);
    await settled();
    expect(picks[0].placeholder).toBe(
      'LACE_TEAM sets the team; the choice made here is saved and applies once that variable is unset',
    );
    picks[0].dismiss();
    await selecting;
  });

  test('an organization with no team says teams are made in the portal, and leaves no pick open', async () => {
    const { api, account, commands, changed, picks } = await setup({
      'team list': { documents: [teams()] },
      'team current': { documents: [current(null)] },
    });
    await account.selectTeam();
    expect(picks[0]).toMatchObject({ visible: false, items: [] });
    expect(api.window.showInformationMessage).toHaveBeenCalledWith(
      'This organization has no team yet. Teams are created in the portal.',
      'Open Portal',
    );
    await settled();
    expect(api.env.openExternal).not.toHaveBeenCalled();
    expect(commands.paths()).not.toContain('team use');
    expect(changed).not.toHaveBeenCalled();
  });

  test('Open Portal on an organization with no team opens the page team list names for making one', async () => {
    const { api, account } = await setup({
      'team list': { documents: [teams()] },
      'team current': { documents: [current(null)] },
    });
    api.window.showInformationMessage.mockResolvedValueOnce('Open Portal');
    await account.selectTeam();
    await settled();
    expect(api.env.openExternal).toHaveBeenCalledWith({ url: TEAM_CREATE_URL });
  });
});

// `lace team list` of an organization whose team `platform` has deployments
// in production and staging, and whose team `data` has one, in production.
const PLACED = {
  ...teams(),
  items: [team('platform', ['production', 'staging']), team('data')],
};

describe('selecting the environment', () => {
  // Catches a pick that lists environments other than those of the selected
  // team's deployments, one that marks an environment current while another
  // is, and an environment saved by any command but environment use.
  test("lists the environments of the selected team's deployments and saves one with environment use", async () => {
    const { account, changed, picks, since } = await setup(
      {
        'team list': { documents: [PLACED] },
        'team current': { documents: [current('platform')] },
        'environment current': { documents: [current('production')] },
        'environment use': {
          documents: [saved('acme', 'platform', 'staging')],
        },
      },
      ['staging'],
    );
    await account.selectEnvironment();
    expect(picks[0].items.map(({ label, description }) => ({ label, description }))).toEqual([
      { label: 'production', description: 'current' },
      { label: 'staging', description: '' },
      { label: 'No environment', description: 'commands name no environment' },
    ]);
    expect(picks[0].placeholder).toBe('Select a Lace environment');
    expect(since().map((c) => [c.path, c.args])).toEqual([
      ['team list', { limit: 500 }],
      ['team current', {}],
      ['environment current', {}],
      ['environment use', { environment: 'staging' }],
    ]);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  // Catches a No environment saved as an environment's name, and one that
  // leaves the saved environment in place.
  test('No environment, current while none is selected, clears the saved environment with environment clear', async () => {
    const { account, changed, picks, since } = await setup(
      {
        'team list': { documents: [PLACED] },
        'team current': { documents: [current('platform')] },
        'environment current': { documents: [current(null)] },
        'environment clear': { documents: [saved('acme', 'platform')] },
      },
      ['No environment'],
    );
    await account.selectEnvironment();
    expect(picks[0].items.at(-1)).toMatchObject({
      label: 'No environment',
      description: 'current · commands name no environment',
    });
    expect(since().at(-1)).toMatchObject({ path: 'environment clear', args: {} });
    expect(changed).toHaveBeenCalledTimes(1);
  });

  // Catches a choice offered where the team's one deployment is the one
  // every command acts in, and a pick left open with nothing to choose.
  test("a team with one deployment offers nothing to choose and names that deployment's environment", async () => {
    const { api, account, changed, commands, picks } = await setup({
      'team list': { documents: [PLACED] },
      'team current': { documents: [current('data')] },
      'environment current': { documents: [current(null)] },
    });
    await account.selectEnvironment();
    expect(picks[0]).toMatchObject({ visible: false, items: [] });
    expect(api.window.showInformationMessage).toHaveBeenCalledWith(
      'Team "data" has one deployment, in production: commands act in it.',
    );
    expect(commands.paths()).not.toContain('environment use');
    expect(changed).not.toHaveBeenCalled();
  });

  // Catches a saved environment that holds no deployment of the team and
  // that no pick offers to leave, where every command of the team is refused.
  test("a team with one deployment and another environment saved offers its deployment's environment, and No environment", async () => {
    const { account, picks } = await setup({
      'team list': { documents: [PLACED] },
      'team current': { documents: [current('data')] },
      'environment current': { documents: [current('staging')] },
    });
    await account.selectEnvironment();
    expect(picks[0].items.map((item) => item.label)).toEqual(['production', 'No environment']);
  });

  // Catches an environment pick left open over nothing to choose, one that
  // says nothing of why, and an environment saved for a team that has no
  // deployment in it.
  test.each([
    [
      'no team and no environment selected',
      current(null),
      "No team is selected. An environment is chosen among the selected team's deployments: select a team first.",
    ],
    [
      'a team with no deployment',
      current('search'),
      'Team "search" has no deployment yet. An org admin makes one in the portal.',
    ],
    [
      'a team the list does not name',
      current('payments'),
      'The selected team "payments" is not one of the teams you can see.',
    ],
  ] as const)('with %s, says why there is nothing to choose and saves nothing', async (_, selected, said) => {
    const { api, account, since } = await setup({
      'team list': { documents: [{ ...PLACED, items: [...PLACED.items, team('search', [])] }] },
      'team current': { documents: [selected] },
      'environment current': { documents: [current(null)] },
    });
    await account.selectEnvironment();
    expect(api.window.showInformationMessage).toHaveBeenCalledWith(said);
    expect(since().map((c) => c.path)).toEqual([
      'team list',
      'team current',
      'environment current',
    ]);
  });

  // Catches a pick that saves an environment as if it applied while
  // LACE_ENVIRONMENT decides, one that names another variable, and one that
  // calls the engine's process environment an environment beside Lace's.
  test('with the environment set by its variable, the pick says so, naming the variable alone', async () => {
    const { account, picks } = await setup({
      'team list': { documents: [PLACED] },
      'team current': { documents: [current('platform')] },
      'environment current': { documents: [current('staging', 'env')] },
    });
    await account.selectEnvironment();
    expect(picks[0].placeholder).toBe(
      'LACE_ENVIRONMENT sets the environment; the choice made here is saved and applies once that variable is unset',
    );
  });

  // Catches a team saved whose deployments are in several environments with
  // no environment asked for, after which every command of the team is
  // refused, and an environment saved in another organization than the one
  // just picked.
  test('a team whose deployments are in several environments goes on to the environment pick, in the organization just picked', async () => {
    const { account, changed, picks, since } = await setup(
      {
        'org list': { documents: [ORGS] },
        'org current': { documents: [current('acme')] },
        'org use': { documents: [saved('globex', null)] },
        'team list': { documents: [PLACED] },
        'team current': { documents: [current(null)] },
        'team use': { documents: [saved('globex', 'platform')] },
        'environment current': { documents: [current(null)] },
        'environment use': {
          documents: [saved('globex', 'platform', 'staging')],
        },
      },
      ['globex', 'platform', 'staging'],
    );
    await account.selectOrganization();
    expect(picks.map((pick) => pick.placeholder)).toEqual([
      'Select a Lace organization',
      'Select a Lace team',
      'Select a Lace environment',
    ]);
    expect(
      since()
        .filter((c) => c.path.startsWith('team ') || c.path.startsWith('environment '))
        .map((c) => [c.path, c.args]),
    ).toEqual([
      ['team list', { org: 'globex', limit: 500 }],
      ['team current', { org: 'globex' }],
      ['team use', { team: 'platform', org: 'globex' }],
      ['environment current', { org: 'globex' }],
      ['environment use', { environment: 'staging', org: 'globex' }],
    ]);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  // The CLI's `team use` keeps the saved environment. Catches a team whose
  // one deployment is in staging saved while production stays saved, after
  // which the status bar names production and every command of the team is
  // refused, with no pick to leave it.
  test('a team whose one deployment is in another environment than the one saved goes on to the environment pick, offering its environment and No environment', async () => {
    const { account, changed, picks, since } = await setup(
      {
        'team list': {
          documents: [{ ...PLACED, items: [...PLACED.items, team('edge', ['staging'])] }],
        },
        'team current': { documents: [current('platform')] },
        'team use': { documents: [saved('acme', 'edge', 'production')] },
        'environment current': { documents: [current('production')] },
        'environment use': { documents: [saved('acme', 'edge', 'staging')] },
      },
      ['edge', 'staging'],
    );
    await account.selectTeam();
    expect(picks[1].items.map((item) => item.label)).toEqual(['staging', 'No environment']);
    expect(since().map((c) => [c.path, c.args])).toEqual([
      ['team list', { limit: 500 }],
      ['team current', {}],
      ['team use', { team: 'edge' }],
      ['environment current', {}],
      ['environment use', { environment: 'staging' }],
    ]);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  // The API's `environment_required` refusal offers only the environments
  // of the team's deployments the caller may act in. Catches a pick that
  // offers an environment every command of the team is refused in.
  test("offers only the environments of the team's deployments the developer may act in", async () => {
    const guarded = {
      ...team('platform'),
      deployments: [deployment('production', false), deployment('staging'), deployment('qa')],
    };
    const { account, picks } = await setup({
      'team list': { documents: [{ ...PLACED, items: [guarded] }] },
      'team current': { documents: [current('platform')] },
      'environment current': { documents: [current(null)] },
    });
    await account.selectEnvironment();
    expect(picks[0].items.map((item) => item.label)).toEqual(['staging', 'qa', 'No environment']);
  });

  // Catches an environment saved with no team selected that the pick only
  // tells to select a team, so it cannot be cleared from the window.
  test('with no team selected and an environment saved, offers No environment alone, which clears it with environment clear', async () => {
    const { account, changed, picks, since } = await setup(
      {
        'team list': { documents: [PLACED] },
        'team current': { documents: [current(null)] },
        'environment current': { documents: [current('production')] },
        'environment clear': { documents: [saved('acme', null)] },
      },
      ['No environment'],
    );
    await account.selectEnvironment();
    expect(picks[0].items.map(({ label, description }) => ({ label, description }))).toEqual([
      { label: 'No environment', description: 'commands name no environment' },
    ]);
    expect(since().at(-1)).toMatchObject({ path: 'environment clear', args: {} });
    expect(changed).toHaveBeenCalledTimes(1);
  });

  // Catches an environment pick opened for a team whose one deployment is
  // in the environment commands name, the one they act in.
  test('a team with one deployment is saved with no environment pick', async () => {
    const { account, picks, since } = await setup(
      {
        'team list': { documents: [PLACED] },
        'team current': { documents: [current('platform')] },
        'team use': { documents: [saved('acme', 'data')] },
        'environment current': { documents: [current('production')] },
      },
      ['data'],
    );
    await account.selectTeam();
    expect(picks).toHaveLength(1);
    expect(since().map((c) => c.path)).toEqual([
      'team list',
      'team current',
      'team use',
      'environment current',
    ]);
  });

  // Catches a team pick whose environment pick, dismissed, leaves the saved
  // team unannounced, so the views keep listing the team before it.
  test('a dismissed environment pick keeps the team saved, and announces it', async () => {
    const { account, changed, since } = await setup(
      {
        'team list': { documents: [PLACED] },
        'team current': { documents: [current('data')] },
        'team use': { documents: [saved('acme', 'platform')] },
        'environment current': { documents: [current(null)] },
      },
      ['platform'],
    );
    await account.selectTeam();
    expect(since().map((c) => c.path)).toEqual([
      'team list',
      'team current',
      'team use',
      'environment current',
    ]);
    expect(changed).toHaveBeenCalledTimes(1);
  });
});

describe('the teams past the first page', () => {
  // `lace team list` read a page at a time: the first page names the cursor
  // of the second, where the team `data` lies, with deployments in
  // production and staging.
  const FIRST = { ...teams('platform'), nextCursor: 'c2', hasMore: true };
  const SECOND = { ...teams(), items: [team('data', ['production', 'staging'])] };
  const paged = (args: Record<string, unknown>): Script => ({
    documents: [args.cursor === 'c2' ? SECOND : FIRST],
  });

  // Catches a team pick that offers only the teams of the first page.
  test('the team pick lists the teams of every page', async () => {
    const { account, picks, since } = await setup({
      'team list': paged,
      'team current': { documents: [current('platform')] },
    });
    await account.selectTeam();
    expect(picks[0].items.map((item) => item.label)).toEqual(['Platform', 'Data', 'No team']);
    expect(
      since()
        .filter((c) => c.path === 'team list')
        .map((c) => c.args),
    ).toEqual([{ limit: 500 }, { limit: 500, cursor: 'c2' }]);
  });

  // Catches a team past the first page that Select Environment calls one
  // the developer cannot see, and a status bar that never asks for its
  // environment.
  test("Select Environment and the status bar read the selected team's deployments past the first page", async () => {
    const scripts: Scripts = {
      ...signedIn(),
      'team current': { documents: [current('data')] },
      'team list': paged,
    };
    const { account, commands, picks } = await setup(scripts);
    const { status, controls } = statusBarOver(account, commands.commands);
    await settled();
    expect(status.text).toBe('$(organization) acme · data · choose an environment');
    expect(status.command).toBe(SELECT_ENVIRONMENT);

    await account.selectEnvironment();
    expect(picks[0].items.map((item) => item.label)).toEqual([
      'production',
      'staging',
      'No environment',
    ]);
    controls.dispose();
  });
});

describe('signing in', () => {
  test('shows the code once, opens the page once, and announces the change', async () => {
    const { api, account, changed, since } = await setup({
      login: {
        documents: [
          { type: 'code', code: 'ABCD-2345' },
          { type: 'url', url: 'https://lace.example.com/auth/cli?pollKey=pk_1' },
          { type: 'code', code: 'ABCD-2345' },
          { type: 'url', url: 'https://lace.example.com/auth/cli?pollKey=pk_1' },
          {
            type: 'result',
            user: { id: 'usr_1', email: 'dev@example.com', name: 'Dev' },
            replacedKey: { revocation: 'none' },
          },
        ],
      },
    });
    await account.signIn();

    expect(since().map((c) => [c.path, c.args])).toEqual([['login', {}]]);
    const codes = (api.window.showInformationMessage.mock.calls as unknown[][]).filter(([text]) =>
      String(text).includes('ABCD-2345'),
    );
    expect(codes).toEqual([
      [
        'Your Lace sign-in code is ABCD-2345. Type it on the page that opened in your browser.',
        'Copy Code',
      ],
    ]);
    expect(api.env.openExternal).toHaveBeenCalledTimes(1);
    expect(api.env.openExternal).toHaveBeenCalledWith({
      url: 'https://lace.example.com/auth/cli?pollKey=pk_1',
    });
    expect(api.window.showInformationMessage).toHaveBeenCalledWith(
      'Signed in to Lace as Dev (dev@example.com).',
    );
    expect(changed).toHaveBeenCalledTimes(1);
  });

  const signedInAs = (replacedKey: object) => ({
    login: {
      documents: [
        { type: 'code', code: 'ABCD-2345' },
        {
          type: 'result',
          user: { id: 'usr_1', email: 'dev@example.com', name: 'Dev' },
          replacedKey,
        },
      ],
    },
  });
  const SIGNED_IN =
    'Signed in to Lace as Dev (dev@example.com). The credentials this machine held before are replaced.';

  test('over credentials this machine held, says their key is revoked, offers nothing and announces the change', async () => {
    const { api, account, changed } = await setup(signedInAs({ revocation: 'revoked' }));
    await account.signIn();
    expect(shownBy(api.window.showInformationMessage)).toContainEqual([
      `${SIGNED_IN} Their API key is revoked.`,
    ]);
    expect(api.window.showWarningMessage).not.toHaveBeenCalled();
    expect(changed).toHaveBeenCalledTimes(1);
  });

  test('over credentials whose key Lace did not revoke, warns that the key may still be live, and Open Portal opens the page the result names', async () => {
    const PAGE = 'https://lace.example.com/account';
    const { api, account, changed } = await setup(
      signedInAs({
        revocation: 'refused',
        detail: 'the Lace server that issued this key does not accept it',
        portalUrl: PAGE,
      }),
    );
    let answer: (title: string) => void = () => {};
    api.window.showWarningMessage.mockImplementationOnce(
      () => new Promise<string | undefined>((resolve) => (answer = resolve)),
    );
    await account.signIn();
    expect(shownBy(api.window.showWarningMessage)).toEqual([
      [
        `${SIGNED_IN} Lace did not revoke their API key: the Lace server that issued this key does not accept it. The key may still be live. Revoke it in the portal under Account, CLI keys.`,
        'Open Portal',
      ],
    ]);
    expect(changed).toHaveBeenCalledTimes(1);
    answer('Open Portal');
    await settled();
    expect(api.env.openExternal).toHaveBeenCalledWith({ url: PAGE });
  });

  test('the device flow opens the page its code carries', async () => {
    const { api, account } = await setup({
      login: {
        documents: [
          { type: 'code', code: 'WDJB-MJHT', verificationUrl: 'https://github.com/login/device' },
          {
            type: 'result',
            user: { id: 'usr_1', email: 'dev@example.com', name: 'Dev' },
            replacedKey: { revocation: 'none' },
          },
        ],
      },
    });
    await account.signIn();
    expect(api.env.openExternal).toHaveBeenCalledWith({ url: 'https://github.com/login/device' });
  });

  test('a cancelled sign-in says nothing; a failed one says why; neither announces a change', async () => {
    const cancelled = await setup({
      login: { fails: new CommandExitError(130, 'Error: cancelled') },
    });
    await cancelled.account.signIn();
    expect(cancelled.api.window.showErrorMessage).not.toHaveBeenCalled();
    expect(cancelled.changed).not.toHaveBeenCalled();

    const failed = await setup({
      login: { fails: new CommandExitError(1, 'Error: sign-in expired\n') },
    });
    await failed.account.signIn();
    expect(failed.api.window.showErrorMessage).toHaveBeenCalledWith(
      'Lace sign-in failed: Error: sign-in expired',
    );
    expect(failed.changed).not.toHaveBeenCalled();
  });

  test.each([
    [
      'the key Lace revoked',
      'revoked',
      'Signed out of Lace: the credentials are removed from this machine. Their API key is revoked.',
    ],
    [
      'no key saved',
      'none',
      'You were not signed in to Lace: no credentials were saved on this machine.',
    ],
  ] as const)('signing out, with %s, runs logout, says so, offers nothing and announces the change', async (_, revocation, said) => {
    const { api, account, changed } = await setup({
      logout: { documents: [{ loggedOut: true, revocation }] },
    });
    await account.signOut();
    expect(shownBy(api.window.showInformationMessage)).toEqual([[said]]);
    expect(api.window.showWarningMessage).not.toHaveBeenCalled();
    expect(api.env.openExternal).not.toHaveBeenCalled();
    expect(changed).toHaveBeenCalledTimes(1);
  });

  const PORTAL = 'https://lace.example.com/account';
  const LIVE = 'The key may still be live. Revoke it in the portal under Account, CLI keys.';
  test.each([
    [
      'refused',
      'the Lace server that issued this key does not accept it',
      'Signed out of Lace: the credentials are removed from this machine. Lace did not revoke their API key: the Lace server that issued this key does not accept it.',
    ],
    [
      'unreachable',
      'dial tcp: connection refused',
      'Signed out of Lace: the credentials are removed from this machine. Lace could not be reached to revoke their API key: dial tcp: connection refused.',
    ],
    [
      'unreadable',
      'open credentials.json: permission denied',
      'Signed out of Lace: the credentials are removed from this machine. They could not be read, so their API key was not revoked: open credentials.json: permission denied.',
    ],
  ] as const)('signing out with the key %s announces the change, warns that the key may still be live, and Open Portal opens the page the result names', async (revocation, detail, said) => {
    const { api, account, changed } = await setup({
      logout: { documents: [{ loggedOut: true, revocation, detail, portalUrl: PORTAL }] },
    });
    let answer: (title: string) => void = () => {};
    api.window.showWarningMessage.mockImplementationOnce(
      () => new Promise<string | undefined>((resolve) => (answer = resolve)),
    );
    await account.signOut();
    expect(shownBy(api.window.showWarningMessage)).toEqual([[`${said} ${LIVE}`, 'Open Portal']]);
    expect(api.window.showInformationMessage).not.toHaveBeenCalled();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(api.env.openExternal).not.toHaveBeenCalled();

    answer('Open Portal');
    await settled();
    expect(api.env.openExternal).toHaveBeenCalledWith({ url: PORTAL });
  });
});

const scriptsWith = (organization: unknown): Scripts => ({
  whoami: { documents: [signedInAs('usr_1')] },
  'org list': { documents: [ORGS] },
  'org current': { documents: [organization] },
  'org use': { documents: [saved('acme', null)] },
  'team list': { documents: [teams()] },
  'team current': { documents: [current(null)] },
  'environment current': { documents: [current(null)] },
});

describe('the status bar', () => {
  // Catches a source that calls the engine's process environment an
  // environment beside Lace's, where the variable alone names it, as `lace
  // team current` does.
  test('names the selection and where it came from', () => {
    expect(
      selectionStatus({
        organization: current('acme'),
        team: current('platform', 'env'),
        environment: current('staging'),
      }),
    ).toEqual({
      text: '$(organization) acme · platform · staging',
      tooltip: [
        'Organization: acme (saved by lace org use, lace team use or lace environment use)',
        'Team: platform (set by LACE_TEAM)',
        'Environment: staging (saved by lace environment use)',
      ].join('\n'),
      selects: 'team',
    });
    expect(
      selectionStatus({
        organization: current(null),
        team: current(null),
        environment: current(null),
      }),
    ).toEqual({
      text: '$(organization) No Lace organization',
      tooltip: 'No organization selected\nNo team selected\nNo environment selected',
      selects: 'organization',
    });
  });

  // Catches a status that, with an organization and no team selected, says
  // only that a team is missing, where commands act in the organization.
  test('with an organization and no team selected, names the organization and says commands act in it', () => {
    expect(
      selectionStatus({
        organization: current('acme'),
        team: current(null),
        environment: current(null),
      }),
    ).toEqual({
      text: '$(organization) acme',
      tooltip: [
        'Organization: acme (saved by lace org use, lace team use or lace environment use)',
        'No team selected: commands act in organization "acme"',
        'No environment selected',
      ].join('\n'),
      selects: 'team',
    });
  });

  // Catches an environment saved with no team selected drawn where the team
  // goes, where it reads as a team.
  test('with no team selected and an environment saved, calls the environment an environment', () => {
    expect(
      selectionStatus({
        organization: current('acme'),
        team: current(null),
        environment: current('production'),
      }).text,
    ).toBe('$(organization) acme · environment production');
  });

  // Catches a status that says nothing while a team's deployments are in
  // several environments and none is chosen, whose click asks for a team
  // again rather than the environment, or that asks for an environment where
  // the team's one deployment is the one commands act in.
  test("says what the selected team's deployments make of the environment: both named, the team's one deployment, or one still to choose", () => {
    const selection = (environment: string | null) => ({
      organization: current('acme'),
      team: current('platform'),
      environment: current(environment),
    });
    const ORGANIZATION =
      'Organization: acme (saved by lace org use, lace team use or lace environment use)';
    const TEAM = 'Team: platform (saved by lace team use)';
    expect(selectionStatus(selection('staging'), ['production', 'staging'])).toEqual({
      text: '$(organization) acme · platform · staging',
      tooltip: [ORGANIZATION, TEAM, 'Environment: staging (saved by lace environment use)'].join(
        '\n',
      ),
      selects: 'team',
    });
    expect(selectionStatus(selection(null), ['production'])).toEqual({
      text: '$(organization) acme · platform',
      tooltip: [
        ORGANIZATION,
        TEAM,
        'No environment selected: commands act in team "platform"\'s deployment in production',
      ].join('\n'),
      selects: 'team',
    });
    expect(selectionStatus(selection(null), ['production', 'staging'])).toEqual({
      text: '$(organization) acme · platform · choose an environment',
      tooltip: [
        ORGANIZATION,
        TEAM,
        'No environment selected: team "platform" has deployments in production, staging; choose one',
      ].join('\n'),
      selects: 'environment',
    });
  });

  // Catches a saved environment shown as if it applied to a team that has no
  // deployment there, where every command of the team is refused, and a
  // status that waits on the team's deployments it could not read.
  test('says when the team has no deployment in the saved environment, and names the selection alone where the teams were not read', () => {
    const selection = {
      organization: current('acme'),
      team: current('platform'),
      environment: current('qa'),
    };
    expect(selectionStatus(selection, ['production']).tooltip.split('\n')[2]).toBe(
      'Environment: qa (saved by lace environment use): team "platform" has no deployment there',
    );
    expect(selectionStatus({ ...selection, environment: current(null) })).toEqual({
      text: '$(organization) acme · platform',
      tooltip: [
        'Organization: acme (saved by lace org use, lace team use or lace environment use)',
        'Team: platform (saved by lace team use)',
        'No environment selected',
      ].join('\n'),
      selects: 'team',
    });
  });

  test('reads the selection at start, after a change, and when the account changed outside this window', async () => {
    const scripts = scriptsWith(current('acme'));
    const { account, commands, outside } = await setup(scripts as never, ['globex']);
    const { status, controls, registered } = statusBarOver(account, commands.commands);
    await settled();
    expect(status.text).toBe('$(organization) acme');
    expect(status.command).toBe(SELECT_TEAM);

    scripts['org current'] = { documents: [current('globex')] };
    await account.selectOrganization();
    await settled();
    expect(status.text).toBe('$(organization) globex');

    scripts['org current'] = { documents: [current('initech', 'env')] };
    outside.focus();
    await settled();
    expect(status.text).toBe('$(organization) initech');
    expect(registered).toEqual([
      'lace.signIn',
      'lace.signOut',
      'lace.selectOrganization',
      'lace.selectTeam',
      'lace.selectEnvironment',
    ]);
    controls.dispose();
  });

  test('hides the item when a read of the selection fails', async () => {
    const scripts = scriptsWith(current('acme'));
    const { account, commands, outside } = await setup(scripts as never);
    const { status, controls } = statusBarOver(account, commands.commands);
    await settled();
    expect(status.visible).toBe(true);

    let reading = 0;
    scripts['org current'] = () =>
      reading++ === 0 ? { documents: [current('globex')] } : failsWith('the engine stopped');
    const hide = vi.spyOn(status, 'hide');
    const show = vi.spyOn(status, 'show');
    outside.focus();
    await settled();
    expect(hide).toHaveBeenCalledTimes(1);
    expect(show).not.toHaveBeenCalled();
    expect(status.visible).toBe(false);
    controls.dispose();
  });
});

describe('the status bar click', () => {
  test('follows the selection when an organization is selected after none was', async () => {
    const scripts = scriptsWith(current(null));
    const { account, commands, outside } = await setup(scripts as never);
    const { status, controls } = statusBarOver(account, commands.commands);
    await settled();
    expect(status.command).toBe(SELECT_ORGANIZATION);

    scripts['org current'] = { documents: [current('acme')] };
    outside.focus();
    await settled();
    expect(status.command).toBe(SELECT_TEAM);

    scripts['org current'] = { documents: [current(null)] };
    outside.focus();
    await settled();
    expect(status.command).toBe(SELECT_ORGANIZATION);
    controls.dispose();
  });
});

describe("the status bar over the team's deployments", () => {
  // Catches a status that never says an environment is still to be chosen,
  // whose click asks for a team again, and one that does not follow an
  // environment chosen in the window.
  test("reads the selected team's deployments: asks for an environment while one is needed, and its click selects it", async () => {
    const scripts: Scripts = {
      ...signedIn(),
      'team list': { documents: [PLACED] },
      'environment current': { documents: [current(null)] },
      'environment use': {
        documents: [saved('acme', 'platform', 'staging')],
      },
    };
    const { account, commands } = await setup(scripts, ['staging']);
    const { status, controls } = statusBarOver(account, commands.commands);
    await settled();
    expect(status.text).toBe('$(organization) acme · platform · choose an environment');
    expect(status.command).toBe(SELECT_ENVIRONMENT);

    scripts['environment current'] = { documents: [current('staging')] };
    await account.selectEnvironment();
    await settled();
    expect(status.text).toBe('$(organization) acme · platform · staging');
    expect(status.command).toBe(SELECT_TEAM);
    controls.dispose();
  });

  // Catches a status hidden while the account is signed out, whose
  // selection is the CLI's own and read without Lace.
  test('shows the selection when the teams cannot be read', async () => {
    const { account, commands } = await setup({
      ...signedIn(),
      'team list': SIGNED_OUT,
    });
    const { status, controls } = statusBarOver(account, commands.commands);
    await settled();
    expect(status.visible).toBe(true);
    expect(status.text).toBe('$(organization) acme · platform');
    controls.dispose();
  });

  // Catches an older read of the status that settles after a newer one and
  // draws a selection that no longer holds.
  test('an older read that settles after a newer one draws nothing', async () => {
    let holding = true;
    const scripts: Scripts = {
      ...signedIn(),
      'team list': () => (holding ? { held: true } : { documents: [PLACED] }),
    };
    const { account, commands, outside } = await setup(scripts);
    const { status, controls } = statusBarOver(account, commands.commands);
    await settled();

    holding = false;
    scripts['team current'] = { documents: [current('data')] };
    outside.focus();
    await settled();
    expect(status.text).toBe('$(organization) acme · data');

    commands.held[0].finish([PLACED]);
    await settled();
    expect(status.text).toBe('$(organization) acme · data');
    controls.dispose();
  });
});

describe('the account changed outside this window', () => {
  test('the window regaining focus reads the account, and announces nothing while it is as it was', async () => {
    const { commands, changed, outside } = await setup(signedIn() as never);
    expect(reads(commands.invoked)).toBe(1);

    outside.focus();
    await settled();
    outside.focus(false);
    await settled();

    expect(reads(commands.invoked)).toBe(2);
    expect(changed).not.toHaveBeenCalled();
  });

  test('a focus that reads another selection announces it once', async () => {
    const scripts = signedIn();
    const { changed, outside } = await setup(scripts as never);

    scripts['org current'] = { documents: [current('globex')] };
    outside.focus();
    await settled();
    outside.focus();
    await settled();

    expect(changed).toHaveBeenCalledTimes(1);
  });

  test('a lace command ending in the integrated terminal reads the account: lace logout announces the sign-out', async () => {
    const scripts = signedIn();
    const { commands, changed, outside } = await setup(scripts as never);

    outside.ended('git status');
    outside.ended('echo lace logout');
    await settled();
    expect(reads(commands.invoked)).toBe(1);

    scripts.whoami = SIGNED_OUT;
    outside.ended('lace logout');
    await settled();
    expect(changed).toHaveBeenCalledTimes(1);

    outside.ended('lace whoami');
    await settled();
    expect(reads(commands.invoked)).toBe(3);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  // Catches an environment chosen in a terminal that the window never
  // hears of, whose views then list another environment's stacks.
  test('an environment chosen in the integrated terminal is announced', async () => {
    const scripts = signedIn();
    const { changed, outside } = await setup(scripts as never);
    scripts['environment current'] = { documents: [current('staging')] };
    outside.ended('lace environment use staging');
    await settled();
    expect(changed).toHaveBeenCalledTimes(1);
  });

  test('another developer signed in is another account', async () => {
    const scripts = signedIn();
    const { changed, outside } = await setup(scripts as never);
    scripts.whoami = { documents: [signedInAs('usr_2')] };
    outside.ended('lace login');
    await settled();
    expect(changed).toHaveBeenCalledTimes(1);
  });

  test('a change this window makes is announced once, and the focus after it finds the account as it is now', async () => {
    let signedOut = false;
    const { account, changed, outside } = await setup({
      ...signedIn(),
      whoami: () => (signedOut ? SIGNED_OUT : { documents: [signedInAs('usr_1')] }),
      logout: () => {
        signedOut = true;
        return { documents: [{ loggedOut: true, revocation: 'revoked' }] };
      },
    } as never);
    await account.signOut();
    await settled();
    expect(changed).toHaveBeenCalledTimes(1);

    outside.focus();
    await settled();
    expect(changed).toHaveBeenCalledTimes(1);
  });

  test('a read that fails is reported and announces nothing; once disposed, the window is not listened to', async () => {
    const { account, changed, outside, report, commands } = await setup({
      ...signedIn(),
      whoami: failsWith('the engine stopped'),
    } as never);
    outside.focus();
    await settled();
    expect(changed).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledWith('reading the Lace account', expect.any(Error));

    account.dispose();
    outside.focus();
    outside.ended('lace logout');
    await settled();
    expect(reads(commands.invoked)).toBe(2);
  });
});

describe('a view refreshing asks the account to read itself first', () => {
  test('an organization switched outside is announced, the status bar follows, and the view is not refreshed itself', async () => {
    const scripts = signedIn();
    const { account, commands, changed } = await setup(scripts as never);
    const { status } = statusBarOver(account, commands.commands);
    await settled();
    expect(status.text).toBe('$(organization) acme · platform');

    scripts['org current'] = { documents: [current('globex')] };
    scripts['team current'] = { documents: [current(null)] };
    const refresh = vi.fn(async () => {});
    await account.refreshWith(refresh);
    await settled();

    expect(changed).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
    expect(status.text).toBe('$(organization) globex');
  });

  test('a team switched outside is announced the same way', async () => {
    const scripts = signedIn();
    const { account, changed } = await setup(scripts as never);
    scripts['team current'] = { documents: [current('data')] };
    const refresh = vi.fn(async () => {});
    await account.refreshWith(refresh);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
  });

  test('an account as it was announces nothing, and the view is refreshed after one read', async () => {
    const { account, commands, changed } = await setup(signedIn() as never);
    const refresh = vi.fn(async () => {});
    await account.refreshWith(refresh);
    expect(changed).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(reads(commands.invoked)).toBe(2);
  });

  test('a change found is announced once, and the focus after it finds the account as it is now', async () => {
    const scripts = signedIn();
    const { account, changed, outside } = await setup(scripts as never);
    scripts['org current'] = { documents: [current('globex')] };
    await account.refreshWith(async () => {});
    outside.focus();
    await settled();
    expect(changed).toHaveBeenCalledTimes(1);
  });

  test('a read that fails is reported, and the view is refreshed', async () => {
    const { account, changed, report } = await setup({
      ...signedIn(),
      whoami: failsWith('the engine stopped'),
    } as never);
    const refresh = vi.fn(async () => {});
    await expect(account.refreshWith(refresh)).resolves.toBeUndefined();
    expect(report).toHaveBeenCalledWith('reading the Lace account', expect.any(Error));
    expect(changed).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  test('the first read after one that failed is announced, since what the views drew may predate the failure', async () => {
    let reading = 0;
    const scripts = {
      ...signedIn(),
      whoami: () =>
        reading++ === 0 ? failsWith('the engine was not up') : { documents: [signedInAs('usr_1')] },
    };
    const { account, changed, report } = await setup(scripts as never);
    expect(report).toHaveBeenCalledWith('reading the Lace account', expect.any(Error));

    const refresh = vi.fn(async () => {});
    await account.refreshWith(refresh);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();

    await account.refreshWith(refresh);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  test('a read that fails after a good one leaves the next read announced', async () => {
    let failing = false;
    const { account, changed, outside } = await setup({
      ...signedIn(),
      whoami: () =>
        failing ? failsWith('the engine stopped') : { documents: [signedInAs('usr_1')] },
    } as never);
    failing = true;
    outside.focus();
    await settled();
    failing = false;
    await account.refreshWith(async () => {});
    expect(changed).toHaveBeenCalledTimes(1);
  });

  test('an older read that settles after a newer one announces nothing, and the account ends as the newest read found it', async () => {
    let organization = 'acme';
    let holding = false;
    const { account, commands, changed, outside } = await setup({
      ...signedIn(),
      'org current': () => ({ documents: [current(organization)] }),
      whoami: () => (holding ? { held: true } : { documents: [signedInAs('usr_1')] }),
    } as never);

    holding = true;
    outside.focus();
    await settled();
    holding = false;
    organization = 'globex';
    const refresh = vi.fn(async () => {});
    await account.refreshWith(refresh);
    commands.held[0].finish([signedInAs('usr_1')]);
    await settled();

    expect(changed).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
    outside.focus();
    await settled();
    expect(changed).toHaveBeenCalledTimes(1);
  });
});

describe('an account command that fails', () => {
  // The account's palette commands over `account`, with a window whose error
  // notices answer Sign In.
  function controls(account: Account, commands: ReturnType<typeof fakeCommands>) {
    const handlers = new Map<string, () => Promise<void>>();
    const window = {
      createStatusBarItem: () => ({ show: vi.fn(), hide: vi.fn(), dispose: vi.fn() }),
      showErrorMessage: vi.fn(async (_text: string, ...buttons: Button[]) =>
        clicked(buttons, 'Sign In'),
      ),
      showWarningMessage: vi.fn(),
      showInformationMessage: vi.fn(),
    };
    const offers = {
      signIn: vi.fn(),
      selectOrganization: vi.fn(),
      selectTeam: vi.fn(),
      selectEnvironment: vi.fn(),
      validate: vi.fn(),
      openPortal: vi.fn(),
      install: vi.fn(),
      openRecord: vi.fn(),
    };
    accountControls(
      {
        commands: {
          registerCommand: (id: string, run: () => Promise<void>) => {
            handlers.set(id, run);
            return { dispose: () => {} };
          },
        },
        window,
      } as never,
      account,
      commands.commands,
      offers,
      vi.fn(),
    );
    return { window, offers, run: async (id: string) => handlers.get(id)?.() };
  }

  // The offers the window builds for its notices (`windowOffers`), over the
  // account: a notice's caller only logs a rejection. Catches a Select Team
  // or a Select Organization chosen on a notice whose failed read shows
  // nothing, where the palette's command says it with Sign In.
  test.each([
    ['Select Team', 'team list', { kind: 'selectTeam' }],
    ['Select Organization', 'org list', { kind: 'selectOrganization' }],
    ['Select Environment', 'team list', { kind: 'selectEnvironment' }],
  ] as const)("the window's %s offer says a refused %s with Sign In, and does not reject", async (_offer, list, offer) => {
    const { account, api } = await setup({
      'org current': { documents: [current('acme')] },
      'team current': { documents: [current('platform')] },
      'environment current': { documents: [current(null)] },
      [list]: refused({ reason: 'unauthenticated', message: 'no credentials' }),
    } as never);
    const offers = windowOffers(api as never, account);
    const run = offers[offer.kind] as (chosen: typeof offer) => unknown;
    await expect(run(offer)).resolves.toBeUndefined();
    expect(shownBy(api.window.showErrorMessage)).toEqual([['no credentials', 'Sign In']]);
  });

  // Catches a Sign In chosen on a notice while the engine cannot start,
  // whose failure shows nothing.
  test("the window's Sign In offer says an engine that cannot start, and does not reject", async () => {
    const { account, api, commands } = await setup(signedIn() as never);
    vi.spyOn(commands.commands, 'anywhere').mockRejectedValue(new Error('lace is not on PATH'));
    const offers = windowOffers(api as never, account);
    await expect(offers.signIn({ kind: 'signIn' })).resolves.toBeUndefined();
    expect(shownBy(api.window.showErrorMessage)).toEqual([['lace is not on PATH']]);
  });

  test('says why with the ways out its reason names', async () => {
    const { account, commands } = await setup({
      'org list': refused({ reason: 'unauthenticated', message: 'no credentials' }),
      'org current': { documents: [current(null)] },
    });
    const { window, offers, run } = controls(account, commands);
    await run(SELECT_ORGANIZATION);
    expect(shownBy(window.showErrorMessage)).toEqual([['no credentials', 'Sign In']]);
    expect(offers.signIn).toHaveBeenCalledTimes(1);
  });

  test('a read whose stream ended says to run that read again', async () => {
    const { account, commands } = await setup({
      'org list': { fails: new CommandUnobservedError('org list') },
      'org current': { documents: [current('acme')] },
    });
    const { window, run } = controls(account, commands);
    await run(SELECT_ORGANIZATION);
    expect(shownBy(window.showErrorMessage)).toEqual([
      ["the engine's stream ended before `lace org list` exited; run it again"],
    ]);
  });

  test('a save of the organization that wrote no document says what the CLI wrote, or its exit code when it wrote nothing; one whose stream ended, that it may have made changes', async () => {
    // What Select Organization says when its `org use` fails with `fails`.
    const saying = async (fails: Error) => {
      const { account, commands } = await setup(
        {
          'org list': { documents: [ORGS] },
          'org current': { documents: [current('acme')] },
          'org use': { fails },
        },
        ['globex'],
      );
      const { window, run } = controls(account, commands);
      await run(SELECT_ORGANIZATION);
      return shownBy(window.showErrorMessage);
    };
    expect(await saying(new CommandExitError(1, 'Error: the config file is read-only\n'))).toEqual([
      ['Error: the config file is read-only'],
    ]);
    expect(await saying(new CommandExitError(2, ''))).toEqual([
      ['the command exited with code 2 and wrote nothing'],
    ]);
    expect(await saying(new CommandUnobservedError('org use'))).toEqual([
      [
        "the engine's stream ended before `lace org use` exited: it ran and may have made changes, but its outcome is unknown",
      ],
    ]);
  });
});
