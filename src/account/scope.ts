// The organization, team and environment every scoped command runs in. They
// are the CLI's own choice, saved by `lace org use`, `lace team use` and
// `lace environment use` and read by `lace org current`, `lace team current`
// and `lace environment current`, so a terminal and the extension always
// agree; the extension keeps none of them.
//
// Each pick is on screen from the moment it is asked for and fills when its
// read settles (`vscode/pick.ts`). Choosing an organization goes on to
// choosing its team, and choosing a team goes on to choosing the environment
// where the environment pick offers a choice for it (`offersChoice`): a team
// whose deployments are in more than one environment, whose pick opens as
// the team is saved, or one whose one deployment is in another environment
// than the one commands name, which `lace team use` keeps. Each next pick is
// listed and saved in the organization just chosen, named by `--org`, so the
// saved team and environment belong to it even while the engine's
// environment variables set another organization. Beside the teams the pick
// offers the organization itself, No team, which clears the saved team with
// `lace team clear`, so commands act in the organization: `lace stack list`
// then lists the stacks of every deployment the developer reads, and `lace
// stack create` asks for a stack of the organization. An organization with
// no team has nothing to pick from; teams are created in the portal, on the
// page `lace team list` names (`createUrl`), which Open Portal opens. The
// teams are every page `lace team list` lists (`everyPage`).
//
// A team holds at most one deployment in each environment, and `lace team
// list` names each of its deployments by its environment, with whether the
// developer may act in it (`reader.mayAct`). The environment pick lists the
// environments of the selected team's deployments the developer may act in,
// as the API's `environment_required` refusal offers them, and No
// environment, which clears the saved environment with `lace environment
// clear`: commands then name no environment, and act in the team's
// deployment where it has one. A team with one deployment offers nothing to
// choose: the pick closes and names that deployment's environment, unless
// another environment is saved, which the pick then offers to replace or
// clear. With no team selected and an environment saved, the pick offers No
// environment alone.
import type { CommandsPort, JsonOf } from '@lace-cloud/canvas/engine';
import type * as vscode from 'vscode';
import { commandDocument } from '../engine/command-outcome';
import { everyPage } from '../stacks/stack-owner';
import { OFFER_LABELS } from '../vscode/offers';
import { pickFrom } from '../vscode/pick';
import { rowDescription, type SluggedRow } from '../vscode/slug-beside';

export type ScopeApi = {
  window: Pick<typeof vscode.window, 'createQuickPick' | 'showInformationMessage'>;
  env: { openExternal: (uri: vscode.Uri) => Thenable<boolean> };
  Uri: Pick<typeof vscode.Uri, 'parse'>;
};

type Current = JsonOf<'org current'>;
type Team = JsonOf<'team list'>['items'][number];
type Deployment = Team['deployments'][number];
export type Noun = 'organization' | 'team' | 'environment';

// The variable that sets each selection, named as `lace <noun> current`
// names its source.
const VARIABLES: Readonly<Record<Noun, string>> = {
  organization: 'LACE_ORGANIZATION',
  team: 'LACE_TEAM',
  environment: 'LACE_ENVIRONMENT',
};

const asking = (noun: Noun): string => `Select a Lace ${noun}`;

// What the pick says about the selection the command reports. With the
// selection set by its variable, a saved choice does not apply until that
// variable is unset.
function placeholder(noun: Noun, current: Current): string {
  return current.source === 'env'
    ? `${VARIABLES[noun]} sets the ${noun}; the choice made here is saved and applies once that variable is unset`
    : asking(noun);
}

// A row's description: the slug where it says more than the name, whether it
// is the current one, then what else the row carries, on the row's one line.
const described = (row: SluggedRow, current: Current, ...rest: string[]): string =>
  rowDescription(row, [...(row.slug === current.slug ? ['current'] : []), ...rest]);

// Every team `lace team list` lists in `scope`, every page of it, and the
// portal page each page names where a team is created (`createUrl`).
async function everyTeam(
  commands: CommandsPort,
  scope: { org?: string },
): Promise<{ items: Team[]; createUrl: string }> {
  let createUrl = '';
  const items = await everyPage('team list', async (page) => {
    const listed = await commandDocument(commands, 'team list', { ...scope, ...page });
    createUrl = listed.createUrl;
    return listed;
  });
  return { items, createUrl };
}

