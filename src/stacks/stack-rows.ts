// What the Stacks tree draws, as pure functions of the CLI's documents and
// of naming a root: the state a view that names no root shows and the state
// a list of stacks leaves the view in, which stacks are made from a Registry
// module's version, each row's label, icon and actions,
// an apply's outcome as a notice with what it offers, the provider versions
// its Run ran under an admission, and a preview as a document.
import {
  type CommandFailure,
  type JsonOf,
  type RunOutcome,
  type RunSlot,
  STACK_NO_DEPLOYMENT_WORDS,
  type StackRef,
} from '@lace-cloud/canvas/engine';
import { deploymentWords, planLineText } from '@lace-cloud/ui/format';
import { type ByReason, byReason } from '../engine/command-outcome';
import { moduleKey } from '../protocol/registry-protocol';
import type { Found } from '../roots/authoring-roots';
import { connectionWords } from '../vscode/connection-words';
import { type Offer, offersFor } from '../vscode/offers';
import { nameWithSlug, rowDescription } from '../vscode/slug-beside';
import { moduleRelease } from './stack-from-version';
import { ownerWords } from './stack-owner';

export type Stack = JsonOf<'stack list'>['items'][number];
export type Run = JsonOf<'run list'>['items'][number];

// The view's state; each but `stacks` is a welcome, with the one action
// that gets past it where there is one.
export type StacksState =
  | 'noFolder'
  | 'noModule'
  | 'severalModules'
  | 'signedOut'
  | 'noOrganization'
  | 'noStack'
  | 'failed'
  | 'stacks';

// The state a refused `stack list` leaves the view in, by the failure's
// reason. No team selected refuses nothing: the list spans the organization.
const REFUSALS: ByReason<StacksState> = {
  unauthenticated: 'signedOut',
  no_organization: 'noOrganization',
};

export function refusedState(failure: CommandFailure | undefined): StacksState {
  return (failure && byReason(REFUSALS, failure.reason)) ?? 'failed';
}

type Rootless = Exclude<Found, { kind: 'root' }>;

// The state of a view that names no root, by the reason finding one gave.
const ROOTLESS: Readonly<Record<Rootless['kind'], StacksState>> = {
  noFolder: 'noFolder',
  noModule: 'noModule',
  several: 'severalModules',
};

export function rootlessState(found: Rootless): StacksState {
  return ROOTLESS[found.kind];
}

// The stack a run names: its id, its slug and who plans it (`plannedBy`), which
// decides where its plan reads its tree (a runner plans a stack made from a
// Registry module's version, so Preview, Apply and Destroy run it with no
// root, a runner planning it from that version).
export const stackRef = ({ id, slug, plannedBy }: Stack): StackRef => ({ id, slug, plannedBy });

export type RowLook = {
  label: string;
  description: string;
  tooltip: string;
  icon: string;
  contextValue: string;
};

// Whether two looks draw the same row: every field the same.
export function sameLook(a: RowLook, b: RowLook | undefined): boolean {
  return b !== undefined && (Object.keys(a) as (keyof RowLook)[]).every((key) => a[key] === b[key]);
}

// A stack's source that is one published version of a Registry module: the version in terraform
// form (`version`, `1.2.0`) and as the Registry writes it (`registryVersion`, `v1.2.0`).
export type ModuleVersion = Extract<NonNullable<Stack['source']>, { kind: 'module_version' }>;

// Whether a stack is made from one published version of a Registry module: a runner plans that
// version, and the stack is deployed from no directory, so `stack list --source` never lists it.
export const fromModuleVersion = (stack: Stack): stack is Stack & { source: ModuleVersion } =>
  stack.source?.kind === 'module_version';

// One published version of a Registry module as a row, an input and a tooltip name it: the
// module's address and the version as the Registry writes it, as the Registry view and `lace
// stack describe` say it (`acme/network/aws v1.2.0`).
export const releaseWords = (source: ModuleVersion): string =>
  `${moduleKey(source)} ${source.registryVersion}`;

