// What the window offers beside a notice. Beside a failed command's: one
// action per way out the failure's reason names, read from the failure
// document and never from the message; a reason with no way out the host
// can take offers nothing, and the message says what happened. A notice of
// a run offers, after those, each package action that answers the failure
// (`FailureAnswer`, which the runner host binds to the failed run); the one
// chosen runs as every run a trigger starts does, under a progress
// notification until it ends (`runUnderProgress`). `runNotice` draws both
// notices of a run that offer them: each notice of the window's runner
// (`offeringPresenter`), and the notice the Stacks tree's apply settles
// with. Beside an apply held for approval: the held Run's page in the
// portal, and the page of each record a change-management system keeps of
// its change request, where the record carries one.
//
// Validate acts on a root: a notice that names the root the failure is
// about offers Validate on that root, the palette's Validate. A notice of
// the window's runner names the root its run's `RunCtx` names, when that
// root is under a workspace folder.
//
// Lock providers acts on a root too: a notice that names its root and is
// about no run offers it on that root, the palette's Lock Providers. That is
// a canvas page's notice, whose Validate names the refusal a Run of the tree
// meets (`no_lockfile`); a notice of a run offers the package's own Lock
// providers, which answers the same refusal.
import { type CommandFailure, LOCK_LABEL, type PresenterPort } from '@lace-cloud/canvas/engine';
import type * as vscode from 'vscode';
import { type ByReason, byReason } from '../engine/command-outcome';
import type { FailureAnswer, RunnerHost, RunnerPresenter } from '../engine/runner-host';
import { type AuthoringRoot, type RootSources, rootOfRun } from '../roots/authoring-roots';
import { type RunProgressApi, runUnderProgress } from './run-progress';

export type Offer =
  | { kind: 'signIn' }
  | { kind: 'selectOrganization' }
  | { kind: 'selectTeam' }
  | { kind: 'validate' }
  | { kind: 'lock' }
  // A page in the portal: where the missing thing is made, as the failure
  // carries it, or the held Run's, where its requirements are decided.
  | { kind: 'openPortal'; url: string }
  // The page a missing tool installs from, as the failure carries it.
  | { kind: 'install'; url: string }
  // The page of a change request's record in the change-management system
  // that keeps it; `record` names it as the system does, by kind and
  // reference.
  | { kind: 'openRecord'; record: string; url: string };

type OfferKind = Offer['kind'];
// The offers a failure's reason names.
type WayOut = Exclude<OfferKind, 'openRecord'>;

// Each reason with its ways out. `unauthenticated` is a command that needs
// credentials and has none; `source_refused` Terraform a command cannot
// represent as written, which the developer fixes and validates again;
// `tool_missing` a command that runs a tool the developer installs and the
// machine lacks (terraform-docs, for Generate Docs), named with the page it
// installs from; Lace does not install it. `no_lockfile` a root that keeps
// no lockfile, which a Run of it is refused for and Lock providers writes.
// `not_git_repository` names no way out the host takes: the message says to
// run `git init`.
const OFFERS: ByReason<readonly WayOut[]> = {
  unauthenticated: ['signIn'],
  no_organization: ['selectOrganization'],
  no_team: ['selectTeam', 'openPortal'],
  no_certification: ['validate'],
  stale_certification: ['validate'],
  source_refused: ['validate'],
  tool_missing: ['install'],
  no_lockfile: ['lock'],
};

export const OFFER_LABELS: Readonly<Record<WayOut, string>> = {
  signIn: 'Sign In',
  selectOrganization: 'Select Organization',
  selectTeam: 'Select Team',
  validate: 'Validate',
  lock: LOCK_LABEL,
  openPortal: 'Open Portal',
  install: 'Install',
};

// An offer's button: its kind's label, or for a record, the record it opens.
function offerLabel(offer: Offer): string {
  return offer.kind === 'openRecord' ? `Open ${offer.record}` : OFFER_LABELS[offer.kind];
}

export function offersFor(failure: CommandFailure | undefined): Offer[] {
  if (!failure) return [];
  return (byReason(OFFERS, failure.reason) ?? []).flatMap((kind): Offer[] => {
    if (kind !== 'openPortal' && kind !== 'install') return [{ kind }];
    return failure.url === undefined ? [] : [{ kind, url: failure.url }];
  });
}

type OfferAction<K extends OfferKind> = (offer: Extract<Offer, { kind: K }>) => unknown;

// The window's actions for each way out, Validate and Lock providers only
// where a notice names its root.
type OnRoot = 'validate' | 'lock';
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
