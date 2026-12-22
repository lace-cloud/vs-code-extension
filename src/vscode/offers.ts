// What the window offers beside a notice. Beside a failed command's: one
// action per way out the failure's reason names, and, for a failure the API
// decided, its code (`apiCode`), each read from the failure document and
// never from the message; a reason or code with no way out the host can
// take offers nothing, and the message says what happened. A notice of
// a failure about a run or a root offers, after those, each package action
// that answers the failure (`FailureAnswer`, bound to the failed run's own
// `RunCtx`, or to one naming the root); the one chosen runs as every run a
// trigger starts does, under a progress notification until it ends
// (`runUnderProgress`). `runNotice` draws every notice that offers them:
// each notice of the window's runner (`offeringPresenter`), the notice the
// Stacks tree's apply settles with, a canvas page's notice, and the
// palette's Validate of a tree a Run refuses. Beside an apply held for
// approval: the held Run's page in the portal, and the page of each record a
// change-management system keeps of its change request, where the record
// carries one. Beside a list that holds nothing yet (the deployments' cloud
// connections): the portal page that adds one, as the list names it. Beside
// a Create Stack that needs a team selected: Select Team, the team pick.
// Beside a request the API refused for the environment it named or did not
// name: Select Environment, the environment pick.
//
// Validate acts on a root: a notice that names the root the failure is
// about offers Validate on that root, the palette's Validate. A notice of
// the window's runner names the root its run's `RunCtx` names, when that
// root is under a workspace folder.
import type { CommandFailure, PresenterPort } from '@lace-cloud/canvas/engine';
import type * as vscode from 'vscode';
import { type ByReason, byReason } from '../engine/command-outcome';
import type { FailureAnswer, RunnerHost, RunnerPresenter } from '../engine/runner-host';
import { type AuthoringRoot, type RootSources, rootOfRun } from '../roots/authoring-roots';
import { type RunProgressApi, runUnderProgress } from './run-progress';

export type Offer =
  | { kind: 'signIn' }
  | { kind: 'selectOrganization' }
  // The team pick, beside a notice that says what needs a team selected.
  | { kind: 'selectTeam' }
  // The environment pick, beside a refusal of the environment a request
  // named or did not name.
  | { kind: 'selectEnvironment' }
  | { kind: 'validate' }
  // A page in the portal: where what a list lacks is added, as the list
  // names it, or the held Run's, where its requirements are decided.
  | { kind: 'openPortal'; url: string }
  // The page a missing tool installs from, as the failure carries it.
  | { kind: 'install'; url: string }
  // The page of a change request's record in the change-management system
  // that keeps it; `record` names it as the system does, by kind and
  // reference.
  | { kind: 'openRecord'; record: string; url: string };

type OfferKind = Offer['kind'];
// The offers a failure's reason or the API's code names.
type WayOut = Exclude<OfferKind, 'selectTeam' | 'openPortal' | 'openRecord'>;

// Each reason with its ways out. `unauthenticated` is a command that needs
// credentials and has none; `source_refused` Terraform a command cannot
// represent as written, which the developer fixes and validates again;
// `tool_missing` a command that runs a tool the developer installs and the
// machine lacks (terraform-docs, for Generate Docs), named with the page it
// installs from; Lace does not install it. `not_git_repository` names no
// way out the host takes: the message says to run `git init`. A reason a
// package action answers has no entry here: that action is its way out
// (`failureAnswers`).
const OFFERS: ByReason<readonly WayOut[]> = {
  unauthenticated: ['signIn'],
  no_organization: ['selectOrganization'],
  no_certification: ['validate'],
  stale_certification: ['validate'],
  source_refused: ['validate'],
  tool_missing: ['install'],
};

// The API's own codes with their ways out, read from a failure's `apiCode`,
// which a failure the API decided carries beside Lace's `unspecified`
// reason. `environment_required` refuses a request that names no
// environment for a team with deployments in more than one, and
// `environment_has_no_deployment` one that names an environment the team
// has no deployment in: each is answered by choosing the environment.
const API_OFFERS: Readonly<Record<string, readonly WayOut[]>> = {
  environment_required: ['selectEnvironment'],
  environment_has_no_deployment: ['selectEnvironment'],
};

// The ways out `failure`'s API code names; none for a failure Lace decided.
const apiWays = ({ apiCode }: CommandFailure): readonly WayOut[] =>
  apiCode !== undefined && Object.hasOwn(API_OFFERS, apiCode) ? API_OFFERS[apiCode] : [];

export const OFFER_LABELS: Readonly<Record<Exclude<OfferKind, 'openRecord'>, string>> = {
  signIn: 'Sign In',
  selectOrganization: 'Select Organization',
  selectTeam: 'Select Team',
  selectEnvironment: 'Select Environment',
  validate: 'Validate',
  openPortal: 'Open Portal',
  install: 'Install',
};