// What a stack is bound to, as its tooltip says it: a directory of a git repository, one release of
// a Registry module as `--source-module` names it (`moduleRelease`), or none.
const sourceLine = (source: Stack['source']): string =>
  source === null
    ? 'none'
    : source.kind === 'git'
      ? `${source.repoUrl}${source.path ? ` ${source.path}` : ''}`
      : moduleRelease({
          author: source.author,
          name: source.name,
          system: source.system,
          version: source.registryVersion,
        });

// What a stack's row or pick says beside its name: its slug where it differs, the deployment it
// lies in (`ownerWords`, as Lace's stack label names it: "<stack> · <team> (<environment>)"),
// whether it is the stack picked for its module, the module release a stack made from one is of,
// where its connection reaches in the clouds' own words (`connectionWords`), then the `more` a row
// adds.
export const stackDescription = (stack: Stack, picked: boolean, more: string[] = []): string =>
  rowDescription(stack, [
    ownerWords(stack),
    ...(picked ? ['picked for this module'] : []),
    ...(fromModuleVersion(stack) ? [releaseWords(stack.source)] : []),
    ...(stack.connection === null ? [] : [connectionWords(stack.connection)]),
    ...more,
  ]);

// A stack's connection, as its tooltip says it: the connection's name and where it reaches; the
// connection's id where the stack's document names no connection.
const connectionLine = ({ connection, connectionId }: Stack): string =>
  connection === null ? connectionId : `${connection.name} (${connectionWords(connection)})`;

// Who a stack shares outputs with, one line a standing share, as `lace stack describe` lists
// them under Shared with: the deployment by its team's slug and its environment
// (`deploymentWords`), the outputs it may read and since when.
const sharedLines = ({ sharedWith }: Stack): string[] =>
  sharedWith.map(
    ({ deployment, outputs, since }) =>
      `Shared with team ${deploymentWords(deployment.teamSlug, deployment.environment)}: ${outputs.join(', ')}, since ${since}`,
  );

// Where a stack lies, as `lace stack describe` prints its Team and Environment lines: its
// deployment's team by its slug, or, for an administration stack, the API's words in the team's
// place; then the environment, where it lies in one.
const placeLines = ({ teamSlug, environment }: Stack): string[] => [
  `Team: ${teamSlug ?? STACK_NO_DEPLOYMENT_WORDS}`,
  ...(environment === null ? [] : [`Environment: ${environment}`]),
];

// A stack row: its name, and its slug where it differs, the deployment it lies in, whether it is
// the stack picked for its module, the module release it is made from, where its connection
// reaches, its last drift scan, and an apply of it under way (`stackDescription`). Its tooltip
// says the stack, where it lies, its source, its connection, its last apply and drift scan, and
// who it shares outputs with, where it shares any.
export function stackLook(stack: Stack, picked: boolean, run: RunSlot): RowLook {
  const applying =
    run !== null && run.outcome.kind === 'running' ? run.stages.at(-1)?.name : undefined;
  const drift =
    stack.lastDriftStatus === null
      ? []
      : [
          `drift ${stack.lastDriftStatus.toLowerCase()}${stack.lastDriftCount > 0 ? ` (${stack.lastDriftCount})` : ''}`,
        ];
  return {
    label: stack.name,
    description: stackDescription(stack, picked, [
      ...drift,
      ...(applying === undefined ? [] : [`applying: ${applying}`]),
    ]),
    tooltip: [
      `Stack: ${nameWithSlug(stack)}`,
      ...placeLines(stack),
      `Source: ${sourceLine(stack.source)}`,
      `Connection: ${connectionLine(stack)}`,
      `Last applied: ${stack.lastApply?.completedAt ?? 'never'}`,
      `Last drift scan: ${stack.lastDriftScanAt ?? 'never'}`,
      ...sharedLines(stack),
    ].join('\n'),
    icon: applying !== undefined ? 'sync~spin' : picked ? 'layers-active' : 'layers',
    contextValue: 'laceStack',
  };
}

