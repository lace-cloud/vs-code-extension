// The organization and team every scoped command runs in. They are the
// CLI's own choice, saved by `lace org use` and `lace team use` and read by
// `lace org current` and `lace team current`, so a terminal and the
// extension always agree; the extension keeps neither.
//
// Each pick is on screen from the moment it is asked for and fills when its
// read settles (`vscode/pick.ts`). Choosing an organization goes on to
// choosing its team: the team pick opens as the organization is saved, and
// the team is listed and saved in the organization just chosen, named by
// `--org`, so the saved team belongs to it even while the engine's
// environment sets another organization. Beside the teams the pick offers
// the organization itself, No team, which clears the saved team with `lace
// team clear`, so commands act in the organization: `lace stack list` then
// lists the stacks of every team the developer reads, and `lace stack
// create` asks for a stack of the organization. An organization with no
// team has nothing to pick from; teams are created in the portal, on the
// page `lace team list` names (`createUrl`), which Open Portal opens: the
// window's offer, on a notice that says its failure as every notice does.
import type { CommandsPort, JsonOf } from '@lace-cloud/canvas/engine';
import type * as vscode from 'vscode';
import { commandDocument } from '../engine/command-outcome';
import { type NoticeApi, notice, type OfferActions } from '../vscode/offers';
import { pickFrom } from '../vscode/pick';
import { rowDescription, type SluggedRow } from '../vscode/slug-beside';

export type ScopeApi = NoticeApi & {
  window: Pick<typeof vscode.window, 'createQuickPick'>;
};

type Current = JsonOf<'org current'>;
type Noun = 'organization' | 'team';

const asking = (noun: Noun): string => `Select a Lace ${noun}`;

// What the pick says about the selection the command reports. With the
// selection set by the engine's environment, a saved choice does not apply
// until that variable is unset.
function placeholder(noun: Noun, current: Current): string {
  return current.source === 'env'
    ? `The Lace engine's environment sets the ${noun}; the choice made here is saved and applies once that variable is unset`
    : asking(noun);
}

// A row's description: the slug where it says more than the name, whether it
// is the current one, then what else the row carries, on the row's one line.
const described = (row: SluggedRow, current: Current, ...rest: string[]): string =>
  rowDescription(row, [...(row.slug === current.slug ? ['current'] : []), ...rest]);

// The teams `lace team list` lists in `scope`, and the one `lace team
// current` reports there.
const teamsIn = (commands: CommandsPort, scope: { org?: string }) =>
  Promise.all([
    commandDocument(commands, 'team list', scope),
    commandDocument(commands, 'team current', scope),
  ]);

// Picks an organization from `lace org list`, saves it with `lace org use`
// and goes on to its team. Resolves true when a choice was saved. `offers`
// is what the notice of an organization with no team offers.
export async function selectOrganization(
  commands: CommandsPort,
  api: ScopeApi,
  offers: OfferActions,
): Promise<boolean> {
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
    offers,
    scope,
    saved.then(() => teamsIn(commands, scope)),
  );
  await saved;
  return true;
}

// Picks a team of the current organization, or no team, and saves the
// choice. Resolves true when a choice was saved.
export const selectTeam = (
  commands: CommandsPort,
  api: ScopeApi,
  offers: OfferActions,
): Promise<boolean> => pickTeam(commands, api, offers, {}, teamsIn(commands, {}));

// The pick's row for the organization itself, no team: marked while none is
// selected, and described by what `lace team clear` says follows.
const withoutTeam = (current: Current) => ({
  label: 'No team',
  description: `${current.slug === null ? 'current · ' : ''}commands act in the organization`,
  slug: null,
});

// Picks a team from `listed`, or no team, and saves the choice in the
// organization `scope` names, else the current one: a team with `lace team
// use`, no team with `lace team clear`. An organization with no team says
// so in a notice the pick does not wait on, Open Portal on it.
async function pickTeam(
  commands: CommandsPort,
  api: ScopeApi,
  offers: OfferActions,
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
        void notice(
          api,
          offers,
          'info',
          'This organization has no team yet. Teams are created in the portal.',
          [{ kind: 'openPortal', url: teams.createUrl }],
        ),
    })),
    { placeholder: asking('team') },
  );
  if (!picked) return false;
  if (picked.slug === null) await commandDocument(commands, 'team clear', scope);
  else await commandDocument(commands, 'team use', { team: picked.slug, ...scope });
  return true;
}

export type Selection = { organization: Current; team: Current };

export async function currentSelection(commands: CommandsPort): Promise<Selection> {
  const [organization, team] = await Promise.all([
    commandDocument(commands, 'org current', {}),
    commandDocument(commands, 'team current', {}),
  ]);
  return { organization, team };
}

const SOURCES: Readonly<Record<NonNullable<Current['source']>, string>> = {
  config: 'saved by lace org use or lace team use',
  env: "set by the Lace engine's environment",
  flag: 'set by a flag',
};

// The status bar's text and tooltip for a selection, and what a click on it selects: the organization
// while none is, else the team. With an organization and no team selected, the tooltip says what
// `lace team clear` says of it: commands act in the organization.
export function selectionStatus(selection: Selection): {
  text: string;
  tooltip: string;
  selects: Noun;
} {
  const { organization, team } = selection;
  const line = (noun: string, current: Current) =>
    current.slug === null
      ? `No ${noun} selected`
      : `${noun[0].toUpperCase()}${noun.slice(1)}: ${current.slug} (${SOURCES[current.source]})`;
  const teamLine =
    organization.slug !== null && team.slug === null
      ? `${line('team', team)}: commands act in organization "${organization.slug}"`
      : line('team', team);
  const selects: Noun = organization.slug === null ? 'organization' : 'team';
  const text =
    selects === 'organization'
      ? '$(organization) No Lace organization'
      : `$(organization) ${organization.slug}${team.slug === null ? '' : ` · ${team.slug}`}`;
  return {
    text,
    tooltip: [line('organization', organization), teamLine].join('\n'),
    selects,
  };
}
