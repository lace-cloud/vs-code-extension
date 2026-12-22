// The registry reads against the real engine, signed out: a developer home
// with no credentials, which the CLI answers from the public catalog. The
// reads name a module by the address the extension keys it on
// (`moduleKey`), so these tests hold that address equal to the one the CLI's
// registry commands take.
import { describe, expect, test } from 'vitest';
import { realEngine } from '../../engine/__tests__/real-engine';
import { documentOf } from '../../engine/command-outcome';
import { moduleKey } from '../../protocol/registry-protocol';
import { registryReads } from '../registry-reads';

describe('the registry sidebar on the real engine', () => {
  test('a list read with no credentials lists the public catalog’s modules, each naming its system', async () => {
    const { commands } = realEngine();
    const { items } = await registryReads(commands).list();
    expect(items.length).toBeGreaterThan(0);
    for (const row of items) {
      expect(row).toMatchObject({ axis: 'module', visibility: 'public' });
      expect(row.system).not.toBe('');
    }
  });

  test('a listed module is read and described by its address: its author, name and system', async () => {
    const { commands } = realEngine();
    const reads = registryReads(commands);
    const [row] = (await reads.list()).items;
    const { author, name, system, version } = row;

    // The read by address names the module by its author and name; the
    // description names its system too.
    expect(documentOf(await reads.get(moduleKey(row)))).toMatchObject({
      axis: 'module',
      author,
      name,
    });
    expect(documentOf(await reads.describe(moduleKey(row), version))).toMatchObject({
      author,
      name,
      system,
      version,
    });
  });
});
