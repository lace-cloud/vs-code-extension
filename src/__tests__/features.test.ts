// The window's offers reach everything that shows a notice. `windowHost`
// builds them once, over the window's account, and every owner and feature
// whose notices offer is handed that one object: a notice's button then does
// the same thing wherever the notice is shown.
import { describe, expect, test, vi } from 'vitest';
import { accountControls, createAccount } from '../account/account';
import { createCanvasPanels } from '../canvas/canvas-panels';
import { authoringCommands } from '../commands/authoring-commands';
import { FEATURES, windowHost } from '../features';
import { addModuleToCanvas } from '../registry/add-module';
import { stackFromVersion } from '../stacks/stack-from-version';
import { stackPick } from '../stacks/stack-pick';
import { stacksTree } from '../stacks/stacks-tree';
import { formAnswerer } from '../vscode/form-answerer';
import { offeringPresenter } from '../vscode/offers';
import { recordingWindow } from './window-base';

const { recorded } = vi.hoisted(() => ({
  // A module as it is, with each function `names` names recording its calls.
  recorded: async (original: () => Promise<unknown>, ...names: string[]) => {
    const actual = (await original()) as Record<string, (...args: never[]) => unknown>;
    return {
      ...actual,
      ...Object.fromEntries(names.map((name) => [name, vi.fn(actual[name])])),
    };
  },
}));

vi.mock('../account/account', (original) => recorded(original, 'accountControls', 'createAccount'));
vi.mock('../canvas/canvas-panels', (original) => recorded(original, 'createCanvasPanels'));
vi.mock('../commands/authoring-commands', (original) => recorded(original, 'authoringCommands'));
vi.mock('../registry/add-module', (original) => recorded(original, 'addModuleToCanvas'));
vi.mock('../stacks/stack-from-version', (original) => recorded(original, 'stackFromVersion'));
vi.mock('../stacks/stack-pick', (original) => recorded(original, 'stackPick'));
vi.mock('../stacks/stacks-tree', (original) => recorded(original, 'stacksTree'));
vi.mock('../vscode/form-answerer', (original) => recorded(original, 'formAnswerer'));
vi.mock('../vscode/offers', (original) => recorded(original, 'offeringPresenter'));

describe("the window's offers", () => {
  // Catches an owner or a feature built over offers of its own, or over
  // none: a notice of it whose button does nothing, or something else than
  // the same button does on another notice.
  test('are one object, handed to every owner and feature whose notices offer', () => {
    const { base } = recordingWindow();
    const host = windowHost(base);
    const features = FEATURES.map((feature) => feature(host));

    const handed: Record<string, unknown> = {
      "the account's own notices": vi.mocked(createAccount).mock.calls[0][3](),
      "the account's commands": vi.mocked(accountControls).mock.calls[0][3],
      "a canvas page's notices": vi.mocked(createCanvasPanels).mock.calls[0][0].offers,
      "the runner's notices": vi.mocked(offeringPresenter).mock.calls[0][0].actions,
      "the prompts of a run's form": vi.mocked(formAnswerer).mock.calls[0][0].offers,
      'the module commands': vi.mocked(authoringCommands).mock.calls[0][0].offers,
      'the stack pick': vi.mocked(stackPick).mock.calls[0][0].offers,
      'Create Stack on a version': vi.mocked(stackFromVersion).mock.calls[0][3],
      'Add Module to Canvas': vi.mocked(addModuleToCanvas).mock.calls[0][0].offers,
      'the Stacks tree': vi.mocked(stacksTree).mock.calls[0][0].offers,
    };
    for (const [consumer, offers] of Object.entries(handed)) {
      expect(offers, consumer).toBe(host.offers);
    }
    for (const feature of features) feature.dispose();
  });

  test('open the page an offer names', async () => {
    const { base } = recordingWindow();
    const { offers } = windowHost(base);
    await offers.openPortal({ kind: 'openPortal', url: 'https://portal/runs/run_1' });
    expect(base.api.env.openExternal).toHaveBeenCalledWith({ url: 'https://portal/runs/run_1' });
  });
});
