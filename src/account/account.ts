// The account, as the window sees it: signing in and out, and the
// organization, team and environment scoped commands run in, each run as the
// CLI's own command through the engine from the developer's home directory.
// Nothing of it is kept here but the last read to compare the next with; a
// change is announced so the views that read the account read again.
//
// A terminal or another window can change the account too: `lace login`,
// `lace logout`, `lace org use`, `lace environment use`. So the account is
// read again each time the window regains focus (a terminal outside it),
// each time a `lace` command line ends in one of its integrated terminals,
// which changes no focus (`onDidEndLaceCommand`), and each time a view's own
// refresh asks (`refreshWith`), and a read that differs from the last one is
// announced: who is signed in (`whoami`'s document: a person's user, or none
// for a machine credential; else the reason it gives for no one), the
// organization, the team and the environment.
import type { CommandsPort } from '@lace-cloud/canvas/engine';
import type * as vscode from 'vscode';
import { commandOutcome, failureOf, failureText } from '../engine/command-outcome';
import type { CommandsMapping } from '../engine/commands-mapping';
import { registerCommands } from '../vscode/commands';
import { onDidEndLaceCommand } from '../vscode/lace-command-lines';
import { notice, type OfferActions, offersFor } from '../vscode/offers';
import {
  currentSelection,
  type Noun,
  type ScopeApi,
  selectEnvironment,
  selectionStatus,
  selectOrganization,
  selectTeam,
  teamEnvironments,
} from './scope';
import { type SignInApi, signIn, signOut } from './sign-in';

export const SIGN_IN = 'lace.signIn';
export const SIGN_OUT = 'lace.signOut';
export const SELECT_ORGANIZATION = 'lace.selectOrganization';
export const SELECT_TEAM = 'lace.selectTeam';
export const SELECT_ENVIRONMENT = 'lace.selectEnvironment';

// The command a click on the status bar runs, by what it selects.
const SELECTING: Readonly<Record<Noun, string>> = {
  organization: SELECT_ORGANIZATION,
  team: SELECT_TEAM,
  environment: SELECT_ENVIRONMENT,
};

export type Account = {
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  selectOrganization: () => Promise<void>;
  selectTeam: () => Promise<void>;
  selectEnvironment: () => Promise<void>;
  // `listener` is called after each sign-in, sign-out or saved selection
  // this window makes, and when a read finds the account changed outside it.
  onDidChange: (listener: () => void) => () => void;
  // Reads the account first: a change it finds is announced and the views redraw
  // on it; `refresh` runs only when it found none or failed.
  refreshWith: (refresh: () => Promise<void>) => Promise<void>;
  dispose: () => void;
};

export type AccountApi = SignInApi &
  ScopeApi & {
    window: Pick<typeof vscode.window, 'onDidChangeWindowState' | 'onDidEndTerminalShellExecution'>;
  };

// The account as the CLI reads it, as one value two reads are compared by.
async function accountRead(commands: CommandsPort): Promise<string> {
  const [who, selection] = await Promise.all([
    commandOutcome(commands, 'whoami', {}),
    currentSelection(commands),
  ]);
  const signedIn = who.kind === 'result' ? who.document : who.failure.reason;
  return JSON.stringify({ signedIn, ...selection });
}