const STATUS_ICONS: Readonly<Record<string, string>> = {
  plan_succeeded: 'check',
  plan_failed: 'error',
  policy_eval: 'sync~spin',
  policy_blocked: 'error',
  auto_apply: 'sync~spin',
  awaiting_approval: 'question',
  approved: 'check',
  applying: 'sync~spin',
  apply_succeeded: 'pass-filled',
  apply_failed: 'error',
  cancelled: 'circle-slash',
  rejected: 'error',
};

// A Run's plan as the Plan line writes it (`planLineText`: `1 to import +3 ~1
// −1`, `no changes`), as `lace run get` prints it, once the Run is planned;
// its totals are null until then, and a Run not yet planned has none.
function planLine({
  planResourceImport,
  planResourceAdd,
  planResourceChange,
  planResourceDestroy,
}: Run): string[] {
  return planResourceAdd === null || planResourceChange === null || planResourceDestroy === null
    ? []
    : [
        planLineText({
          resourceImport: planResourceImport,
          resourceAdd: planResourceAdd,
          resourceChange: planResourceChange,
          resourceDestroy: planResourceDestroy,
        }),
      ];
}

// The label of the message a Run records, as `lace run get` labels it: a
// note where the Run was cancelled, whose message says why it ended or what
// its cancel may have left behind; an error anywhere else, where it says why
// the Run failed.
const messageLabel = ({ status }: Run): string => (status === 'cancelled' ? 'Note' : 'Error');

// A run row: its kind in words and its id, its status in the words of its
// kind, each as `run list` prints them (`kindWords`: "destroy Run";
// `statusWords`: "auto-destroying" for a destroy's `auto_apply`), never a
// code, its plan's Plan line once it is planned (`planLine`), and the message
// it records under its label (`messageLabel`); its icon is read from the
// status code. Its actions follow its `contextValue`, a list of tokens:
// `ended` once its document says when it completed (`completedAt`, set when a
// run of any kind reaches its end), else `running`; `portal` when the CLI
// gave it its page.
export function runLook(run: Run): RowLook {
  return {
    label: `${run.kindWords} · ${run.id.slice(0, 12)}`,
    description: [run.statusWords, ...planLine(run)].join(' · '),
    tooltip: [
      `Run: ${run.id}`,
      `Kind: ${run.kindWords}`,
      `Status: ${run.statusWords}`,
      ...planLine(run).map((line) => `Plan: ${line}`),
      `Started: ${run.startedAt ?? 'not yet'}`,
      ...(run.completedAt ? [`Completed: ${run.completedAt}`] : []),
      ...(run.errorMessage ? [`${messageLabel(run)}: ${run.errorMessage}`] : []),
    ].join('\n'),
    icon: STATUS_ICONS[run.status] ?? 'circle-outline',
    contextValue: [
      'laceRun',
      run.completedAt === null ? 'running' : 'ended',
      ...(run.url === undefined ? [] : ['portal']),
    ].join(' '),
  };
}

// `failure` is the failure document an apply that failed or was blocked
// ended on, when the CLI wrote one: the package actions that answer it are
// offered beside `offers`.
export type Notice = {
  level: 'info' | 'warn' | 'error';
  text: string;
  offers: readonly Offer[];
  failure?: CommandFailure;
};

type ChangeRequest = Extract<RunOutcome, { kind: 'awaiting-approval' }>['changeRequest'];
type ChangeRecord = ChangeRequest['records'][number];

// The page of a record its system has opened, when the record carries one,
// offered by the record's own name: its system in words (`systemWords`, the
// CLI's) and its reference.
function recordPage({ systemWords, externalRef, externalUrl }: ChangeRecord): Offer[] {
  return externalRef === null || externalUrl === null
    ? []
    : [{ kind: 'openRecord', record: `${systemWords} ${externalRef}`, url: externalUrl }];
}

