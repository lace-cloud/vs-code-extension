// Whose a stack is, in the CLI's words. A stack is a team's or, with no
// team, the organization's own; a command run with no team selected acts in
// the organization: `lace stack list` lists the stacks of every team the
// developer reads and, for an org admin, the organization's own, each named
// with its team, and `lace stack create` asks for a stack of the
// organization, which only an org admin creates. A stack of the organization
// is the one that administers a cloud account: it deploys through that
// account's own connection, which `lace account list` lists and `lace
// connection list` never does, and runs a published module release alone.
// The canvas package binds no document of `lace account list`, so this
// window cannot offer those accounts: with no team selected Create Stack
// says so before it asks anything, offering Select Team, and creates
// nothing.
//
// A stack's document names its team by id alone (`teamId`), so a team's slug
// is read from `lace team list`, every page of it, once beside the list of
// stacks it names the rows of; a document that carries the team itself (a
// wire's upstream, a share) is read as it is.
import type { CommandsPort } from '@lace-cloud/canvas/engine';
import { commandDocument } from '../engine/command-outcome';
import type { Stack } from './stack-rows';

// What a person reads in a stack's team's place for a stack of no team, the
// organization's own: the words the API's document declares on a Stack's
// `teamId` (`x-null-words`), which `lace stack list` prints in its TEAM
// column and `lace stack describe` on its Team line.
export const OF_NO_TEAM = 'Belongs to the organization';

// The slug of each team of the organization the developer reads, by the
// team's id.
export type TeamSlugs = ReadonlyMap<string, string>;

// How many items a read of every page asks a page for: what the CLI's own
// read of an organization's teams asks (`command.TeamSlugs`, `Limit: 500`),
// the most the server gives a page.
export const PAGE = 500;

// One page of a list as the CLI's documents carry it.
type Page<T> = { items: readonly T[]; nextCursor: string | null; hasMore: boolean };

// Every item of a list, each page read with `read` from the cursor the page
// before named. A page that says more follow and names no cursor is no
// answer to go on with: the read rejects, naming `list`.
export async function everyPage<T>(
  list: string,
  read: (page: { limit: number; cursor?: string }) => Promise<Page<T>>,
): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | undefined;
  for (;;) {
    const page = await read(cursor === undefined ? { limit: PAGE } : { limit: PAGE, cursor });
    all.push(...page.items);
    if (!page.hasMore) return all;
    if (page.nextCursor === null || page.nextCursor === '') {
      throw new Error(
        `lace ${list} says more follow its page and names no cursor to read them from`,
      );
    }
    cursor = page.nextCursor;
  }
}

// Every page of `lace team list`, read in the developer's home.
export async function teamSlugs(home: Pick<CommandsPort, 'invoke'>): Promise<TeamSlugs> {
  const teams = await everyPage('team list', (page) => commandDocument(home, 'team list', page));
  return new Map(teams.map((team) => [team.id, team.slug]));
}

// Whose `stack` is, as `lace stack list` says it in its TEAM column: its
// team by its slug, by its id where `teams` holds no slug for it, or the
// API's words for a stack of no team.
export const ownerWords = (stack: Pick<Stack, 'teamId'>, teams: TeamSlugs): string =>
  stack.teamId === null ? OF_NO_TEAM : (teams.get(stack.teamId) ?? stack.teamId);

// The team a scoped command sends now, as `lace team current` reports it;
// null with none selected, when the command acts in the organization.
export const selectedTeam = async (home: Pick<CommandsPort, 'invoke'>): Promise<string | null> =>
  (await commandDocument(home, 'team current', {})).slug;

// Whose stacks a list read now lists: the selected team's, or, with none
// selected, the organization's, with the slug of each team the developer
// reads (`teams`), which names whose each row is.
export type ListScope = { team: string | null; teams?: TeamSlugs };

export async function listScope(home: Pick<CommandsPort, 'invoke'>): Promise<ListScope> {
  const team = await selectedTeam(home);
  return team === null ? { team, teams: await teamSlugs(home) } : { team };
}

// Whose `stack` is, where the list it is of spans the organization;
// undefined in a selected team's list, where every row is that team's.
export const ownerIn = (scope: ListScope, stack: Pick<Stack, 'teamId'>): string | undefined =>
  scope.teams && ownerWords(stack, scope.teams);

// Whose stack `lace stack create` makes with `team` selected, as its help
// says it: a stack in the selected team.
export const createsWords = (team: string): string => `in team ${team}`;

// What Create Stack on a module directory says with no team selected, where
// `lace stack create` asks for a stack of the organization: the API admits
// one from a published module release alone, and refuses any other source in
// its cloud's word for an account ("A stack of the organization on the
// <account noun>'s own connection runs a published module release, which a
// Runner plans.").
export const NO_ORGANIZATION_STACK_OF_A_DIRECTORY =
  'No team is selected, so Create Stack would ask for a stack of the organization, which runs a published module release, never a directory.';

// What Create Stack on `release` says with no team selected: a stack of the
// organization deploys through a cloud account's own connection ("a stack of
// the organization deploys through an account's anchor", the API's refusal
// of a team's connection), which `lace account list` lists and this window
// cannot, so it names the command that creates one, and who it creates one
// for: only an org admin, as `lace stack create` says in its help.
export const noOrganizationStackOf = (release: string): string =>
  `No team is selected, so Create Stack would ask for a stack of the organization, which only an org admin creates and which deploys through a cloud account's own connection. An org admin runs: lace stack create <slug> --source-module ${release} --connection <an id lace account list lists>`;

// The team of a stack `stack create` answered, as its notice names it: by
// the slug `lace team list` names it by, read once the stack is answered, or
// by its id where the teams cannot be read or hold no slug for it. A stack
// was created either way, so the read's failure is never the answer.
export const teamNamed = (home: Pick<CommandsPort, 'invoke'>, teamId: string): Promise<string> =>
  teamSlugs(home).then(
    (teams) => teams.get(teamId) ?? teamId,
    () => teamId,
  );
