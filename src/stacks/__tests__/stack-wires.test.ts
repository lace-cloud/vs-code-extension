import { describe, expect, test } from 'vitest';
import type { Stack } from '../stack-rows';
import {
  type DeclaredInput,
  inputLook,
  inputsLook,
  stackInputs,
  unwireAction,
  wireAction,
} from '../stack-wires';
import { deploymentRef, PLANNED_BY_RUNNER, stack } from './stack-fixtures';

// An input as `registry describe` reads it.
const declared = (name: string, over: Partial<DeclaredInput> = {}): DeclaredInput => ({
  name,
  type: 'string',
  required: true,
  description: '',
  default: null,
  sensitive: false,
  ephemeral: false,
  ...over,
});

// A stack made from `acme/dns/cloudflare` v1.2.0, its source as `lace stack
// list` carries it: the version in terraform form and as the Registry writes
// it; a Runner plans it.
const dns: Stack = {
  ...stack('stk_8', 'dns'),
  source: {
    kind: 'module_version',
    author: 'acme',
    name: 'dns',
    system: 'cloudflare',
    version: '1.2.0',
    registryVersion: 'v1.2.0',
  },
  plannedBy: PLANNED_BY_RUNNER,
};

// Where a wired input reads from, as the stack's document says it
// (`wiredFrom`): the upstream `stk_z`, the stack `zone` of the team
// `platform`'s deployment in `production`, whose output the stack's
// deployment may read, unless `over` says otherwise.
const from = (over: Partial<Stack['wiredFrom'][string]> = {}): Stack['wiredFrom'][string] => ({
  stackId: 'stk_z',
  stackSlug: 'zone',
  stackName: 'Zone',
  deployment: deploymentRef('platform'),
  readable: true,
  ...over,
});
// An upstream whose record no longer exists, as the document names it.
const GONE = { stackSlug: null, stackName: null, deployment: null, readable: false };

