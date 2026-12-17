// Whose a stack is, in the CLI's words. A stack is a team's or, with no
// team, the organization's own; a command run with no team selected acts in
// the organization: `lace stack list` lists the stacks of every team the
// developer reads and, for an org admin, the organization's own, each named
// with its team, and `lace stack create` asks for a stack of the
// organization, which only an org admin creates.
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

// Every page of `lace team list`, read in the developer's home.
export async function teamSlugs(home: Pick<CommandsPort, 'invoke'>): Promise<TeamSlugs> {
  const slugs = new Map<string, string>();
  let cursor: string | undefined;
  do {
    const page = await commandDocument(home, 'team list', cursor === undefined ? {} : { cursor });
    for (const team of page.items) slugs.set(team.id, team.slug);
    cursor = page.hasMore ? (page.nextCursor ?? undefined) : undefined;
  } while (cursor !== undefined);
  return slugs;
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

// Whose stack `lace stack create` makes, as its help says it: a stack in the
// selected team, or, with no team selected, a stack of the organization.
export const createsWords = (team: string | null): string =>
  team === null ? 'of the organization' : `in team ${team}`;