// The teams `lace team list` lists in `scope`, and the one `lace team
// current` reports there.
const teamsIn = (commands: CommandsPort, scope: { org?: string }) =>
  Promise.all([everyTeam(commands, scope), commandDocument(commands, 'team current', scope)]);

// The deployments of the team whose slug is `team`, as `lace team list`
// names them; undefined when the list names no team of that slug.
const deploymentsOf = (teams: readonly Team[], team: string): readonly Deployment[] | undefined =>
  teams.find((listed) => listed.slug === team)?.deployments;

const environmentsOf = (deployments: readonly Deployment[]): string[] =>
  deployments.map((deployment) => deployment.environment);

// Whether the environment pick offers a choice among `environments`, those of
// the team's deployments, with `current` the environment commands name:
// where the deployments are in more than one environment, of which a command
// names one, or where the team's one deployment is in another environment
// than the one commands name, where every command of the team is refused.
const offersChoice = (environments: readonly string[], current: Current): boolean =>
  environments.length > 1 ||
  (environments.length === 1 && current.slug !== null && current.slug !== environments[0]);

// Picks an organization from `lace org list`, saves it with `lace org use`
// and goes on to its team. Resolves true when a choice was saved.
export async function selectOrganization(commands: CommandsPort, api: ScopeApi): Promise<boolean> {
  const listed = Promise.all([
    commandDocument(commands, 'org list', {}),
    commandDocument(commands, 'org current', {}),
  ]);
  const picked = await pickFrom(
    api.window,
    listed.then(([organizations, current]) => ({
      items: organizations.items.map((organization) => ({
        label: organization.name,
        description: described(organization, current, organization.role),
        slug: organization.slug,
      })),
      placeholder: placeholder('organization', current),
      none: () =>
        void api.window.showInformationMessage(
          'Your Lace account belongs to no organization yet. Organizations are created in the portal.',
        ),
    })),
    { placeholder: asking('organization') },
  );
  if (!picked) return false;
  const scope = { org: picked.slug };
  const saved = commandDocument(commands, 'org use', scope);
  await pickTeam(
    commands,
    api,
    scope,
    saved.then(() => teamsIn(commands, scope)),
  );
  await saved;
  return true;
}

// Picks a team of the current organization, or no team, and saves the
// choice. Resolves true when a choice was saved.
export const selectTeam = (commands: CommandsPort, api: ScopeApi): Promise<boolean> =>
  pickTeam(commands, api, {}, teamsIn(commands, {}));

// The pick's row for the organization itself, no team: marked while none is
// selected, and described by what `lace team clear` says follows.
const withoutTeam = (current: Current) => ({
  label: 'No team',
  description: `${current.slug === null ? 'current · ' : ''}commands act in the organization`,
  slug: null,
});

// Picks a team from `listed`, or no team, and saves the choice in the
// organization `scope` names, else the current one: a team with `lace team
// use`, no team with `lace team clear`. A team goes on to the environment
// pick where that pick offers a choice for it (`offersChoice`): one whose
// deployments are in more than one environment opens it as the team is
// saved; any other is asked once the environment commands name is read,
// after the save, since `lace team use` keeps the saved environment.
async function pickTeam(
  commands: CommandsPort,
  api: ScopeApi,
  scope: { org?: string },
  listed: ReturnType<typeof teamsIn>,
): Promise<boolean> {
  const picked = await pickFrom(
    api.window,
    listed.then(([teams, current]) => ({
      // An organization with no team offers nothing to choose between.
      items:
        teams.items.length === 0
          ? []
          : [
              ...teams.items.map((team) => ({
                label: team.name,
                description: described(team, current),
                detail: team.description ?? undefined,
                slug: team.slug,
              })),
              withoutTeam(current),
            ],
      placeholder: placeholder('team', current),
      none: () =>
        void api.window
          .showInformationMessage(
            'This organization has no team yet. Teams are created in the portal.',
            OFFER_LABELS.openPortal,
          )
          .then((answer) =>
            answer === OFFER_LABELS.openPortal
              ? api.env.openExternal(api.Uri.parse(teams.createUrl))
              : undefined,
          ),
    })),
    { placeholder: asking('team') },
  );
  if (!picked) return false;
  if (picked.slug === null) {
    await commandDocument(commands, 'team clear', scope);
    return true;
  }
  const team = picked.slug;
  const saved = commandDocument(commands, 'team use', { team, ...scope });
  const [teams] = await listed;
  const deployments = deploymentsOf(teams.items, team) ?? [];
  const environments = environmentsOf(deployments);
  const read = saved
    .then(() => commandDocument(commands, 'environment current', scope))
    .then((current) => ({ team, deployments, current }));
  if (environments.length > 1 || offersChoice(environments, (await read).current)) {
    await pickEnvironment(commands, api, scope, read);
  }
  await saved;
  return true;
}