describe('the inputs of a stack made from a module version', () => {
  // Catches a declared input dropped, the version's order lost, or a wire
  // the version does not declare hidden, which leaves it with no Unwire.
  test('are the declared inputs in their order, each with its wire, then the undeclared wired ones by name', () => {
    const inputs = stackInputs([declared('zone_id'), declared('ttl')], {
      wires: {
        zeta: { stack: 'stk_z', output: 'z' },
        zone_id: { stack: 'stk_z', output: 'zone_id' },
        alpha: { stack: 'stk_z', output: 'a' },
      },
      unappliedInputs: [],
    });
    expect(inputs.map(({ name, wire }) => [name, wire?.output])).toEqual([
      ['zone_id', 'zone_id'],
      ['ttl', undefined],
      ['alpha', 'a'],
      ['zeta', 'z'],
    ]);
    const alone = stackInputs([declared('ttl')], { wires: null, unappliedInputs: [] });
    expect(alone.map(({ name }) => name)).toEqual(['ttl']);
  });

  // Catches an input removed from the stack since its last apply left out
  // because the version does not declare it and nothing wires it, or an
  // input both wired and not applied yet listed twice.
  test('list, among the undeclared ones by name, each the stack has not applied yet, wired or not, once', () => {
    const inputs = stackInputs([declared('zone_id')], {
      wires: { zeta: { stack: 'stk_z', output: 'z' } },
      unappliedInputs: ['gone', 'zeta', 'zone_id'],
    });
    expect(inputs.map(({ name, wire }) => [name, wire?.output])).toEqual([
      ['zone_id', undefined],
      ['gone', undefined],
      ['zeta', 'z'],
    ]);
  });

  // Catches a row that names a wire by an id where the slug is known, or
  // keeps the input's declaration out of its tooltip.
  test('an input row says its wire as stack describe prints it, and its tooltip what the version declares', () => {
    const look = inputLook(
      {
        name: 'zone_id',
        declared: declared('zone_id', { description: 'The zone the records are in' }),
        wire: { stack: 'stk_z', output: 'zone_id' },
      },
      { ...dns, wiredFrom: { zone_id: from() } },
    );
    expect(look).toEqual({
      label: 'zone_id',
      description: 'wired to platform/zone.zone_id (production)',
      tooltip: [
        'Input: zone_id',
        'Type: string',
        'The zone the records are in',
        'Wired to platform/zone.zone_id (production)',
      ].join('\n'),
      icon: 'plug',
      contextValue: 'laceInput wired',
    });
    const legacy = inputLook(
      { name: 'legacy', wire: { stack: 'stk_gone', output: 'old' } },
      { ...dns, wiredFrom: { legacy: from({ stackId: 'stk_gone', ...GONE }) } },
    );
    expect(legacy.tooltip).toBe(
      [
        'Input: legacy',
        'Wired to stk_gone.old (the stack no longer exists)',
        'Not declared by acme/dns/cloudflare v1.2.0: a plan refuses the wire until it is removed',
      ].join('\n'),
    );
  });

  // The forms `lace stack describe` prints a wire in under Inputs, from
  // where the stack's document says each input reads. Catches a wire to
  // another deployment's stack named without its team or its environment, so
  // a team's stacks of one slug in two environments read alike; an
  // administration stack named with a deployment; an output the deployment
  // may no longer read not said so (its plan is refused); and an upstream
  // whose record is gone called unshared or named by a slug it no longer has.
  test.each([
    ["a stack of a team's deployment", from(), 'wired to platform/zone.zone_id (production)'],
    [
      'a stack of the same team in another environment',
      from({ deployment: deploymentRef('platform', 'staging') }),
      'wired to platform/zone.zone_id (staging)',
    ],
    [
      'an administration stack, in no deployment',
      from({ deployment: null }),
      'wired to zone.zone_id',
    ],
    [
      "an output the stack's deployment may not read",
      from({ readable: false }),
      'wired to platform/zone.zone_id (production) (not shared with this deployment)',
    ],
    [
      'a stack that no longer exists',
      from(GONE),
      'wired to stk_z.zone_id (the stack no longer exists)',
    ],
  ])('a wire to %s reads as stack describe prints it', (_upstream, wiredFrom, words) => {
    const look = inputLook(
      { name: 'zone_id', wire: { stack: 'stk_z', output: 'zone_id' } },
      { ...dns, source: null, wiredFrom: { zone_id: wiredFrom } },
    );
    expect(look.description).toBe(words);
  });

  test('an input with a value set on the stack says so, and offers no Unwire', () => {
    const look = inputLook(
      { name: 'ttl', declared: declared('ttl', { type: 'number', required: false }) },
      { ...dns, variables: { ttl: 60 } },
    );
    expect(look).toMatchObject({ description: 'set on the stack', contextValue: 'laceInput' });
  });

  // Catches a row that says an input as applied while the stack holds it
  // otherwise than its last apply carried, or that draws an input removed
  // since then as one never set, in words `lace stack describe` does not use.
  test('an input the stack has not applied yet says so after its wire or its value, as stack describe prints it, and one removed says it was removed', () => {
    const pending: Stack = {
      ...dns,
      wires: { zone_id: { stack: 'stk_z', output: 'zone_id' } },
      wiredFrom: { zone_id: from() },
      variables: { ttl: 60 },
      unappliedInputs: ['records', 'ttl', 'zone_id'],
    };
    const wired = inputLook(
      {
        name: 'zone_id',
        declared: declared('zone_id'),
        wire: { stack: 'stk_z', output: 'zone_id' },
      },
      pending,
    );
    expect(wired).toMatchObject({
      description: 'wired to platform/zone.zone_id (production), not applied yet',
      contextValue: 'laceInput wired',
    });
    expect(wired.tooltip.split('\n')).toContain(
      'Wired to platform/zone.zone_id (production), not applied yet',
    );
    const set = inputLook({ name: 'ttl', declared: declared('ttl') }, pending);
    expect(set).toMatchObject({
      description: 'set on the stack, not applied yet',
      contextValue: 'laceInput',
    });
    const removed = inputLook({ name: 'records', declared: declared('records') }, pending);
    expect(removed).toMatchObject({
      description: 'removed from the stack, not applied yet',
      icon: 'symbol-variable',
      contextValue: 'laceInput',
    });
    expect(removed.tooltip.split('\n')).toContain('Removed from the stack, not applied yet');
  });

  // Catches an undeclared input that nothing wires told that a plan refuses
  // its wire, which it does not have.
  test('an undeclared input removed from the stack names the version, and no wire a plan refuses', () => {
    const look = inputLook({ name: 'legacy' }, { ...dns, unappliedInputs: ['legacy'] });
    expect(look.description).toBe(
      'removed from the stack, not applied yet · not declared by acme/dns/cloudflare v1.2.0',
    );
    expect(look.tooltip).toBe(
      [
        'Input: legacy',
        'Removed from the stack, not applied yet',
        'Not declared by acme/dns/cloudflare v1.2.0',
      ].join('\n'),
    );
  });

  test('an undeclared input and the Inputs row name the version as the Registry writes it, never the terraform form the source carries', () => {
    const legacy = inputLook(
      { name: 'legacy', wire: { stack: 'stk_z', output: 'old' } },
      { ...dns, wiredFrom: { legacy: from() } },
    );
    expect(legacy.description).toBe(
      'wired to platform/zone.old (production) · not declared by acme/dns/cloudflare v1.2.0',
    );
    expect(inputsLook(dns).tooltip).toBe(
      'The inputs acme/dns/cloudflare v1.2.0 declares, and those the stack wires or has not applied yet',
    );
  });
});

describe('Wire and Unwire', () => {
  // Catches a wire spelt as the CLI does not read it (`<input>=<stack>.<output>`),
  // or one that names the stack by anything but its id.
  test('are stack update with --wire <input>=<stack id>.<output> and --unwire <input>', () => {
    const wire = wireAction(dns, 'zone_id', { id: 'stk_z', slug: 'zone' }, 'zone_id');
    const unwire = unwireAction(dns, 'zone_id');
    for (const action of [wire, unwire]) {
      expect(action.binding).toMatchObject({ kind: 'command', path: 'stack update' });
      expect(action.requiredContext).toEqual(['stack']);
    }
    const argsOf = (action: typeof wire) =>
      action.binding.kind === 'command' ? action.binding.partialArgs({}, {}) : undefined;
    expect(argsOf(wire)).toEqual({ stack: 'stk_8', wire: ['zone_id=stk_z.zone_id'] });
    expect(argsOf(unwire)).toEqual({ stack: 'stk_8', unwire: ['zone_id'] });
  });
});
