import { describe, expect, test } from 'vitest';
import { fakeCommands } from '../../engine/__tests__/fake-commands';
import { createsWords, ownerWords, selectedTeam, teamSlugs } from '../stack-owner';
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
    expect(commands.invoked.map((call) => call.args)).toEqual([{}, { cursor: 'c2' }]);
  });
});

describe('whose stack stack create makes', () => {
  // The words of `lace stack create`'s help. Catches a create with no team
  // selected said to make a team's stack.
  test('is one in the selected team, or, with no team selected, a stack of the organization', async () => {
    const selecting = (slug: string | null) =>
      fakeCommands({
        'team current': {
          documents: [slug === null ? { slug: null, source: null } : { slug, source: 'config' }],
        },
      }).port;
    expect(createsWords(await selectedTeam(selecting('platform')))).toBe('in team platform');
    expect(createsWords(await selectedTeam(selecting(null)))).toBe('of the organization');
  });
});
