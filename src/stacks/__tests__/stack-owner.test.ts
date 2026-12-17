import { describe, expect, test } from 'vitest';
import { fakeCommands } from '../../engine/__tests__/fake-commands';
import { everyPage, listScope, ownerIn, ownerWords, teamSlugs } from '../stack-owner';
import { organizationStack, stack, teams } from './stack-fixtures';

describe('whose a stack is', () => {
  // The TEAM column of `lace stack list` with no team selected. Catches a
  // stack of no team named as a team's or left blank, and a team named by
  // its id while its slug is read.
  test("is its team by slug, by id where no slug is read for it, or the API's words for a stack of no team", () => {
    const slugs = new Map([['team_platform', 'platform']]);
    expect(ownerWords({ ...stack('stk_1', 'web'), teamId: 'team_platform' }, slugs)).toBe(
      'platform',
    );
    expect(ownerWords({ ...stack('stk_1', 'web'), teamId: 'team_gone' }, slugs)).toBe('team_gone');
    expect(ownerWords(organizationStack('stk_2', 'shared'), slugs)).toBe(
      'Belongs to the organization',
    );
  });

  // Catches a team on a later page of `team list` left without its slug.
  test("reads each team's slug by its id from every page of team list", async () => {
    const pages: Record<string, object> = {
      first: { ...teams('data'), nextCursor: 'c2', hasMore: true },
      c2: teams('platform'),
    };
    const commands = fakeCommands({
      'team list': (args) => ({
        documents: [pages[typeof args.cursor === 'string' ? args.cursor : 'first']],
      }),
    });
    expect([...(await teamSlugs(commands.port))]).toEqual([
      ['team_data', 'data'],
      ['team_platform', 'platform'],
    ]);
    expect(commands.invoked.map((call) => call.args)).toEqual([
      { limit: 500 },
      { limit: 500, cursor: 'c2' },
    ]);
  });

  // Catches a list cut short in silence: a page that says more follow and
  // names no cursor read as the last one.
  test('a page that says more follow and names no cursor fails the read, naming the list', async () => {
    const cut = async () => ({ items: ['a'], nextCursor: null, hasMore: true });
    await expect(everyPage('team list', cut)).rejects.toThrow(
      'lace team list says more follow its page and names no cursor to read them from',
    );
  });

  // Catches a selected team's list whose rows each name that one team, and
  // a list spanning the organization whose rows name none.
  test('is said of a row only where the list it is of spans the organization', async () => {
    const selecting = (slug: string | null) =>
      fakeCommands({
        'team current': {
          documents: [slug === null ? { slug: null, source: null } : { slug, source: 'config' }],
        },
        'team list': { documents: [teams('platform')] },
      });
    const of = { ...stack('stk_1', 'web'), teamId: 'team_platform' };
    const team = selecting('platform');
    expect(ownerIn(await listScope(team.port), of)).toBeUndefined();
    expect(team.paths()).toEqual(['team current']);
    expect(ownerIn(await listScope(selecting(null).port), of)).toBe('platform');
  });
});
