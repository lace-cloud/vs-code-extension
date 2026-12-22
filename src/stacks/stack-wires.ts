// Wire and Unwire on the inputs of a stack made from a Registry module's
// version: the inputs the Stacks tree lists under such a stack, what each
// row says, and the two edits, each the CLI's own command bound with the
// package's `defineCommand` and run through the window's runner under a
// progress notification until its run ends (`runUnderProgress`).
//
// The inputs are those the stack's version declares, as `lace registry
// describe` of that version, named as the Registry writes it (the source's
// `registryVersion`), reads them (it downloads and certifies the version, so
// it settles later and can be refused; a version read once is read from what
// the window holds after), each with the output it is wired
// to (the stack's `wires`, said from where the stack's document says it reads
// it, `wiredFrom`, in `lace stack describe`'s words: the upstream as
// `team/slug` with its deployment's environment, its slug alone for an
// administration stack, that the output is not shared with this deployment
// while the stack's deployment may not read it, and that the stack no longer
// exists for an upstream whose record is gone, named by the id the wire
// holds) or the value set on it (`variables`), then each
// input the version does not declare that the stack wires, which a plan
// refuses until the wire is removed, or holds otherwise than its last apply
// carried. An input the stack holds otherwise than its last apply carried
// (`unappliedInputs`) says so as `lace stack describe` does: `, not applied
// yet` after its wire or its value, and `removed from the stack, not applied
// yet` where the stack neither wires nor sets it.
//
// Wire (`lace stack update <stack> --wire <input>=<stack>.<output>`) picks
// the stack whose output the input reads among the other stacks every page
// of `lace stack list` lists (those of the selected team's deployments, or,
// with no team selected, those of every deployment the developer reads and
// the organization's administration stacks), each saying the deployment it
// lies in, then the output among those
// `lace output list --stack` lists for it; a stack that lists none (it has
// not applied yet) is asked for the output's name, which a plan checks when
// it reads the wire. Its notice names the stack wired and the output it
// reads as the input rows name a wire's upstream (`wiredWords`). What the CLI
// or the API refuses (a loop through the wires, an input set on the stack, an
// output the stack's applied state does not hold or its deployment does not
// share) is refused in their words. Unwire
// (`lace stack update <stack> --unwire <input>`) is on a wired input alone,
// as the CLI refuses it on any other. Each edit names the stack by its id
// and runs in the developer's home, since it reads no directory; its tick
// reads the tree again, which draws the input as the edit left it.
import {
  type ActionContribution,
  type CommandsPort,
  defineCommand,
  type JsonOf,
} from '@lace-cloud/canvas/engine';
import type * as vscode from 'vscode';
import { commandDocument, documentOf, failureOf, failureText } from '../engine/command-outcome';
import type { CommandsMapping } from '../engine/commands-mapping';
import type { RunnerHost } from '../engine/runner-host';
import { moduleKey } from '../protocol/registry-protocol';
import { registryReads } from '../registry/registry-reads';
import { notice, type OfferActions, offersFor } from '../vscode/offers';
import { pickFrom } from '../vscode/pick';
import { type RunProgressApi, runUnderProgress } from '../vscode/run-progress';
import { everyPage } from './stack-owner';
import {
  fromModuleVersion,
  type ModuleVersion,
  type RowLook,
  releaseWords,
  type Stack,
  stackDescription,
  stackRef,
} from './stack-rows';

// An input as a module version declares it, as `registry describe` reads it.
export type DeclaredInput = JsonOf<'registry describe'>['interface']['inputs'][number];

// One input of a stack made from a module version: its name, how the
// version declares it, when it does, and the output it is wired to, when it
// is.
export type StackInput = {
  name: string;
  declared?: DeclaredInput;
  wire?: { stack: string; output: string };
};

// The version a stack is made from, when it is made from one.
export const versionOf = (stack: Stack): ModuleVersion | undefined =>
  fromModuleVersion(stack) ? stack.source : undefined;

