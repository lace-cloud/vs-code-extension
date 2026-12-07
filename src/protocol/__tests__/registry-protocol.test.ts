import { describe, expect, test } from 'vitest';
import {
  DEPRECATED,
  detailMessageOf,
  isDeprecated,
  latestOf,
  moduleKey,
  newestPublishedNote,
  placement,
  sidebarMessageOf,
  statusOf,
  versionTitle,
} from '../registry-protocol';
import { record, row, versionEntry } from './registry-fixtures';

describe('the registry protocol', () => {
  test('a module is keyed by its address: its author, name and system', () => {
    expect(moduleKey({ author: 'lace', name: 'vpc', system: 'aws' })).toBe('lace/vpc/aws');
  });

  test('two modules that differ only in system are keyed apart', () => {
    expect(moduleKey({ author: 'lace', name: 'vpc', system: 'aws' })).not.toBe(
      moduleKey({ author: 'lace', name: 'vpc', system: 'google' }),
    );
  });

  test("placing a row's version names the module by its author, name and system, at that version", () => {
    const vpc = row({ system: 'google', sourceAddress: 'lace.cloud/acme/vpc/google' });
    expect(placement(vpc, 'v1.1.0', record())).toEqual([
      { author: 'acme', name: 'vpc', system: 'google', version: 'v1.1.0' },
      'published',
      record().latest,
    ]);
  });

  test('a record that names no latest gives no latest, and so does no record', () => {
    expect(latestOf({ latest: null })).toBeUndefined();
    expect(latestOf(undefined)).toBeUndefined();
    expect(placement(row(), 'v2.0.0', { ...record(), latest: null })[2]).toBeUndefined();
  });

  test.each([
    [{ op: 'ready' }, { op: 'ready' }],
    [{ op: 'openPublishingGuide', url: 'https://evil' }, { op: 'openPublishingGuide' }],
    [
      { op: 'showDetail', key: 'lace/vpc/aws' },
      { op: 'showDetail', key: 'lace/vpc/aws' },
    ],
    [
      { op: 'place', key: 'lace/vpc/aws', version: '1.2.0' },
      { op: 'place', key: 'lace/vpc/aws', version: '1.2.0' },
    ],
    [
      { op: 'place', key: 'lace/vpc/aws', version: '1.2.0', status: 'published' },
      { op: 'place', key: 'lace/vpc/aws', version: '1.2.0' },
    ],
    [{ op: 'place', key: 'lace/vpc/aws' }, null],
    [
      { op: 'createStack', key: 'lace/vpc/aws', version: 'v1.2.0', slug: 'prod' },
      { op: 'createStack', key: 'lace/vpc/aws', version: 'v1.2.0' },
    ],
    [{ op: 'createStack', key: 'lace/vpc/aws' }, null],
    [{ op: 'createStack', version: 'v1.2.0' }, null],
    [{ op: 'versions', key: 3 }, null],
    [{ op: 'run', key: 'x' }, null],
    ['ready', null],
    [null, null],
  ])('a sidebar message %j reads as %j', (raw, parsed) => {
    expect(sidebarMessageOf(raw)).toEqual(parsed);
  });

  test.each([
    [{ op: 'ready' }, { op: 'ready' }],
    [
      { op: 'place', version: '1.0.0' },
      { op: 'place', version: '1.0.0' },
    ],
    [
      { op: 'place', version: '1.0.0', status: 'published' },
      { op: 'place', version: '1.0.0' },
    ],
    [{ op: 'place' }, null],
    [
      { op: 'createStack', version: 'v1.0.0', connection: 'conn_1' },
      { op: 'createStack', version: 'v1.0.0' },
    ],
    [{ op: 'createStack', version: 2 }, null],
    [{ op: 'refresh' }, null],
  ])('a detail message %j reads as %j', (raw, parsed) => {
    expect(detailMessageOf(raw)).toEqual(parsed);
  });

  test('the word is Deprecated', () => {
    expect(DEPRECATED).toBe('Deprecated');
  });

  test.each([
    ['deprecated', true],
    ['published', false],
    ['', false],
    ['yanked', false],
    ['Deprecated', false],
    ['deprecated-soon', false],
  ])('the status %j is deprecated: %s', (status, deprecated) => {
    expect(isDeprecated(status)).toBe(deprecated);
  });

  test.each([
    ['published', 'v0.5.0 is the newest published version'],
    ['deprecated', undefined],
    ['', undefined],
    ['yanked', undefined],
    ['Published', undefined],
    ['published-soon', undefined],
  ])('the note of a latest version with status %j is %j', (status, note) => {
    expect(newestPublishedNote({ version: 'v0.5.0', status }, 'v0.4.0')).toBe(note);
  });

  test('the note is none for a latest that is the version itself, or for no latest', () => {
    expect(newestPublishedNote({ version: 'v0.4.0', status: 'published' }, 'v0.4.0')).toBe(
      undefined,
    );
    expect(newestPublishedNote(undefined, 'v0.4.0')).toBe(undefined);
  });

  test.each([
    ['v0.4.0', 'deprecated', 'v0.4.0 (Deprecated)'],
    ['v0.3.0', 'published', 'v0.3.0'],
    ['v0.3.0', '', 'v0.3.0'],
    ['v0.3.0', 'yanked', 'v0.3.0'],
  ])('the title of %s with status %j is %j', (version, status, title) => {
    expect(versionTitle(version, status)).toBe(title);
  });

  describe('the status of a version of a row', () => {
    const listed = [versionEntry('v1.5.0', 'published'), versionEntry('v1.0.0', 'deprecated')];
    const deprecated = { version: 'v2.0.0', status: 'deprecated' };

    test.each([
      ['the version the row lists, whatever is listed', deprecated, listed, 'v2.0.0', 'deprecated'],
      [
        'the version the row lists, listed with another status',
        { ...deprecated, status: 'published' },
        [versionEntry('v2.0.0', 'deprecated')],
        'v2.0.0',
        'published',
      ],
      ['a listed published version', deprecated, listed, 'v1.5.0', 'published'],
      [
        'a listed deprecated version',
        { ...deprecated, status: 'published' },
        listed,
        'v1.0.0',
        'deprecated',
      ],
      ['a version nothing lists', deprecated, listed, 'v9.9.9', ''],
      ['a version with no versions listed', deprecated, undefined, 'v1.0.0', ''],
    ])('is that of %s', (_case, rowOf, versions, version, status) => {
      expect(statusOf(rowOf, versions, version)).toBe(status);
    });
  });
});
