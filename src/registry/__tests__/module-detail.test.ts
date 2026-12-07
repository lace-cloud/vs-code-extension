import { describe, expect, test, vi } from 'vitest';
import { fakeCommands, refused, type Script } from '../../engine/__tests__/fake-commands';
import { settled } from '../../engine/__tests__/fake-engine';
import { described, record, row } from '../../protocol/__tests__/registry-fixtures';
import type { DetailState } from '../../protocol/registry-protocol';
import { uri } from '../../roots/__tests__/fake-uri';
import { createModuleDetailPanels } from '../module-detail';
import { registryReads } from '../registry-reads';

function fakePanel() {
  const posted: DetailState[] = [];
  let receive: (message: unknown) => void = () => {};
  let disposed = () => {};
  const panel = {
    reveal: vi.fn(),
    dispose: () => disposed(),
    onDidDispose: (listener: () => void) => {
      disposed = listener;
      return { dispose: () => {} };
    },
    webview: {
      html: '',
      cspSource: 'vscode-webview://csp',
      asWebviewUri: (u: unknown) => u,
      postMessage: async (message: { state: DetailState }) => {
        posted.push(message.state);
        return true;
      },
      onDidReceiveMessage: (listener: (m: unknown) => void) => {
        receive = listener;
        return { dispose: () => {} };
      },
    },
  };
  return { panel, posted, send: (m: unknown) => receive(m) };
}

function setup(answers: Record<string, Script>) {
  const { commands, invoked } = fakeCommands(answers);
  const made: ReturnType<typeof fakePanel>[] = [];
  const api = {
    window: {
      createWebviewPanel: vi.fn(() => {
        const one = fakePanel();
        made.push(one);
        return one.panel;
      }),
    },
    ViewColumn: { Active: -1 },
  };
  const place = vi.fn(async () => {});
  const createStack = vi.fn(async () => {});
  const report = vi.fn();
  const details = createModuleDetailPanels({
    api: api as never,
    extensionUri: uri('/ext'),
    reads: registryReads(commands),
    place,
    createStack,
    report,
  });
  return { details, made, invoked, place, createStack, api, report };
}

const VPC = row();

