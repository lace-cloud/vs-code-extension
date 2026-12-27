import { describe, expect, test, vi } from 'vitest';
import type * as vscode from 'vscode';
import { folder } from '../../roots/__tests__/fake-uri';
import type { AuthoringRoot } from '../../roots/authoring-roots';
import { SENT_TREE } from '../../stacks/__tests__/stack-fixtures';
import { createRootState } from '../root-state';

function memento(): vscode.Memento {
  const kept = new Map<string, unknown>();
  return {
    keys: () => [...kept.keys()],
    get: ((key: string, fallback?: unknown) => (kept.has(key) ? kept.get(key) : fallback)) as never,
    update: async (key, value) => {
      kept.set(key, value);
    },
  };
}

const repo = folder('/repo');
const prod: AuthoringRoot = { folder: repo, relative: 'prod' };
const dev: AuthoringRoot = { folder: repo, relative: 'dev' };
// A stack deployed from a directory of a git repository, planned from
// the files a command sends.
const deployed = (id: string, slug: string) => ({ id, slug, planTree: SENT_TREE });
const PROD_STACK = deployed('stk_1', 'prod');
const DEV_STACK = deployed('stk_2', 'dev');

describe('the picked stack', () => {
  test("is kept per root, and a root's listener hears each of its picks after it is kept", async () => {
    const state = createRootState(memento());
    const heard = vi.fn(() => state.stack(prod));
    state.onDidPickStack(prod, heard);

    expect(state.stack(prod)).toBeUndefined();
    await state.pickStack(prod, PROD_STACK);
    await state.pickStack(dev, DEV_STACK);

    expect(state.stack(prod)).toEqual(PROD_STACK);
    expect(state.stack(dev)).toEqual(DEV_STACK);
    expect(heard.mock.calls).toEqual([[PROD_STACK]]);
    expect(heard.mock.results.map((r) => r.value)).toEqual([PROD_STACK]);
  });

  test('survives the window: a new state over the same storage reads it', async () => {
    const storage = memento();
    await createRootState(storage).pickStack(prod, PROD_STACK);
    expect(createRootState(storage).stack({ folder: folder('/repo'), relative: 'prod' })).toEqual(
      PROD_STACK,
    );
  });

  test('a kept record that is not a stack, as one kept without the tree it is planned from, reads as no pick', async () => {
    const storage = memento();
    await createRootState(storage).pickStack(prod, PROD_STACK);
    const [key] = Object.keys(storage.get<Record<string, unknown>>('lace.roots', {}));
    await storage.update('lace.roots', {
      [key as string]: { stack: { id: 'stk_1', slug: 'prod', source: { kind: 'git' } } },
    });
    expect(createRootState(storage).stack(prod)).toBeUndefined();
  });
});

describe('the canvas arrangement', () => {
  test('is kept per root beside its picked stack, and is empty until one is kept', async () => {
    const state = createRootState(memento());
    expect(state.arrangement(prod)).toEqual({});

    await state.pickStack(prod, PROD_STACK);
    await state.arrange(prod, { viewport: { x: 1, y: 2, zoom: 1 } } as never);

    expect(state.arrangement(prod)).toEqual({ viewport: { x: 1, y: 2, zoom: 1 } });
    expect(state.stack(prod)).toEqual(PROD_STACK);
    expect(state.arrangement(dev)).toEqual({});
  });
});
