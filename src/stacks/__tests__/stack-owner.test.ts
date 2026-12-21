import { describe, expect, test } from 'vitest';
import { everyPage, ownerWords } from '../stack-owner';
import { organizationStack, stack } from './stack-fixtures';

describe('whose a stack is', () => {
  // Lace's stack label names a stack's deployment by its team and its
  // environment. Catches two stacks of one team in two environments named
  // alike, an administration stack named as a team's or left blank, and one
  // placed at an environment that does not say which.
  test("is its deployment, its team's slug and its environment; for an administration stack, the API's words, with the environment it is placed at", () => {
    expect(ownerWords(stack('stk_1', 'web'))).toBe('platform (production)');
    expect(ownerWords({ ...stack('stk_1', 'web'), environment: 'staging' })).toBe(
      'platform (staging)',
    );
    expect(ownerWords(organizationStack('stk_2', 'shared'))).toBe('Belongs to the organization');
    expect(
      ownerWords({
        ...organizationStack('stk_2', 'shared'),
        environmentId: 'env_production',
        environment: 'production',
      }),
    ).toBe('Belongs to the organization (production)');
  });

  // Catches a list cut short in silence: a page that says more follow and
  // names no cursor read as the last one.
  test('a page that says more follow and names no cursor fails the read, naming the list', async () => {
    const cut = async () => ({ items: ['a'], nextCursor: null, hasMore: true });
    await expect(everyPage('stack list', cut)).rejects.toThrow(
      'lace stack list says more follow its page and names no cursor to read them from',
    );
  });

  // Catches a stack on a later page left out.
  test('reads every page, each from the cursor the page before named', async () => {
    const first = { items: ['a'], nextCursor: 'c2', hasMore: true };
    const second = { items: ['b'], nextCursor: null, hasMore: false };
    const asked: object[] = [];
    const all = await everyPage('stack list', async (page) => {
      asked.push(page);
      return page.cursor === 'c2' ? second : first;
    });
    expect(all).toEqual(['a', 'b']);
    expect(asked).toEqual([{ limit: 500 }, { limit: 500, cursor: 'c2' }]);
  });
});