export function createAccount(
  commands: CommandsMapping,
  api: AccountApi,
  report: (what: string, error: unknown) => void,
): Account {
  const listeners = new Set<() => void>();
  const failed = (error: unknown) => report('reading the Lace account', error);
  const changed = () => {
    for (const listener of [...listeners]) listener();
  };

  // The account as last read, and each read's turn: a read is kept only while
  // no later one started. A failed read leaves `UNREAD`: the next is announced.
  const UNREAD = Symbol('a read that failed');
  let last: string | typeof UNREAD | undefined;
  let reading = 0;
  // Reads the account and keeps it; resolves whether it differs from the
  // read kept before it, when there was one.
  async function read(): Promise<boolean> {
    const turn = ++reading;
    let now: string;
    try {
      now = await accountRead(await commands.anywhere());
    } catch (error) {
      if (turn === reading) last = UNREAD;
      throw error;
    }
    if (turn !== reading) return false;
    const differs = last !== undefined && now !== last;
    last = now;
    return differs;
  }
  // The account may have changed outside this window: resolves whether a
  // change was announced; a read that failed is reported and announces none.
  const readAgain = () =>
    read().then(
      (differs) => {
        if (differs) changed();
        return differs;
      },
      (error) => {
        failed(error);
        return false;
      },
    );
  // A change this window made: announced, then read as it is now, the read
  // the next one is compared with.
  const madeHere = () => {
    changed();
    void read().catch(failed);
  };

  void read().catch(failed);
  const focus = api.window.onDidChangeWindowState((state) => {
    if (state.focused) void readAgain();
  });
  const terminal = onDidEndLaceCommand(api.window, () => void readAgain());

  return {
    async signIn() {
      if (await signIn(await commands.anywhere(), api)) madeHere();
    },
    async signOut() {
      await signOut(await commands.anywhere(), api);
      madeHere();
    },
    async selectOrganization() {
      if (await selectOrganization(await commands.anywhere(), api)) madeHere();
    },
    async selectTeam() {
      if (await selectTeam(await commands.anywhere(), api)) madeHere();
    },
    async selectEnvironment() {
      if (await selectEnvironment(await commands.anywhere(), api)) madeHere();
    },
    onDidChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async refreshWith(refresh) {
      if (!(await readAgain())) await refresh();
    },
    dispose() {
      focus.dispose();
      terminal.dispose();
    },
  };
}

// `act` as a command or an offer runs it: a failure of it, a read or a write
// of the flow (`CommandFailedError`), is said with the ways out its reason
// names, among those `offers` answers when the failure is said, and never
// rejects to a caller that would only log it.
export function sayingFailure(
  api: Parameters<typeof notice>[0],
  offers: () => OfferActions,
  act: () => Promise<void>,
): () => Promise<void> {
  return async () => {
    try {
      await act();
    } catch (error) {
      await notice(api, offers(), 'error', failureText(error), offersFor(failureOf(error)));
    }
  };
}

type ControlsApi = Parameters<typeof registerCommands>[0] & {
  window: Pick<
    typeof vscode.window,
    'createStatusBarItem' | 'showErrorMessage' | 'showWarningMessage' | 'showInformationMessage'
  >;
};

// The account's palette commands, and the status bar item showing the
// selection: read when the feature starts and at each change of the
// account, made in this window or found outside it, with the environments of
// the selected team's deployments, so it can say when an environment is
// still to be chosen. Only the newest read draws it. Its click is Select
// Team, whose pick goes on to the environment where one is needed; Select
// Environment while the team's deployments are in more than one environment
// and none is selected; or Select Organization while no organization is
// selected. A command that fails says why with the ways out its failure
// names: Sign In for a command that needs credentials, Select Organization
// for a team pick with none selected.
export function accountControls(
  api: ControlsApi,
  account: Account,
  commands: CommandsMapping,
  offers: OfferActions,
  report: (what: string, error: unknown) => void,
): vscode.Disposable {
  const status = api.window.createStatusBarItem();
  // Each read's turn: a read draws the item only while no later one started.
  let reading = 0;
  const refresh = async () => {
    const turn = ++reading;
    try {
      const at = await commands.anywhere();
      const selection = await currentSelection(at);
      const environments = await teamEnvironments(at, selection.team);
      if (turn !== reading) return;
      const { text, tooltip, selects } = selectionStatus(selection, environments);
      status.text = text;
      status.tooltip = tooltip;
      status.command = SELECTING[selects];
      status.show();
    } catch (error) {
      if (turn !== reading) return;
      status.hide();
      report('reading the Lace organization, team and environment', error);
    }
  };
  void refresh();
  const offChange = account.onDidChange(() => void refresh());
  const offering = (act: () => Promise<void>) => sayingFailure(api, () => offers, act);
  const registered = registerCommands(api, {
    [SIGN_IN]: () => account.signIn(),
    [SIGN_OUT]: offering(() => account.signOut()),
    [SELECT_ORGANIZATION]: offering(() => account.selectOrganization()),
    [SELECT_TEAM]: offering(() => account.selectTeam()),
    [SELECT_ENVIRONMENT]: offering(() => account.selectEnvironment()),
  });
  return {
    dispose() {
      offChange();
      status.dispose();
      for (const command of registered) command.dispose();
    },
  };
}