// The inputs of a stack made from a module version: each input `declared`
// lists, in its order, with the output the stack wires it to, then, by name,
// each input `declared` does not list that the stack wires or has not
// applied yet (`unappliedInputs`), one removed from the stack among them.
export function stackInputs(
  declared: readonly DeclaredInput[],
  stack: Pick<Stack, 'wires' | 'unappliedInputs'>,
): StackInput[] {
  const wired = stack.wires ?? {};
  const wireOf = (name: string) => (Object.hasOwn(wired, name) ? { wire: wired[name] } : {});
  const names = new Set(declared.map((input) => input.name));
  const undeclared = new Set(
    [...Object.keys(wired), ...stack.unappliedInputs].filter((name) => !names.has(name)),
  );
  return [
    ...declared.map((input) => ({ name: input.name, declared: input, ...wireOf(input.name) })),
    ...[...undeclared].sort().map((name) => ({ name, ...wireOf(name) })),
  ];
}

// The deployment a stack lies in, as a wire's `wiredFrom` names one: its
// team's slug and its environment; null for an administration stack, which
// lies in no deployment.
type Deployment = Stack['wiredFrom'][string]['deployment'];

// A stack as `lace stack describe` names a wire's upstream under Inputs: as
// `--wire` takes it, `team/slug`, then `.output` where one of its outputs is
// named, then the environment of its deployment; the slug alone, with the
// output, for an administration stack.
function wiredWords(slug: string, deployment: Deployment, output?: string): string {
  const named = output === undefined ? slug : `${slug}.${output}`;
  return deployment === null
    ? named
    : `${deployment.teamSlug}/${named} (${deployment.environment})`;
}

// The deployment `stack` lies in, as `wiredWords` takes it.
const deploymentOf = ({ teamSlug, environment }: Pick<Stack, 'teamSlug' | 'environment'>) =>
  teamSlug === null || environment === null ? null : { teamSlug, environment };

// A wire as `lace stack describe` prints it under Inputs, from where the
// stack's document says the input reads (`from`, its `wiredFrom` entry): the
// upstream and its output (`wiredWords`), and "(not shared with this
// deployment)" while the stack's deployment may not read that output, whose
// plan is refused until a share names it again or the input is unwired. An
// upstream whose record no longer exists has no slug: it is named by the id
// the wire holds, and said to be gone.
function wireWords(
  { stack, output }: NonNullable<StackInput['wire']>,
  from: Stack['wiredFrom'][string] | undefined,
): string {
  if (from === undefined || from.stackSlug === null) {
    return `wired to ${stack}.${output} (the stack no longer exists)`;
  }
  const { deployment, stackSlug, readable } = from;
  const upstream = wiredWords(stackSlug, deployment, output);
  return `wired to ${upstream}${readable ? '' : ' (not shared with this deployment)'}`;
}

// `words` as a line of a tooltip starts, its first letter a capital.
const sentence = (words: string): string => `${words[0].toUpperCase()}${words.slice(1)}`;

// An input row: its name; whether it is wired, and to what, or set on the
// stack, then whether the stack has not applied it yet, an input it neither
// wires nor sets being one removed from it (`stack describe`'s words); and,
// for an input its version does not declare, that the version does not, and
// for a wired one, that a plan refuses the wire. Its actions follow its
// `contextValue`: `laceInput`, then `wired` while it is wired.
export function inputLook(input: StackInput, stack: Stack): RowLook {
  const set = stack.variables !== null && Object.hasOwn(stack.variables, input.name);
  const unapplied = stack.unappliedInputs.includes(input.name);
  const from = Object.hasOwn(stack.wiredFrom, input.name) ? stack.wiredFrom[input.name] : undefined;
  const held =
    input.wire !== undefined ? wireWords(input.wire, from) : set ? 'set on the stack' : undefined;
  const state =
    held !== undefined
      ? `${held}${unapplied ? ', not applied yet' : ''}`
      : unapplied
        ? 'removed from the stack, not applied yet'
        : undefined;
  const version = versionOf(stack);
  const undeclared =
    input.declared === undefined && version !== undefined
      ? `not declared by ${releaseWords(version)}`
      : undefined;
  const declared = input.declared;
  return {
    label: input.name,
    description: [state, undeclared].filter((part) => part !== undefined).join(' · '),
    tooltip: [
      `Input: ${input.name}`,
      ...(declared === undefined
        ? []
        : [
            ...(declared.type === '' ? [] : [`Type: ${declared.type}`]),
            ...(declared.description === '' ? [] : [declared.description]),
          ]),
      ...(state === undefined ? [] : [sentence(state)]),
      ...(undeclared === undefined
        ? []
        : [
            input.wire === undefined
              ? sentence(undeclared)
              : `${sentence(undeclared)}: a plan refuses the wire until it is removed`,
          ]),
    ].join('\n'),
    icon: input.wire === undefined ? 'symbol-variable' : 'plug',
    contextValue: input.wire === undefined ? 'laceInput' : 'laceInput wired',
  };
}

