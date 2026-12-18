import { describe, expect, test, vi } from 'vitest';
import { fakeCommands, refused, type Script } from '../../engine/__tests__/fake-commands';
import { GUIDE, list, row } from '../../protocol/__tests__/registry-fixtures';
import { type Button, clicked, titleOf } from '../../vscode/__tests__/fake-messages';
import { fakeQuickPicks } from '../../vscode/__tests__/fake-quick-pick';
import type { OfferActions } from '../../vscode/offers';
import { type AddModuleApi, addModuleToCanvas } from '../add-module';
import { registryReads } from '../registry-reads';

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

type Item = { label: string; description: string; row: { name: string } };

function setup(
  answer: Script,
  picked?: (items: readonly Item[]) => Item | undefined,
  button?: string,
) {
  const commands = fakeCommands({ 'registry list': answer });
  const quickPicks = fakeQuickPicks<Item>((items) => picked?.(items));
  const messages: { level: string; text: string; buttons: string[] }[] = [];
  const message = (level: string) =>
    vi.fn(async (text: string, ...buttons: Button[]) => {
      messages.push({ level, text, buttons: buttons.map(titleOf) });
      return clicked(buttons, button);
    });
  const api = {
    window: {
      createQuickPick: quickPicks.createQuickPick,
      showErrorMessage: message('error'),
      showWarningMessage: message('warn'),
      showInformationMessage: message('info'),
    },
    env: { openExternal: vi.fn(async () => true) },
    Uri: { parse: (value: string) => ({ parsed: value }) },
  };
  const offers: OfferActions = {
    signIn: vi.fn(),
    selectOrganization: vi.fn(),
    selectTeam: vi.fn(),
    openPortal: vi.fn(),
    install: vi.fn(),
    openRecord: vi.fn(),
  };
  const place = vi.fn(async () => {});
  const report = vi.fn();
  const run = addModuleToCanvas({
    api: api as unknown as AddModuleApi,
    reads: registryReads(commands.commands),
    place,
    offers,
    report,
  });
  return { run, api, place, offers, messages, commands, report, picks: quickPicks.picks };
}

describe('Lace: Add Module to Canvas', () => {
  test('picks among the modules, matching on key and description, and places the one picked at its version', async () => {
    const db = row({ name: 'db', displayName: 'ACME DB', version: '1.4.0' });
    const { run, place, picks } = setup({ documents: [list([row(), db])] }, (items) => items[1]);
    await run();
    expect(picks[0]).toMatchObject({
      placeholder: 'Which module?',
      matchOnDescription: true,
      matchOnDetail: true,
    });
    expect(picks[0].items).toHaveLength(2);
    expect(place).toHaveBeenCalledWith(
      { author: 'acme', name: 'db', system: 'aws', version: '1.4.0' },
      'published',
      undefined,
    );
  });

  test('describes each module by its key and its version, and a deprecated version says so', async () => {
    const old = row({
      name: 'db',
      displayName: 'ACME DB',
      version: 'v1.0.0',
      status: 'deprecated',
    });
    const { run, place, picks } = setup({ documents: [list([row(), old])] }, (items) => items[1]);
    await run();
    expect(picks[0].items.map((item) => item.description)).toEqual([
      'acme/vpc/aws v2.0.0',
      'acme/db/aws v1.0.0 (Deprecated)',
    ]);
    expect(place).toHaveBeenCalledWith(
      { author: 'acme', name: 'db', system: 'aws', version: 'v1.0.0' },
      'deprecated',
      undefined,
    );
  });

  test('the pick is on screen, busy, while the registry is read', async () => {
    const { run, place, picks, commands } = setup({ held: true }, (items) => items[0]);
    const adding = run();
    await settled();
    expect(picks).toHaveLength(1);
    expect(picks[0]).toMatchObject({ visible: true, shownBusy: true, busy: true, items: [] });

    commands.held[0].finish([list([row()])]);
    await adding;
    expect(place).toHaveBeenCalledWith(
      { author: 'acme', name: 'vpc', system: 'aws', version: 'v2.0.0' },
      'published',
      undefined,
    );
  });

  test('a registry that cannot be read closes the pick and says why, with the ways out its reason names', async () => {
    const { run, place, offers, messages, picks } = setup(
      refused({ reason: 'unauthenticated', message: 'Authentication required' }),
      undefined,
      'Sign In',
    );
    await run();
    expect(messages).toEqual([
      { level: 'error', text: 'Authentication required', buttons: ['Sign In'] },
    ]);
    expect(offers.signIn).toHaveBeenCalledTimes(1);
    expect(picks[0]).toMatchObject({ visible: false, items: [] });
    expect(place).not.toHaveBeenCalled();
  });

  test('a list that holds a row naming no system closes the pick, says so, and places nothing', async () => {
    const { run, place, messages, picks, report } = setup({
      documents: [list([row(), { ...row({ name: 'db' }), system: null }])],
    });
    await run();
    expect(messages).toEqual([
      {
        level: 'error',
        text: 'The registry listed acme/db with no system, and a module is named by its author, name and system.',
        buttons: [],
      },
    ]);
    expect(report).toHaveBeenCalledTimes(1);
    expect(picks[0]).toMatchObject({ visible: false, items: [] });
    expect(place).not.toHaveBeenCalled();
  });

  test('a refused list is reported once, beside its notice', async () => {
    const { run, report } = setup(
      refused({ reason: 'unspecified', message: 'the registry is down' }),
    );
    await run();
    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ message: 'the registry is down' }),
    );
  });

  test('an empty registry closes the pick and offers the guide the list carries', async () => {
    const { run, api, messages, picks } = setup(
      { documents: [list([])] },
      undefined,
      'How to publish a module',
    );
    await run();
    await settled();
    expect(picks[0]).toMatchObject({ visible: false, items: [] });
    expect(messages).toEqual([
      {
        level: 'info',
        text: 'No modules are published yet.',
        buttons: ['How to publish a module'],
      },
    ]);
    expect(api.env.openExternal).toHaveBeenCalledWith({ parsed: GUIDE });
  });

  // Catches a guide that cannot be opened with nothing shown: the click's
  // failure dropped where no one waits on the notice.
  test('a publishing guide that cannot be opened is said', async () => {
    const { run, api, messages } = setup(
      { documents: [list([])] },
      undefined,
      'How to publish a module',
    );
    api.env.openExternal.mockRejectedValueOnce(new Error('no browser is set'));
    await run();
    await settled();
    expect(messages).toEqual([
      {
        level: 'info',
        text: 'No modules are published yet.',
        buttons: ['How to publish a module'],
      },
      { level: 'error', text: 'no browser is set', buttons: [] },
    ]);
  });
});
