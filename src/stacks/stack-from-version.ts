// Create Stack on one version of a Registry module, from the registry
// sidebar's rows and module detail: a stack made from that version, `lace
// stack create <slug> --source-module module/<author>/<name>/<system>@<version>`,
// which a runner plans with the inputs the stack stores. It runs through the
// window's runner, bound with the package's `defineCommand` as every command
// the runner runs is, under a progress notification titled by the version
// until its run ends (`runUnderProgress`). The runner's form asks for what
// `stack create` needs beyond the version, the slug and the connection, with
// the prompts Create Stack's form asks with (`formAnswerer`). The stack is the
// selected team's, or, with no team selected, the organization's, as Create
// Stack's is: the team `lace team current` reports is read before the run,
// and the run's title, which its progress and its prompts carry, says whose
// stack it makes (`createsWords`). It reads no directory, so it runs in the
// developer's home. Its notice says the stack was created and whose it is,
// by the stack the CLI answers, and its tick reads the Stacks tree again,
// which lists the stack under From the Registry.
import { type ActionContribution, defineCommand } from '@lace-cloud/canvas/engine';
import type { CommandsMapping } from '../engine/commands-mapping';
import type { RunnerHost } from '../engine/runner-host';
import { moduleKey, type PlacedModule } from '../protocol/registry-protocol';
import { type RunProgressApi, runUnderProgress } from '../vscode/run-progress';
import { createsWords, selectedTeam } from './stack-owner';

// Makes a stack from a module at one of its versions.
export type CreateStack = (module: PlacedModule) => Promise<void>;

// The release `--source-module` names, as `lace stack describe` prints one:
// the module on the registry's module axis, `@`, and the version as the
// registry writes it (`v1.2.0`).
export const moduleRelease = ({ author, name, system, version }: PlacedModule): string =>
  `module/${author}/${name}/${system}@${version}`;

// Create Stack on `module` with `team` selected, or none: `stack create`
// from its release, the slug and the connection left to the runner's form.
// The stack the CLI answers says whose it is: the organization's when it has
// no team, else the selected team's, named by its id where none was read.
export function stackFromVersionAction(
  module: PlacedModule,
  team: string | null,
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
          const made = e.teamId === null ? null : (team ?? e.teamId);
          rt.ports.presenter.notify('info', `Created stack ${e.slug} ${createsWords(made)}`);
        },
      },
    }),
  };
}

export function stackFromVersion(
  api: RunProgressApi,
  commands: Pick<CommandsMapping, 'anywhere'>,
  runner: Pick<RunnerHost, 'run'>,
): CreateStack {
  return async (module) => {
    const team = await selectedTeam(await commands.anywhere());
    await runUnderProgress(api, runner, stackFromVersionAction(module, team), {});
  };
}
