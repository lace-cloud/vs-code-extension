// Create Stack on one version of a Registry module, from the registry
// sidebar's rows and module detail: a stack made from that version, `lace
// stack create <slug> --source-module module/<author>/<name>/<system>@<version>`,
// which a runner plans with the inputs the stack stores. It runs through the
// window's runner, bound with the package's `defineCommand` as every command
// the runner runs is, under a progress notification titled by the version
// until its run ends (`runUnderProgress`). The runner's form asks for what
// `stack create` needs beyond the version, the slug and the connection, with
// the prompts Create Stack's form asks with (`formAnswerer`); the stack is the
// selected team's, as Create Stack's is. It reads no directory, so it runs in
// the developer's home. Its notice says the stack was created, and its tick
// reads the Stacks tree again, which lists the stack under From the Registry.
import { type ActionContribution, defineCommand } from '@lace-cloud/canvas/engine';
import type { RunnerHost } from '../engine/runner-host';
import { moduleKey, type PlacedModule } from '../protocol/registry-protocol';
import { type RunProgressApi, runUnderProgress } from '../vscode/run-progress';

// Makes a stack from a module at one of its versions.
export type CreateStack = (module: PlacedModule) => Promise<void>;

// The release `--source-module` names, as `lace stack describe` prints one:
// the module on the registry's module axis, `@`, and the version as the
// registry writes it (`v1.2.0`).
export const moduleRelease = ({ author, name, system, version }: PlacedModule): string =>
  `module/${author}/${name}/${system}@${version}`;

// Create Stack on `module`: `stack create` from its release, the slug and
// the connection left to the runner's form.
export function stackFromVersionAction(module: PlacedModule): ActionContribution {
  const release = moduleRelease(module);
  return {
    id: 'create-from-version',
    label: `Create stack from ${moduleKey(module)} ${module.version}`,
    placement: 'toolbar',
    requiredPorts: ['commands'],
    binding: defineCommand<'stack create'>({
      kind: 'command',
      path: 'stack create',
      args: () => ({ sourceModule: release }),
      invalidates: true,
      result: {
        kind: 'notify',
        consume: (rt, e) => rt.ports.presenter.notify('info', `Created stack ${e.slug}`),
      },
    }),
  };
}

export function stackFromVersion(
  api: RunProgressApi,
  runner: Pick<RunnerHost, 'run'>,
): CreateStack {
  return (module) => runUnderProgress(api, runner, stackFromVersionAction(module), {});
}