// An offer's button: its kind's label, or for a record, the record it opens.
function offerLabel(offer: Offer): string {
  return offer.kind === 'openRecord' ? `Open ${offer.record}` : OFFER_LABELS[offer.kind];
}

export function offersFor(failure: CommandFailure | undefined): Offer[] {
  if (!failure) return [];
  const ways = [...(byReason(OFFERS, failure.reason) ?? []), ...apiWays(failure)];
  return ways.flatMap((kind): Offer[] => {
    if (kind !== 'install') return [{ kind }];
    return failure.url === undefined ? [] : [{ kind, url: failure.url }];
  });
}

type OfferAction<K extends OfferKind> = (offer: Extract<Offer, { kind: K }>) => unknown;

// The window's actions for each way out, Validate only where a notice names
// its root.
type OnRoot = 'validate';
export type OfferActions = { [K in Exclude<OfferKind, OnRoot>]: OfferAction<K> } & {
  [K in OnRoot]?: OfferAction<K>;
};

type NoticeApi = {
  window: Pick<
    typeof vscode.window,
    'showErrorMessage' | 'showWarningMessage' | 'showInformationMessage'
  >;
};

// Shows a notice at `level` whose buttons are those of `offered` that
// `actions` can take, then `extra`. Every button is its own item, and VS Code
// hands back the item clicked, so one click is exactly one choice, whatever
// the buttons' titles: an offer chosen is run here, and an item of `extra`
// chosen is what the notice resolves with.
export async function notice<T extends vscode.MessageItem>(
  api: NoticeApi,
  actions: OfferActions,
  level: 'info' | 'warn' | 'error',
  text: string,
  offered: readonly Offer[],
  extra: readonly T[] = [],
): Promise<T | undefined> {
  const offers = offered
    .filter((offer) => actions[offer.kind] !== undefined)
    .map((offer) => ({ title: offerLabel(offer), offer }));
  const buttons = [...offers, ...extra];
  const clicked = await (level === 'error'
    ? api.window.showErrorMessage(text, ...buttons)
    : level === 'warn'
      ? api.window.showWarningMessage(text, ...buttons)
      : api.window.showInformationMessage(text, ...buttons));
  const offer = offers.find((button) => button === clicked)?.offer;
  if (offer) await (actions[offer.kind] as (chosen: Offer) => unknown)(offer);
  return extra.find((item) => item === clicked);
}

// Shows a notice of a run as `notice` does, with a button for each package
// action in `answers` after its offers and before `extra`; the answer clicked
// runs as every run a trigger starts does, under a progress notification
// until it ends. Resolves with the item of `extra` clicked, once an answer
// clicked has ended.
export async function runNotice<T extends vscode.MessageItem>(
  api: NoticeApi & RunProgressApi,
  runner: Pick<RunnerHost, 'run'>,
  actions: OfferActions,
  said: { level: 'info' | 'warn' | 'error'; text: string; offers: readonly Offer[] },
  answers: readonly FailureAnswer[],
  extra: readonly T[] = [],
): Promise<T | undefined> {
  const buttons = answers.map((answer) => ({ title: answer.action.label, answer }));
  const chosen = await notice(api, actions, said.level, said.text, said.offers, [
    ...buttons,
    ...extra,
  ]);
  const answer = buttons.find((button) => button === chosen)?.answer;
  if (answer) await runUnderProgress(api, runner, answer.action, answer.ctx, answer.target);
  return extra.find((item) => item === chosen);
}

export type OfferingPresenterOptions = {
  api: NoticeApi & RunProgressApi;
  actions: OfferActions;
  confirm: NonNullable<PresenterPort['confirm']>;
  // Lace: Validate Module on a root.
  validate: (root: AuthoringRoot) => Promise<void>;
  sources: Pick<RootSources, 'folders'>;
  report: (what: string, error: unknown) => void;
};

// The presenter of the window's runner: each notice with its offers,
// Validate on the root of the run it is about among them, and after them a
// button for each package action that answers its failure, the one clicked
// run; and the typed confirmation a binding asks for.
export function offeringPresenter(options: OfferingPresenterOptions): RunnerPresenter {
  const { api, actions, confirm, validate, sources, report } = options;
  return (runner) => ({
    notify: (level, text, failure) => {
      const run = runner.noticed();
      const root = run === undefined ? undefined : rootOfRun(sources.folders(), run.ctx);
      const ways = root === undefined ? actions : { ...actions, validate: () => validate(root) };
      const answers = failure === undefined || run === undefined ? [] : run.answers(failure);
      runNotice(api, runner, ways, { level, text, offers: offersFor(failure) }, answers).catch(
        (error) => report('acting on a Lace notice', error),
      );
    },
    confirm,
  });
}