// What an apply held for approval says, from the change request its gate
// event carries: the change request it waits on and its state, each
// requirement with its state and its decider, and each record a
// change-management system keeps of it. The words and lines are the CLI's,
// carried beside each code (`stateWords`, `shownStateWords`, `deciderWords`,
// a record's `line`) as `lace stack apply` prints them, never a state's code.
// It offers the held Run's page in the portal, where a requirement is
// decided, when the CLI named it, and the page of each record that has one.
function awaitingNotice(
  slug: string,
  { id, stateWords, requirements, records }: ChangeRequest,
  runUrl: string | undefined,
): Notice {
  const runPage: Offer[] = runUrl === undefined ? [] : [{ kind: 'openPortal', url: runUrl }];
  return {
    level: 'info',
    text: [
      `The change to ${slug} awaits approval: change request ${id}, ${stateWords}.`,
      ...requirements.map(
        (requirement) =>
          `Requirement ${requirement.id}: ${requirement.shownStateWords}, ${requirement.deciderWords}.`,
      ),
      ...records.map(({ line }) => `Record ${line}.`),
    ].join(' '),
    offers: [...runPage, ...records.flatMap(recordPage)],
  };
}

// A run slot that settled: its outcome, and the Run its result named.
export type SettledRun = Pick<NonNullable<RunSlot>, 'run'> & {
  outcome: Exclude<RunOutcome, { kind: 'running' }>;
};

// What an apply that settled says, and what it offers: the ways out a
// failure's reason names, with the failure the package's actions answer,
// and, for a Run held for approval, the Run's page and the records of the
// change request it waits on.
export function outcomeNotice(slug: string, { outcome, run }: SettledRun): Notice {
  switch (outcome.kind) {
    case 'succeeded':
      return { level: 'info', text: `Applied ${slug}.`, offers: [] };
    case 'awaiting-approval':
      return awaitingNotice(slug, outcome.changeRequest, run?.url);
    case 'blocked':
    case 'failed':
      return {
        level: outcome.kind === 'blocked' ? 'warn' : 'error',
        text: outcome.message.trim(),
        offers: offersFor(outcome.failure),
        ...(outcome.failure === undefined ? {} : { failure: outcome.failure }),
      };
    case 'cancelled':
      return { level: 'info', text: `Cancelled the apply of ${slug}.`, offers: [] };
    case 'detached':
      return outcome.submitted
        ? {
            level: 'warn',
            text: `Stopped following the apply of ${slug}; the run goes on.`,
            offers: [],
          }
        : {
            level: 'warn',
            text: `The apply of ${slug} stopped before it was sent; nothing ran.`,
            offers: [],
          };
  }
}

// The provider versions a settled apply's Run ran under an organization's
// admission, one line each as `lace run get` prints them: the admitter by
// name, else by id, else by kind. A Run its result never named ran none.
export function admittedLines({ run }: Pick<SettledRun, 'run'>): string[] {
  return (run?.providers ?? []).flatMap(({ address, version, admission }) => {
    if (admission === undefined) return [];
    const { name, id, kind } = admission.admittedBy;
    return [
      `Admitted:   ${address} ${version} (admitted by ${name ?? id ?? kind}, ${admission.admittedAt})`,
    ];
  });
}

type Preview = JsonOf<'stack preview'>;

// A preview as a read-only document: its title, then each part as `lace
// stack preview` prints it and `-o json` carries it (`human`): the plan, as
// terraform shows it on this machine, which ends with terraform's own summary
// of it, or a Runner's plan as its Plan line; the gate's resolution; the
// Advisories; and who planned it.
export function previewText({
  stack,
  treeHash,
  plan,
  resolution,
  advisories,
  plannedBy,
}: Preview): string {
  return [
    `Preview of ${stack.slug} (tree ${treeHash})`,
    '',
    plan.human,
    '',
    resolution.human,
    '',
    advisories.human,
    '',
    plannedBy.human,
    '',
  ].join('\n');
}