describe('module detail', () => {
  test('one panel per module: showing it again reveals it', () => {
    const { details, made, api } = setup({
      'registry get': { documents: [record()] },
      'registry describe': { documents: [described] },
    });
    details.show(VPC);
    details.show(row({ id: 'man_3', version: '3.0.0' }));
    expect(api.window.createWebviewPanel).toHaveBeenCalledTimes(1);
    expect(made[0].panel.reveal).toHaveBeenCalled();
  });

  test('reads the record, and describes the version the row shows', async () => {
    const { details, invoked, made } = setup({
      'registry get': { documents: [record({ readme: '# VPC' })] },
      'registry describe': { documents: [described] },
    });
    details.show(VPC);
    await settled();
    expect(invoked.map(({ path, args }) => ({ path, args }))).toEqual([
      { path: 'registry get', args: { artifact: 'module/acme/vpc/aws' } },
      { path: 'registry describe', args: { artifact: 'module/acme/vpc/aws', version: 'v2.0.0' } },
    ]);
    made[0].send({ op: 'ready' });
    const last = made[0].posted[made[0].posted.length - 1];
    expect(last.record).toMatchObject({ kind: 'loaded', value: { latest: { readme: '# VPC' } } });
    expect(last.describe).toEqual({ kind: 'loaded', value: described });
  });

  test("a refused describe is drawn by the failure's message, beside a loaded record", async () => {
    const { details, made } = setup({
      'registry get': { documents: [record()] },
      'registry describe': refused({
        reason: 'not_lace_form',
        message: 'acme/vpc 2.0.0 is not in Lace form',
      }),
    });
    details.show(VPC);
    await settled();
    const last = made[0].posted[made[0].posted.length - 1];
    expect(last.describe).toEqual({
      kind: 'failed',
      message: 'acme/vpc 2.0.0 is not in Lace form',
    });
    expect(last.record.kind).toBe('loaded');
  });

  test.each([
    ['get', 'the details could not be loaded', 'reading acme/vpc/aws from the registry'],
    ['describe', 'acme/vpc 2.0.0 is not in Lace form', 'describing acme/vpc/aws v2.0.0'],
  ])('a refused %s is reported once, by what it read', async (path, message, what) => {
    const { details, report } = setup({
      'registry get':
        path === 'get'
          ? refused({ reason: 'registry_unavailable', message })
          : { documents: [record()] },
      'registry describe':
        path === 'describe'
          ? refused({ reason: 'not_lace_form', message })
          : { documents: [described] },
    });
    details.show(VPC);
    await settled();
    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith(what, expect.objectContaining({ message }));
  });

  test('Add to Canvas places the version the page names, as the row lists it', async () => {
    const { details, made, place } = setup({
      'registry get': { documents: [record()] },
      'registry describe': { documents: [described] },
    });
    details.show(VPC);
    made[0].send({ op: 'place', version: '1.0.0' });
    made[0].send({ op: 'place' });
    expect(place.mock.calls).toEqual([
      [{ author: 'acme', name: 'vpc', system: 'aws', version: '1.0.0' }, '', undefined],
    ]);
  });

  test.each([
    ['a deprecated row, a published version the record lists', 'deprecated', 'v1.5.0', 'published'],
    ['a deprecated row, its own version', 'deprecated', 'v2.0.0', 'deprecated'],
    [
      'a published row, a version the record lists as deprecated',
      'published',
      'v1.0.0',
      'deprecated',
    ],
    ['a published row, a version the record does not list', 'published', 'v9.9.9', ''],
  ])('Add to Canvas of %s places it as %j, with the record latest', async (_case, status, version, listed) => {
    const { details, made, place } = setup({
      'registry get': {
        documents: [record({ versions: ['v2.0.0', 'v1.5.0', 'v1.0.0'], deprecated: ['v1.0.0'] })],
      },
      'registry describe': { documents: [described] },
    });
    details.show(row({ status }));
    await settled();
    made[0].send({ op: 'place', version });
    expect(place.mock.calls).toEqual([
      [
        { author: 'acme', name: 'vpc', system: 'aws', version },
        listed,
        expect.objectContaining({ version: 'v2.0.0', status: 'published' }),
      ],
    ]);
  });

  test('Add to Canvas of a module whose record names no latest places it with no latest', async () => {
    const { details, made, place } = setup({
      'registry get': { documents: [{ ...record(), latest: null }] },
      'registry describe': { documents: [described] },
    });
    details.show(VPC);
    await settled();
    made[0].send({ op: 'place', version: 'v2.0.0' });
    expect(place.mock.calls).toEqual([
      [{ author: 'acme', name: 'vpc', system: 'aws', version: 'v2.0.0' }, 'published', undefined],
    ]);
  });

  test('Create Stack makes a stack from the version the page names, and a refused one is reported', async () => {
    const { details, made, createStack, report } = setup({
      'registry get': { documents: [record()] },
      'registry describe': { documents: [described] },
    });
    details.show(VPC);
    made[0].send({ op: 'createStack', version: 'v2.0.0' });
    made[0].send({ op: 'createStack' });
    expect(createStack.mock.calls).toEqual([
      [{ author: 'acme', name: 'vpc', system: 'aws', version: 'v2.0.0' }],
    ]);

    const failure = new Error('the engine stopped');
    createStack.mockRejectedValueOnce(failure);
    made[0].send({ op: 'createStack', version: 'v1.0.0' });
    await settled();
    expect(report).toHaveBeenCalledWith('creating a stack from acme/vpc/aws v1.0.0', failure);
  });

  test('serves its page under a CSP that loads https images', () => {
    const { details, made } = setup({
      'registry get': { documents: [record()] },
      'registry describe': { documents: [described] },
    });
    details.show(VPC);
    expect(made[0].panel.webview.html).toMatch(/img-src [^;]*https:/);
    expect(made[0].panel.webview.html).toContain('module-detail.js');
  });
});