// The row the inputs of a stack made from a version are listed under.
export function inputsLook(stack: Stack): RowLook {
  const version = versionOf(stack);
  const declares = version === undefined ? "the stack's version" : releaseWords(version);
  return {
    label: 'Inputs',
    description: '',
    tooltip: `The inputs ${declares} declares, and those the stack wires or has not applied yet`,
    icon: 'symbol-parameter',
    contextValue: '',
  };
}

// Wire `input` of `stack` to the output `output` of the stack `upstream`.
// Its notice names the stack the CLI answers and the upstream as the input
// rows do (`wiredWords`).
export function wireAction(
  stack: Pick<Stack, 'id'>,
  input: string,
  upstream: Pick<Stack, 'id' | 'slug' | 'teamSlug' | 'environment'>,
  output: string,
): ActionContribution {
  return {
    id: 'wire-input',
    label: `Wire ${input}`,
    placement: 'toolbar',
    requiredPorts: ['commands'],
    requiredContext: ['stack'],
    binding: defineCommand<'stack update'>({
      kind: 'command',
      path: 'stack update',
      args: () => ({ stack: stack.id, wire: [`${input}=${upstream.id}.${output}`] }),
      invalidates: true,
      result: {
        kind: 'notify',
        consume: (rt, updated) => {
          const wired = wiredWords(updated.slug, deploymentOf(updated));
          const read = wiredWords(upstream.slug, deploymentOf(upstream), output);
          rt.ports.presenter.notify('info', `Wired ${input} of ${wired} to ${read}`);
        },
      },
    }),
  };
}

// Remove the wire of `input` of `stack`.
export function unwireAction(stack: Pick<Stack, 'id'>, input: string): ActionContribution {
  return {
    id: 'unwire-input',
    label: `Unwire ${input}`,
    placement: 'toolbar',
    requiredPorts: ['commands'],
    requiredContext: ['stack'],
    binding: defineCommand<'stack update'>({
      kind: 'command',
      path: 'stack update',
      args: () => ({ stack: stack.id, unwire: [input] }),
      invalidates: true,
      result: {
        kind: 'notify',
        consume: (rt, updated) =>
          rt.ports.presenter.notify('info', `Unwired ${input} of ${updated.slug}`),
      },
    }),
  };
}

export type StackWiresOptions = {
  api: RunProgressApi & {
    window: Pick<
      typeof vscode.window,
      | 'createQuickPick'
      | 'showInputBox'
      | 'showInformationMessage'
      | 'showWarningMessage'
      | 'showErrorMessage'
    >;
  };
  commands: Pick<CommandsMapping, 'anywhere'>;
  runner: Pick<RunnerHost, 'run'>;
  // What a notice about a read that failed offers.
  offers: OfferActions;
};

export type StackWires = {
  // The inputs `version` declares. Rejects as its `registry describe` does.
  declared: (version: ModuleVersion) => Promise<readonly DeclaredInput[]>;
  wire: (stack: Stack, input: string) => Promise<void>;
  unwire: (stack: Stack, input: string) => Promise<void>;
};

