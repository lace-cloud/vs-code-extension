// Whose a stack is, in the CLI's words. A stack lies in a deployment, which
// is placed in a team and an environment, or, an administration stack, in no
// deployment: the organization's own, at the organization or at an
// environment an org admin placed it at. A stack's document names where it
// lies (`teamSlug`, `environment`), so every row, pick and notice names it
// from the stack itself, read nowhere else. A command run with no team
// selected acts in the organization: `lace stack list` lists the stacks of
// every deployment the developer reads and, for an org admin, the
// administration stacks, and `lace stack create` asks for a stack of the
// organization, which only an org admin creates. A stack of the organization
// is the one that administers a cloud account: it deploys through that
// account's own connection, which `lace account list` lists and `lace
// connection list` never does, and runs a published module release alone.
// The canvas package binds no document of `lace account list`, so this
// window cannot offer those accounts: with no team selected Create Stack
// says so before it asks anything, offering Select Team, and creates
// nothing.
import { type CommandsPort, STACK_NO_DEPLOYMENT_WORDS } from '@lace-cloud/canvas/engine';
import { deploymentWords } from '@lace-cloud/ui/format';
import { commandDocument } from '../engine/command-outcome';
import type { Stack } from './stack-rows';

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

// Where `stack` lies, as `lace stack describe` and `lace stack create` print
// its Team and Environment lines: its deployment's team by its slug, or, for
// an administration stack, the API's words in the team's place; then the
// environment, where it lies in one.
export const placeLines = ({
  teamSlug,
  environment,
}: Pick<Stack, 'teamSlug' | 'environment'>): string[] => [
  `Team: ${teamSlug ?? STACK_NO_DEPLOYMENT_WORDS}`,
  ...(environment === null ? [] : [`Environment: ${environment}`]),
];

// Whose `stack` is, as Lace's stack label names it beside the stack: its
// deployment, by its team's slug and its environment's name
// (`deploymentWords`, "platform (production)"); for an administration stack,
// which lies in no deployment, the API's words in the team's place
// (`STACK_NO_DEPLOYMENT_WORDS`), with the environment it is placed at where
// it is placed at one.
export function ownerWords(stack: Pick<Stack, 'teamSlug' | 'environment'>): string {
  const team = stack.teamSlug ?? STACK_NO_DEPLOYMENT_WORDS;
  return stack.environment === null ? team : deploymentWords(team, stack.environment);
}

// The team a scoped command sends now, as `lace team current` reports it;
// null with none selected, when the command acts in the organization.
export const selectedTeam = async (home: Pick<CommandsPort, 'invoke'>): Promise<string | null> =>
  (await commandDocument(home, 'team current', {})).slug;

// Whose stack `lace stack create` makes with the team whose slug is `team`
// selected, as its help says it: a stack in the selected team's deployment.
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
// of a deployment's connection), which `lace account list` lists and this
// window cannot, so it names the command that creates one, and who it
// creates one for: only an org admin, as `lace stack create` says in its
// help.
export const noOrganizationStackOf = (release: string): string =>
  `No team is selected, so Create Stack would ask for a stack of the organization, which only an org admin creates and which deploys through a cloud account's own connection. An org admin runs: lace stack create <slug> --source-module ${release} --connection <an id lace account list lists>`;
