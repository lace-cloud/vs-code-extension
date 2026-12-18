// Create Stack on one version of a Registry module, from the registry
// sidebar's rows and module detail: a stack made from that version, `lace
// stack create <slug> --source-module module/<author>/<name>/<system>@<version>`,
// which a runner plans with the inputs the stack stores. It runs through the
// window's runner, bound with the package's `defineCommand` as every command
// the runner runs is, under a progress notification titled by the version
// until its run ends (`runUnderProgress`). The runner's form asks for what
// `stack create` needs beyond the version, the slug and the connection, with
// the prompts Create Stack's form asks with (`formAnswerer`). The stack is the
// selected team's: the team `lace team current` reports is read before the
// run, and the run's title, which its progress and its prompts carry, says
// whose stack it makes (`createsWords`). With no team selected `stack
// create` would ask for a stack of the organization, which deploys through a
// cloud account's own connection, one `lace account list` lists and the
// connection prompt cannot: it says so before it asks anything, naming the
// command that creates one and offering Select Team, and runs nothing. It reads no directory, so it
// runs in the developer's home. Its notice says the stack was created and
// whose it is, by the team of the stack the CLI answers (`teamId`), named
// from the organization's teams read once the stack is answered (by its id
// where they cannot be read), and its tick reads the Stacks tree again,
// which lists the stack under From the Registry. A read of its own that
// fails, or a run that rejects, is said as the window's notices say a
// failure, with the ways out its reason names.
import {
  type ActionContribution,
  type CommandsPort,
  defineCommand,
} from '@lace-cloud/canvas/engine';
import type * as vscode from 'vscode';
import { failureOf, failureText } from '../engine/command-outcome';
import type { CommandsMapping } from '../engine/commands-mapping';
import type { RunnerHost } from '../engine/runner-host';
import { moduleKey, type PlacedModule } from '../protocol/registry-protocol';
import { notice, type OfferActions, offersFor } from '../vscode/offers';
import { type RunProgressApi, runUnderProgress } from '../vscode/run-progress';
import { createsWords, noOrganizationStackOf, selectedTeam, teamNamed } from './stack-owner';

// Makes a stack from a module at one of its versions.
export type CreateStack = (module: PlacedModule) => Promise<void>;

// The release `--source-module` names, as `lace stack describe` prints one:
// the module on the registry's module axis, `@`, and the version as the
// registry writes it (`v1.2.0`).
export const moduleRelease = ({ author, name, system, version }: PlacedModule): string =>
  `module/${author}/${name}/${system}@${version}`;

// Create Stack on `module` with `team` selected: `stack create` from its
// release, the slug and the connection left to the runner's form. Its notice
// says whose the stack the CLI answers is, by that stack's own `teamId`,
// whatever team was selected when the run began, named from the teams read
// in `home` once the stack is answered (`teamNamed`). The document's type
// allows a stack of no team; no create this window sends is answered with
// one, since a team's connection, the only kind its prompt offers, admits
// its team's stacks alone, so that stack is said with no team.
export function stackFromVersionAction(
  module: PlacedModule,
  team: string,
  home: Pick<CommandsPort, 'invoke'>,
): ActionContribution {
  const release = moduleRelease(module);
  return {
    id: 'create-from-version',
    label: `Create stack ${createsWords(team)} from ${moduleKey(module)} ${module.version}`,
    placement: 'toolbar',
    requiredPorts: ['commands'],
    binding: defineCommand<'stack create'>({
      kind: 'command',
      path: 'stack create',
      args: () => ({ sourceModule: release }),
      invalidates: true,
      result: {
        kind: 'notify',
        consume: (rt, e) => {
          const created = `Created stack ${e.slug}`;
          if (e.teamId === null) rt.ports.presenter.notify('info', created);
          else {
            void teamNamed(home, e.teamId).then((named) =>
              rt.ports.presenter.notify('info', `${created} ${createsWords(named)}`),
            );
          }
        },
      },
    }),
  };
}

export function stackFromVersion(
  api: RunProgressApi & {
    window: Pick<
      typeof vscode.window,
      'showInformationMessage' | 'showWarningMessage' | 'showErrorMessage'
    >;
  },
  commands: Pick<CommandsMapping, 'anywhere'>,
  runner: Pick<RunnerHost, 'run'>,
  // What the notice of a create that needs a team selected offers.
  offers: OfferActions,
): CreateStack {
  return async (module) => {
    try {
      const home = await commands.anywhere();
      const team = await selectedTeam(home);
      if (team === null) {
        await notice(api, offers, 'warn', noOrganizationStackOf(moduleRelease(module)), [
          { kind: 'selectTeam' },
        ]);
        return;
      }
      await runUnderProgress(api, runner, stackFromVersionAction(module, team, home), {});
    } catch (error) {
      await notice(api, offers, 'error', failureText(error), offersFor(failureOf(error)));
    }
  };
}