// Every stack `lace stack list` lists, every page of it read in the
// developer's home: those of the selected team's deployments, or, with no
// team selected, those of every deployment the developer reads and, for an
// org admin, the organization's administration stacks; the stacks deployed
// from a directory and those made from a Registry module's version alike.
export function listedStacks(home: Pick<CommandsPort, 'invoke'>): Promise<Stack[]> {
  return everyPage('stack list', (page) => commandDocument(home, 'stack list', page));
}

export function stackWires(options: StackWiresOptions): StackWires {
  const { api, commands, runner, offers } = options;
  const reads = registryReads(commands);
  // The inputs of each version read, by the module and the version as the
  // Registry writes it, the form `registry describe` names a version by; a
  // read that failed is dropped, so the next ask reads it again.
  const declaredBy = new Map<string, Promise<readonly DeclaredInput[]>>();

  function declared(version: ModuleVersion): Promise<readonly DeclaredInput[]> {
    const key = `${moduleKey(version)}@${version.registryVersion}`;
    const held = declaredBy.get(key);
    if (held) return held;
    const read = reads
      .describe(moduleKey(version), version.registryVersion)
      .then((outcome) => documentOf(outcome).interface.inputs);
    declaredBy.set(key, read);
    read.catch(() => declaredBy.delete(key));
    return read;
  }

  const failed = (error: unknown) =>
    notice(api, offers, 'error', failureText(error), offersFor(failureOf(error)));

  // The stack whose output `input` of `stack` reads: a pick of the other
  // stacks `stack list` lists, on screen while they are listed, each saying
  // the deployment it lies in, as the list's STACK column does.
  async function pickUpstream(stack: Stack, input: string): Promise<Stack | undefined> {
    const chosen = await pickFrom(
      api.window,
      commands
        .anywhere()
        .then(listedStacks)
        .then((items) => ({
          items: items
            .filter((each) => each.id !== stack.id)
            .map((each) => ({
              label: each.name,
              description: stackDescription(each, false),
              stack: each,
            })),
          none: () =>
            void api.window.showInformationMessage('There is no other stack to wire from.'),
        })),
      {
        title: `Wire ${input}: ${stack.slug}`,
        placeholder: `The stack whose output ${input} reads`,
        matchOnDescription: true,
      },
    );
    return chosen?.stack;
  }

  // The output of `upstream` that `input` reads: a pick of those `output
  // list` lists, or, where it lists none, the name typed.
  async function pickOutput(
    stack: Stack,
    input: string,
    upstream: Stack,
  ): Promise<string | undefined> {
    const title = `Wire ${input}: ${stack.slug}`;
    let listsNone = false;
    const chosen = await pickFrom(
      api.window,
      commands
        .anywhere()
        .then((home) => commandDocument(home, 'output list', { stack: upstream.id }))
        .then((listed) => ({
          items: ('outputs' in listed ? listed.outputs : []).map((output) => ({
            label: output.name,
            description: [
              ...(output.type === null ? [] : [output.type]),
              ...(output.sensitive ? ['sensitive'] : []),
            ].join(' · '),
          })),
          none: () => {
            listsNone = true;
          },
        })),
      { title, placeholder: `The output of ${upstream.slug} that ${input} reads` },
    );
    if (chosen) return chosen.label;
    if (!listsNone) return undefined;
    return api.window.showInputBox({
      title,
      prompt: [
        `${upstream.slug} lists no output yet.`,
        `The name of its output that ${input} reads, which a plan checks when it reads the wire`,
      ].join(' '),
      validateInput: (typed) => (typed === '' ? "Type the output's name" : undefined),
    });
  }

  return {
    declared,
    async wire(stack, input) {
      try {
        const upstream = await pickUpstream(stack, input);
        if (!upstream) return;
        const output = await pickOutput(stack, input, upstream);
        if (output === undefined) return;
        await runUnderProgress(api, runner, wireAction(stack, input, upstream, output), {
          stack: stackRef(stack),
        });
      } catch (error) {
        await failed(error);
      }
    },
    async unwire(stack, input) {
      await runUnderProgress(api, runner, unwireAction(stack, input), { stack: stackRef(stack) });
    },
  };
}