// What the environment pick is read from: the selected team, by its slug,
// null while none is; its deployments, undefined when `lace team list` names
// no team of that slug; and the environment `lace environment current`
// reports.
type EnvironmentChoice = {
  team: string | null;
  deployments: readonly Deployment[] | undefined;
  current: Current;
};

// Picks an environment of the selected team's deployments, or no
// environment, and saves the choice. Resolves true when a choice was saved.
export const selectEnvironment = (commands: CommandsPort, api: ScopeApi): Promise<boolean> =>
  pickEnvironment(
    commands,
    api,
    {},
    Promise.all([teamsIn(commands, {}), commandDocument(commands, 'environment current', {})]).then(
      ([[teams, team], current]) => ({
        team: team.slug,
        deployments: team.slug === null ? undefined : deploymentsOf(teams.items, team.slug),
        current,
      }),
    ),
  );

// The pick's row for no environment: marked while none is selected, and
// described by what `lace environment clear` says follows.
const withoutEnvironment = (current: Current) => ({
  label: 'No environment',
  description: `${current.slug === null ? 'current · ' : ''}commands name no environment`,
  slug: null,
});

// What the environment pick says, with nothing to choose, of the choice
// `read` found: no team selected and no environment saved, a team the list
// does not name, a team with no deployment, or one whose one deployment is
// the one commands act in.
function nothingToChoose({ team, deployments }: EnvironmentChoice): string {
  if (team === null) {
    return "No team is selected. An environment is chosen among the selected team's deployments: select a team first.";
  }
  if (deployments === undefined) {
    return `The selected team "${team}" is not one of the teams you can see.`;
  }
  if (deployments.length === 0) {
    return `Team "${team}" has no deployment yet. An org admin makes one in the portal.`;
  }
  return `Team "${team}" has one deployment, in ${deployments[0].environment}: commands act in it.`;
}

// The environments the pick offers for `choice`: with a team selected and a
// choice to make for it (`offersChoice`), those of its deployments the
// developer may act in; with no team selected, none. The pick adds No
// environment wherever it offers anything, and with no team selected it
// offers No environment alone while an environment is saved.
function offered({ team, deployments, current }: EnvironmentChoice): string[] | undefined {
  if (team === null) return current.slug === null ? undefined : [];
  if (deployments === undefined || !offersChoice(environmentsOf(deployments), current)) {
    return undefined;
  }
  return environmentsOf(deployments.filter((deployment) => deployment.reader.mayAct));
}

// Picks an environment from `read`, or no environment, and saves the choice
// in the organization `scope` names, else the current one: an environment
// with `lace environment use`, none with `lace environment clear`. What it
// offers is `offered`'s.
async function pickEnvironment(
  commands: CommandsPort,
  api: ScopeApi,
  scope: { org?: string },
  read: Promise<EnvironmentChoice>,
): Promise<boolean> {
  const picked = await pickFrom(
    api.window,
    read.then((choice) => {
      const { current } = choice;
      const environments = offered(choice);
      return {
        items:
          environments === undefined
            ? []
            : [
                ...environments.map((environment) => ({
                  label: environment,
                  description: described({ name: environment, slug: environment }, current),
                  slug: environment,
                })),
                withoutEnvironment(current),
              ],
        placeholder: placeholder('environment', current),
        none: () => void api.window.showInformationMessage(nothingToChoose(choice)),
      };
    }),
    { placeholder: asking('environment') },
  );
  if (!picked) return false;
  if (picked.slug === null) await commandDocument(commands, 'environment clear', scope);
  else await commandDocument(commands, 'environment use', { environment: picked.slug, ...scope });
  return true;
}

export type Selection = { organization: Current; team: Current; environment: Current };

