// Wire and Unwire on the inputs of a stack made from a Registry module's
// version: the inputs the Stacks tree lists under such a stack, what each
// row says, and the two edits, each the CLI's own command bound with the
// package's `defineCommand` and run through the window's runner under a
// progress notification until its run ends (`runUnderProgress`).
//
// The inputs are those the stack's version declares, as `lace registry
// describe` of that version reads them (it downloads and certifies the
// version, so it settles later and can be refused; a version read once is
// read from what the window holds after), each with the output it is wired
// to (the stack's `wires`) or the value set on it (`variables`), then each
// input the stack wires that the version does not declare, which a plan
// refuses until the wire is removed.
//
// Wire (`lace stack update <stack> --wire <input>=<stack>.<output>`) picks
// the stack whose output the input reads among every stack of the team, as
// every page of `lace stack list` lists them, then the output among those
// `lace output list --stack` lists for it; a stack that lists none (it has
// not applied yet) is asked for the output's name, which a plan checks when
// it reads the wire. Nothing is filtered: what the CLI or the API refuses
// (a loop through the team's wires, an input set on the stack, an output the
// stack's applied state does not hold) is refused in their words. Unwire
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
import { type RowLook, type Stack, stackDescription, stackRef } from './stack-rows';

type ModuleVersion = Extract<NonNullable<Stack['source']>, { kind: 'module_version' }>;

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
  stack.source?.kind === 'module_version' ? stack.source : undefined;

// The version as the stack names it: the module's address and its version.
const releaseWords = (version: ModuleVersion): string => `${moduleKey(version)} ${version.version}`;

// The inputs of a stack made from a module version: each input `declared`
// lists, in its order, with the output the stack wires it to, then each
// input the stack wires that `declared` does not list, by name.
export function stackInputs(
  declared: readonly DeclaredInput[],
  wires: Stack['wires'],
): StackInput[] {
  const wired = wires ?? {};
  const wireOf = (name: string) => (Object.hasOwn(wired, name) ? { wire: wired[name] } : {});
  const names = new Set(declared.map((input) => input.name));
  return [
    ...declared.map((input) => ({ name: input.name, declared: input, ...wireOf(input.name) })),
    ...Object.keys(wired)
      .filter((name) => !names.has(name))
      .sort()
      .map((name) => ({ name, ...wireOf(name) })),
  ];
}

// A wire as `lace stack describe` prints it, `wired to <stack>.<output>`,
// the stack by its slug where `slugOf` knows it, else by its id.
const wireWords = (
  { stack, output }: NonNullable<StackInput['wire']>,
  slugOf: (id: string) => string | undefined,
): string => `wired to ${slugOf(stack) ?? stack}.${output}`;

// `words` as a line of a tooltip starts, its first letter a capital.
const sentence = (words: string): string => `${words[0].toUpperCase()}${words.slice(1)}`;

// An input row: its name; whether it is wired, and to what, or set on the
// stack (`stack describe`'s words); and, for a wired input its version does
// not declare, that the version does not. Its actions follow its
// `contextValue`: `laceInput`, then `wired` while it is wired.
export function inputLook(
  input: StackInput,
  stack: Stack,
  slugOf: (id: string) => string | undefined,
): RowLook {
  const set = stack.variables !== null && Object.hasOwn(stack.variables, input.name);
  const state =
    input.wire !== undefined
      ? wireWords(input.wire, slugOf)
      : set
        ? 'set on the stack'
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
        : [`${sentence(undeclared)}: a plan refuses the wire until it is removed`]),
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
    tooltip: `The inputs ${declares} declares, and the inputs the stack wires`,
    icon: 'symbol-parameter',
    contextValue: '',
  };
}

// Wire `input` of `stack` to the output `output` of the stack `upstream`.
export function wireAction(
  stack: Pick<Stack, 'id'>,
  input: string,
  upstream: Pick<Stack, 'id' | 'slug'>,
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
        consume: (rt, updated) =>
          rt.ports.presenter.notify(
            'info',
            `Wired ${input} of ${updated.slug} to ${upstream.slug}.${output}`,
          ),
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

// Every stack of the team, every page of `lace stack list` read in the
// developer's home: the stacks deployed from a directory and those made from
// a Registry module's version alike.
export async function teamStacks(home: Pick<CommandsPort, 'invoke'>): Promise<Stack[]> {
  const all: Stack[] = [];
  let cursor: string | undefined;
  do {
    const page = await commandDocument(
      home,
      'stack list',
      cursor === undefined ? {} : { cursor },
    );
    all.push(...page.items);
    cursor = page.hasMore ? (page.nextCursor ?? undefined) : undefined;
  } while (cursor !== undefined);
  return all;
}

export function stackWires(options: StackWiresOptions): StackWires {
  const { api, commands, runner, offers } = options;
  const reads = registryReads(commands);
  // The inputs of each version read, by the version; a read that failed is
  // dropped, so the next ask reads it again.
  const declaredBy = new Map<string, Promise<readonly DeclaredInput[]>>();

  function declared(version: ModuleVersion): Promise<readonly DeclaredInput[]> {
    const key = `${moduleKey(version)}@${version.version}`;
    const held = declaredBy.get(key);
    if (held) return held;
    const read = reads
      .describe(moduleKey(version), version.version)
      .then((outcome) => documentOf(outcome).interface.inputs);
    declaredBy.set(key, read);
    read.catch(() => declaredBy.delete(key));
    return read;
  }

  const failed = (error: unknown) =>
    notice(api, offers, 'error', failureText(error), offersFor(failureOf(error)));

  // The stack whose output `input` of `stack` reads: a pick of the team's
  // stacks, on screen while they are listed.
  async function pickUpstream(stack: Stack, input: string): Promise<Stack | undefined> {
    const chosen = await pickFrom(
      api.window,
      commands
        .anywhere()
        .then(teamStacks)
        .then((items) => ({
          items: items.map((each) => ({
            label: each.name,
            description: stackDescription(each, false),
            stack: each,
          })),
          none: () => void api.window.showInformationMessage('The team has no stack yet.'),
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
        .then(({ outputs }) => ({
          items: outputs.map((output) => ({
            label: output.name,
            description: [output.type, ...(output.sensitive ? ['sensitive'] : [])].join(' · '),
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
