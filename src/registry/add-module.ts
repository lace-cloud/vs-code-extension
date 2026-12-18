// Lace: Add Module to Canvas: a quick pick over the module axis of the
// registry, on screen while the registry is read (`vscode/pick.ts`), then
// the same placement the sidebar's "+" runs. A registry that cannot be read
// closes the pick and says why, with the ways out its reason names; one
// with no module closes it and offers the publishing guide the list
// carries, on a notice that runs its button and says a guide that cannot be
// opened.
import type * as vscode from 'vscode';
import { failureOf, failureText } from '../engine/command-outcome';
import {
  moduleKey,
  moduleLabel,
  placement,
  type RegistryRow,
  versionTitle,
} from '../protocol/registry-protocol';
import { notice, type OfferActions, offersFor } from '../vscode/offers';
import { pickFrom } from '../vscode/pick';
import type { Place } from './place-module';
import type { RegistryReads } from './registry-reads';

export const ADD_MODULE = 'lace.addModuleToCanvas';

export type AddModuleApi = {
  window: Pick<
    typeof vscode.window,
    'createQuickPick' | 'showErrorMessage' | 'showWarningMessage' | 'showInformationMessage'
  >;
  env: Pick<typeof vscode.env, 'openExternal'>;
  Uri: Pick<typeof vscode.Uri, 'parse'>;
};

const PUBLISHING_GUIDE = 'How to publish a module';

export function addModuleToCanvas(options: {
  api: AddModuleApi;
  reads: Pick<RegistryReads, 'list'>;
  place: Place;
  // What a notice of this command offers: the ways out of a registry that
  // cannot be read.
  offers: OfferActions;
  report: (what: string, error: unknown) => void;
}): () => Promise<void> {
  const { api, reads, place, offers, report } = options;
  return async () => {
    const listed = reads.list();
    let picked: (vscode.QuickPickItem & { row: RegistryRow }) | undefined;
    try {
      picked = await pickFrom<vscode.QuickPickItem & { row: RegistryRow }>(
        api.window,
        listed.then(({ items, publishingGuideUrl }) => ({
          items: items.map((row: RegistryRow) => ({
            label: moduleLabel(row),
            description: `${moduleKey(row)} ${versionTitle(row.version, row.status)}`,
            detail: row.description,
            row,
          })),
          none: () => {
            const guide = {
              title: PUBLISHING_GUIDE,
              run: () => api.env.openExternal(api.Uri.parse(publishingGuideUrl)),
            };
            void notice(api, offers, 'info', 'No modules are published yet.', [], [guide]);
          },
        })),
        { placeholder: 'Which module?', matchOnDescription: true, matchOnDetail: true },
      );
    } catch (error) {
      report('reading the Lace registry', error);
      await notice(api, offers, 'error', failureText(error), offersFor(failureOf(error)));
      return;
    }
    if (!picked) return;
    await place(...placement(picked.row, picked.row.version, undefined));
  };
}