export async function currentSelection(commands: CommandsPort): Promise<Selection> {
  const [organization, team, environment] = await Promise.all([
    commandDocument(commands, 'org current', {}),
    commandDocument(commands, 'team current', {}),
    commandDocument(commands, 'environment current', {}),
  ]);
  return { organization, team, environment };
}

// The environments of the deployments of the selected team `team`, as `lace
// team list` names them, every page of it; undefined while no team is
// selected, where the list names no team of its slug, and where the list
// cannot be read. The selection is the CLI's own, read without Lace, so a
// window that is signed out still shows it; the teams are read from Lace,
// and the selection is shown without them when they cannot be.
export async function teamEnvironments(
  commands: CommandsPort,
  team: Current,
): Promise<readonly string[] | undefined> {
  if (team.slug === null) return undefined;
  const teams = await everyTeam(commands, {}).catch(() => undefined);
  const deployments = teams === undefined ? undefined : deploymentsOf(teams.items, team.slug);
  return deployments === undefined ? undefined : environmentsOf(deployments);
}

// The commands that save each selection to the CLI's configuration: every
// one of them saves the organization it names.
const SAVED_BY: Readonly<Record<Noun, string>> = {
  organization: 'lace org use, lace team use or lace environment use',
  team: 'lace team use',
  environment: 'lace environment use',
};

// What supplied a selection, in words.
function sourceWords(noun: Noun, source: Exclude<Current['source'], null>): string {
  if (source === 'env') return `set by ${VARIABLES[noun]}`;
  if (source === 'flag') return 'set by a flag';
  return `saved by ${SAVED_BY[noun]}`;
}

// The status bar's text and tooltip for a selection, and what a click on it
// selects. `environments` are those of the selected team's deployments, where
// they were read (`teamEnvironments`). The text names the organization, the
// team and the environment, an environment saved with no team selected
// called an environment, where it would read as a team; while the team's
// deployments are in more than one environment and none is selected, it says
// to choose one, and the click selects the environment. Otherwise the click
// selects the organization while none is, else the team, whose pick goes on
// to the environment where one is needed. With an organization and no team
// selected, the tooltip says what `lace team clear` says of it: commands act
// in the organization.
export function selectionStatus(
  selection: Selection,
  environments?: readonly string[],
): {
  text: string;
  tooltip: string;
  selects: Noun;
} {
  const { organization, team, environment } = selection;
  const line = (noun: Noun, current: Current) => {
    if (current.slug === null) return `No ${noun} selected`;
    const named = `${noun[0].toUpperCase()}${noun.slice(1)}`;
    return `${named}: ${current.slug} (${sourceWords(noun, current.source)})`;
  };
  const teamLine =
    organization.slug !== null && team.slug === null
      ? `${line('team', team)}: commands act in organization "${organization.slug}"`
      : line('team', team);
  const choosing =
    team.slug !== null &&
    environment.slug === null &&
    environments !== undefined &&
    environments.length > 1;
  const selects: Noun =
    organization.slug === null ? 'organization' : choosing ? 'environment' : 'team';
  const text =
    selects === 'organization'
      ? '$(organization) No Lace organization'
      : [
          `$(organization) ${organization.slug}`,
          ...(team.slug === null ? [] : [team.slug]),
          ...(environment.slug !== null
            ? [team.slug === null ? `environment ${environment.slug}` : environment.slug]
            : choosing
              ? ['choose an environment']
              : []),
        ].join(' · ');
  return {
    text,
    tooltip: [
      line('organization', organization),
      teamLine,
      environmentLine(team.slug, environment, environments, line('environment', environment)),
    ].join('\n'),
    selects,
  };
}

// The tooltip's environment line, `said` the selection in words: where the
// team's deployments were read, what that selection means for them.
function environmentLine(
  team: string | null,
  environment: Current,
  environments: readonly string[] | undefined,
  said: string,
): string {
  if (team === null || environments === undefined) return said;
  if (environment.slug !== null) {
    return environments.includes(environment.slug)
      ? said
      : `${said}: team "${team}" has no deployment there`;
  }
  if (environments.length === 0) return `${said}: team "${team}" has no deployment`;
  if (environments.length === 1) {
    return `${said}: commands act in team "${team}"'s deployment in ${environments[0]}`;
  }
  return `${said}: team "${team}" has deployments in ${environments.join(', ')}; choose one`;
}
