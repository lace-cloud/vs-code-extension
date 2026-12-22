// Create Stack on one version of a Registry module, from the registry
// sidebar's rows and module detail: a stack made from that version, `lace
// stack create <slug> --source-module module/<author>/<name>/<system>@<version>`,
// which a runner plans with the inputs the stack stores. It runs through the
// window's runner, bound with the package's `defineCommand` as every command
// the runner runs is, under a progress notification titled by the version
// until its run ends (`runUnderProgress`). The runner's form asks for what
// `stack create` needs beyond the version, the slug and the connection, with
// the prompts Create Stack's form asks with (`formAnswerer`). The stack lies
// in the selected team's deployment: the team `lace team current` reports is
// read before the run, and the run's title, which its progress and its
// prompts carry, says whose stack it makes (`createsWords`). With no team
// selected `stack create` would ask for a stack of the organization, which
// deploys through a cloud account's own connection, one `lace account list`
// lists and the connection prompt cannot: it says so before it asks
// anything, naming the command that creates one and offering Select Team,
// and runs nothing. It reads no directory, so it runs in the developer's
// home. Its notice says the stack was created and where it lies, as `lace
// stack create` prints the stack it answers (`placeLines`), and its tick
// reads the Stacks tree again, which lists the stack under From the Registry. A
// read of its own that fails, or a run that rejects, is said as the window's
// notices say a failure, with the ways out its reason names.
import { type ActionContribution, defineCommand } from '@lace-cloud/canvas/engine';
import type * as vscode from 'vscode';
import { failureOf, failureText } from '../engine/command-outcome';
import type { CommandsMapping } from '../engine/commands-mapping';
import type { RunnerHost } from '../engine/runner-host';
import { moduleKey, type PlacedModule } from '../protocol/registry-protocol';
import { notice, type OfferActions, offersFor } from '../vscode/offers';
import { type RunProgressApi, runUnderProgress } from '../vscode/run-progress';
import { createsWords, noOrganizationStackOf, placeLines, selectedTeam } from './stack-owner';

// Makes a stack from a module at one of its versions.
export type CreateStack = (module: PlacedModule) => Promise<void>;

// The release `--source-module` names, as `lace stack describe` prints one:
// the module on the registry's module axis, `@`, and the version as the
// registry writes it (`v1.2.0`).
export const moduleRelease = ({ author, name, system, version }: PlacedModule): string =>
  `module/${author}/${name}/${system}@${version}`;

// Create Stack on `module` with the team whose slug is `team` selected:
// `stack create` from its release, the slug and the connection left to the
// runner's form. Its notice says where the stack the CLI answers lies, its
// Team and Environment lines as `lace stack create` prints them
// (`placeLines`), from that stack's own document, whatever team was selected
// when the run began.
export function stackFromVersionAction(module: PlacedModule, team: string): ActionContribution {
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
        consume: (rt, e) =>
          rt.ports.presenter.notify(
            'info',
            `Created stack ${e.slug} (${placeLines(e).join(', ')})`,
          ),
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
      await runUnderProgress(api, runner, stackFromVersionAction(module, team), {});
    } catch (error) {
      await notice(api, offers, 'error', failureText(error), offersFor(failureOf(error)));
    }
  };
}
