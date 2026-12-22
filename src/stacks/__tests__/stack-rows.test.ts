import {
  type CommandFailure,
  type LaceReason,
  parseBound,
  type RunOutcome,
} from '@lace-cloud/canvas/engine';
import { describe, expect, test } from 'vitest';
import {
  fromModuleVersion,
  outcomeNotice,
  previewText,
  refusedState,
  rootlessState,
  runLook,
  type Stack,
  stackLook,
  stackRef,
} from '../stack-rows';
import {
  deploymentRef,
  organizationStack,
  PLANNED_BY_RUNNER,
  PLANNED_HERE,
  run,
  stack,
} from './stack-fixtures';

// The Advisories of a preview: none, from one bound Agent that answered,
// with the lines `lace stack preview` prints for them.
const NO_ADVISORIES = {
  queue: { manifestation: 'preview', floor: 0.5, entries: [] as object[], belowFloor: 0 },
  truncated: false,
  window: null,
  pending: 0,
  bound: 1,
  human: 'Advisories: none',
};

// The plan of a preview as terraform shows it, which ends with terraform's
// own summary of it.
const HUMAN = [
  'Terraform will perform the following actions:',
  '',
  '  # aws_s3_bucket.b will be created',
  '  + resource "aws_s3_bucket" "b" {',
  '      + bucket = "b"',
  '    }',
  '',
  'Plan: 1 to add, 0 to change, 0 to destroy.',
].join('\n');

// A preview of a plan made on this machine whose gate resolution is awaiting
// approval, which `lace stack preview` words "approval required", decided by
// one Binding's rule, with the lines it prints for it, unless `more` says
// otherwise.
const preview = (
  more: { mode?: string; modeWords?: string; decidedBy?: object[]; human?: string } = {},
  advisories: object = NO_ADVISORIES,
) =>
  parseBound('stack preview', {
    stack: { id: 'stk_1', slug: 'prod' },
    treeHash: 'h1',
    plan: {
      summary: { resourceImport: 0, resourceAdd: 1, resourceChange: 0, resourceDestroy: 0 },
      human: HUMAN,
    },
    plannedBy: PLANNED_HERE,
    resolution: {
      mode: 'awaiting_approval',
      modeWords: 'approval required',
      decidedBy: [
        {
          bindingId: 'hbnd_prod',
          bindingName: 'prod-gate',
          ruleId: 'prod-apply',
          ruleWords: 'rule "prod-apply"',
          rulesFired: [],
        },
      ],
      isAuthoringTimePreview: true,
      bindings: [],
      human: 'Gate: approval required\n      Binding prod-gate — rule "prod-apply" decided',
      ...more,
    },
    advisories,
  });

// The lines of a preview's document from its first line starting with
// `heading` to the blank line that ends that part.
const part = (text: string, heading: string): string[] => {
  const lines = text.split('\n');
  const from = lines.findIndex((line) => line.startsWith(heading));
  const to = lines.indexOf('', from);
  return lines.slice(from, to);
};

// The gate's part of a preview's document.
const gate = (text: string): string[] => part(text, 'Gate:');

describe("a preview's document", () => {
  test("holds the plan as terraform shows it, whose summary is the document's one Plan line, then the gate's resolution", () => {
    const text = previewText(preview());
    const lines = text.split('\n');
    expect(lines.filter((line) => line.startsWith('Plan:'))).toEqual([
      'Plan: 1 to add, 0 to change, 0 to destroy.',
    ]);
    expect(lines.slice(0, 11)).toEqual(['Preview of prod (tree h1)', '', ...HUMAN.split('\n'), '']);
    expect(gate(text)).toEqual([
      'Gate: approval required',
      '      Binding prod-gate — rule "prod-apply" decided',
    ]);
  });

  test("ends with who planned it, after the Advisories, which follow the gate's resolution", () => {
    expect(
      previewText(preview()).endsWith('\n\nAdvisories: none\n\nPlanned on this machine\n'),
    ).toBe(true);
  });

  // Catches a Runner's plan drawn as one made on this machine, or a planner
  // the document leaves out: a Runner's preview carries its plan as its Plan
  // line, and who planned it in the words the CLI carries.
  test("holds a Runner's plan as its Plan line, and says a Runner planned it", () => {
    const planned = preview();
    const text = previewText({
      ...planned,
      plan: { ...planned.plan, human: 'Plan: +1' },
      plannedBy: PLANNED_BY_RUNNER,
    });
    expect(text.split('\n').slice(0, 4)).toEqual(['Preview of prod (tree h1)', '', 'Plan: +1', '']);
    expect(text.endsWith('\n\nAdvisories: none\n\nPlanned by a Runner\n')).toBe(true);
  });

  // Catches the extension composing its own gate or Advisories lines: from
  // these fields it could compose neither the observing Binding's line nor
  // the incomplete assessment's. The lines stand for the CLI's, so the
  // Bindings they name need not be the fixture's.
  test('prints the gate and the Advisories in the lines the CLI carries, composing none', () => {
    const gateLines =
      'Gate: auto-apply — no binding decided\n  Binding cost (acme/cost, observing): blocked (observing: an observing binding never blocks the Run) — over budget';
    const advisoryLines =
      'Advisories: none\n  Incomplete assessment: some plan risk checks were unavailable; advisories may reflect an earlier assessment';
    const text = previewText(
      preview(
        { mode: 'auto_apply', modeWords: 'auto-apply', decidedBy: [], human: gateLines },
        {
          ...NO_ADVISORIES,
          queue: { ...NO_ADVISORIES.queue, incompleteAssessment: true },
          human: advisoryLines,
        },
      ),
    );
    expect(text).toContain(gateLines);
    expect(text).toContain(advisoryLines);
  });
});

describe("a stack row's look", () => {
  const named = { ...stack('stk_1', 'prod'), name: 'prod' };
  const drifted = { ...named, lastDriftStatus: 'DRIFTED', lastDriftCount: 1 };

  test('names the slug beside a name that differs from it', () => {
    const look = stackLook(stack('stk_1', 'prod'), true, null);
    expect(look.label).toBe('Prod');
    expect(look.description).toBe('prod · platform (production) · picked for this module');
    expect(look.tooltip.split('\n')[0]).toBe('Stack: Prod (prod)');
  });

  test('names a name that is its slug once, in the row and in its tooltip', () => {
    expect(stackLook(named, false, null).description).toBe('platform (production)');
    expect(stackLook(named, true, null).description).toBe(
      'platform (production) · picked for this module',
    );
    expect(stackLook(drifted, true, null).description).toBe(
      'platform (production) · picked for this module · drift drifted (1)',
    );
    expect(stackLook(named, false, null).tooltip.split('\n')[0]).toBe('Stack: prod');
  });

  // Lace's stack label names a stack "<stack> · <team> (<environment>)",
  // and `lace stack describe` prints its Team and Environment lines. Catches
  // a team's stacks of one slug in two environments drawn alike, a row that
  // names its team only while no team is selected, and an administration
  // stack named as a team's.
  test('says the deployment it lies in first, in the row and on the Team and Environment lines of its tooltip', () => {
    const staging = { ...named, environmentId: 'env_staging', environment: 'staging' };
    const look = stackLook(staging, false, null);
    expect(look.description).toBe('platform (staging)');
    expect(look.tooltip.split('\n').slice(0, 3)).toEqual([
      'Stack: prod',
      'Team: platform',
      'Environment: staging',
    ]);
    const administration = { ...organizationStack('stk_2', 'shared'), name: 'shared' };
    const own = stackLook(administration, false, null);
    expect(own.description).toBe('Belongs to the organization');
    expect(own.tooltip.split('\n').slice(0, 3)).toEqual([
      'Stack: shared',
      'Team: Belongs to the organization',
      'Source: https://github.com/acme/repo infra/prod',
    ]);
    const placed = {
      ...administration,
      environmentId: 'env_production',
      environment: 'production',
    };
    expect(stackLook(placed, false, null).description).toBe(
      'Belongs to the organization (production)',
    );
    expect(stackLook(placed, false, null).tooltip.split('\n')[2]).toBe('Environment: production');
  });

  test('says what a stack is bound to: a directory of a repository, a release of a module as --source-module names it with the version as the Registry writes it, or none', () => {
    const sourceOf = (source: Stack['source']) =>
      stackLook({ ...named, source }, false, null).tooltip.split('\n')[3];
    expect(sourceOf(named.source)).toBe('Source: https://github.com/acme/repo infra/prod');
    expect(
      sourceOf({
        kind: 'module_version',
        author: 'lace',
        name: 'aws-role',
        system: 'aws',
        version: '1.4.0',
        registryVersion: 'v1.4.0',
      }),
    ).toBe('Source: module/lace/aws-role/aws@v1.4.0');
    expect(sourceOf(null)).toBe('Source: none');
  });

  // A deployment's connection as `lace stack list` names it beside the stack.
  const awsProd: Stack['connection'] = {
    name: 'aws-prod',
    kind: 'deployment',
    cloud: 'aws',
    account: { cloud: 'aws', id: '123456789012' },
    host: null,
    credentialReach: 'deployment',
  };

  test('says where its connection reaches in the cloud words, in the row and in its tooltip', () => {
    const look = stackLook({ ...named, connection: awsProd }, true, null);
    expect(look.description).toBe(
      'platform (production) · picked for this module · AWS account 123456789012',
    );
    expect(look.tooltip.split('\n')[4]).toBe('Connection: aws-prod (AWS account 123456789012)');
    expect(stackLook({ ...drifted, connection: awsProd }, false, null).description).toBe(
      'platform (production) · AWS account 123456789012 · drift drifted (1)',
    );
  });

  // The shares as `lace stack describe` lists them under Shared with.
  // Catches a stack that shares outputs with another deployment saying
  // nothing of it, a share named by its team alone where the team deploys to
  // several environments, a deployment called a team, and a stack that
  // shares none saying it shares.
  test('its tooltip says who it shares outputs with, each deployment by its team and environment with the outputs it may read and since when, where it shares any', () => {
    const shared: Stack = {
      ...named,
      sharedWith: [
        {
          deployment: deploymentRef('search', 'staging'),
          outputs: ['api_address', 'region'],
          since: '2026-12-02T08:00:00Z',
          updatedAt: '2026-12-03T08:00:00Z',
        },
      ],
    };
    expect(stackLook(shared, false, null).tooltip.split('\n').at(-1)).toBe(
      'Shared with search (staging): api_address, region, since 2026-12-02T08:00:00Z',
    );
    const unshared = stackLook(named, false, null).tooltip.split('\n');
    expect(unshared.some((line) => line.startsWith('Shared with'))).toBe(false);
  });

  test('names the connection by its id where the document names no connection', () => {
    const look = stackLook({ ...named, connectionId: 'conn_9' }, false, null);
    expect(look.description).toBe('platform (production)');
    expect(look.tooltip.split('\n')[4]).toBe('Connection: conn_9');
  });

  test('a stack made from a module version leads with that release, the version as the Registry writes it, never the terraform form', () => {
    const made = {
      ...named,
      source: {
        kind: 'module_version' as const,
        author: 'acme',
        name: 'network',
        system: 'linode',
        version: '1.2.0',
        registryVersion: 'v1.2.0',
      },
      plannedBy: PLANNED_BY_RUNNER,
      connection: {
        name: 'akamai-prod',
        kind: 'deployment' as const,
        cloud: 'linode',
        account: { cloud: 'linode', id: 'E1F2A3B4-C5D6-4E7F-8A9B-0C1D2E3F4A5B' },
        host: null,
        credentialReach: 'deployment' as const,
      },
    };
    expect(stackLook(made, false, null).description).toBe(
      'platform (production) · acme/network/linode v1.2.0 · Akamai Cloud account E1F2A3B4-C5D6-4E7F-8A9B-0C1D2E3F4A5B',
    );
    expect(fromModuleVersion(made)).toBe(true);
    expect(fromModuleVersion(named)).toBe(false);
    expect(fromModuleVersion({ ...named, source: null })).toBe(false);
  });

  // Who plans the stack decides where its plan reads its tree: a ref without
  // it runs a module-version stack's Preview and Apply as one this machine
  // plans, which needs a root it has none of.
  test('names the stack a run acts on by its id, its slug and who plans it', () => {
    const release = {
      kind: 'module_version' as const,
      author: 'acme',
      name: 'network',
      system: 'cloudflare',
      version: '1.2.0',
      registryVersion: 'v1.2.0',
    };
    const edge = { ...stack('stk_8', 'edge'), source: release, plannedBy: PLANNED_BY_RUNNER };
    expect(stackRef(edge)).toEqual({ id: 'stk_8', slug: 'edge', plannedBy: PLANNED_BY_RUNNER });
    expect(stackRef({ ...stack('stk_1', 'prod'), source: null })).toEqual({
      id: 'stk_1',
      slug: 'prod',
      plannedBy: PLANNED_HERE,
    });
  });
});

describe("a run row's status", () => {
  // Catches a row that prints the status code (`auto_apply`) or the kind
  // code (`destroy`) where `run list` gives their words, and an icon read
  // from those words rather than from the code.
  test('is said in the words of its kind, as run list prints them, and its icon is read from its code', () => {
    const destroying = {
      ...run('run_1', 'auto_apply'),
      kind: 'destroy',
      kindWords: 'destroy Run',
      statusWords: 'auto-destroying',
    };
    const look = runLook(destroying);
    expect(look.label).toBe('destroy Run · run_1');
    expect(look.description).toBe('auto-destroying · +1 ~2');
    expect(look.tooltip.split('\n')).toContain('Kind: destroy Run');
    expect(look.tooltip.split('\n')).toContain('Status: auto-destroying');
    expect(look.icon).toBe('sync~spin');
  });
});

describe("a run row's message", () => {
  // Catches a cancelled Run's message, which says why it ended or what its
  // cancel may have left behind, labelled an error where `lace run get`
  // calls it a note, or a failed Run's message labelled a note.
  test('is a note on a cancelled Run and an error on any other, as `lace run get` labels it', () => {
    const lines = (status: string, errorMessage: string) =>
      runLook({ ...run('run_1', status), errorMessage }).tooltip.split('\n');
    const cancelled = lines('cancelled', 'Cancelled from the portal');
    expect(cancelled).toContain('Note: Cancelled from the portal');
    expect(cancelled.some((line) => line.startsWith('Error:'))).toBe(false);
    const failed = lines('apply_failed', 'terraform apply exited 1');
    expect(failed).toContain('Error: terraform apply exited 1');
    expect(failed.some((line) => line.startsWith('Note:'))).toBe(false);
  });
});

describe("a run row's plan", () => {
  // The row of a Run in `status` whose plan totals are, in Terraform's order,
  // what it imports, adds, changes and destroys: each null until it is
  // planned, and its imports null where its record holds no count of them.
  const described = (status: string, [imports, adds, changes, destroys]: (number | null)[]) =>
    runLook({
      ...run('run_1', status),
      planResourceImport: imports,
      planResourceAdd: adds,
      planResourceChange: changes,
      planResourceDestroy: destroys,
    }).description;

  // Catches a row that composes plan counts of its own: the imports left out,
  // the terms of none written, or zero counts drawn for a Run not yet planned.
  test('is the Plan line once the Run is planned: its imports, then each term that is not none', () => {
    expect(described('plan_succeeded', [3, 1, 0, 1])).toBe('plan ready · 3 to import +1 −1');
    expect(described('plan_succeeded', [null, 0, 0, 0])).toBe('plan ready · no changes');
    expect(described('cancelled', [null, null, null, null])).toBe('cancelled');
  });

  // Catches a tooltip that drops the Plan line the row's description shows,
  // or writes one for a Run not yet planned.
  test('its tooltip holds the Plan line as `lace run get` prints it, under the status, once planned', () => {
    const tooltip = (status: string, totals: (number | null)[]) =>
      runLook({
        ...run('run_1', status),
        planResourceImport: totals[0] ?? null,
        planResourceAdd: totals[1] ?? null,
        planResourceChange: totals[2] ?? null,
        planResourceDestroy: totals[3] ?? null,
      }).tooltip.split('\n');
    expect(tooltip('plan_succeeded', [3, 1, 0, 1]).slice(2, 4)).toEqual([
      'Status: plan ready',
      'Plan: 3 to import +1 −1',
    ]);
    expect(tooltip('cancelled', [null, null, null, null]).some((l) => l.startsWith('Plan:'))).toBe(
      false,
    );
  });
});

describe("a run row's actions", () => {
  const COMPLETED = '2026-09-01T01:00:00Z';
  const PAGE = 'https://portal/o/t/stacks/stk_1/runs/run_1';
  const contextOf = (...made: Parameters<typeof run>) => runLook(run(...made)).contextValue;

  test('a run whose document says when it completed has ended, whatever its status', () => {
    expect(contextOf('run_1', 'apply_succeeded', { completedAt: COMPLETED })).toBe('laceRun ended');
    expect(contextOf('run_2', 'plan_succeeded', { completedAt: COMPLETED })).toBe('laceRun ended');
    expect(contextOf('run_3', 'cancelled', { completedAt: COMPLETED })).toBe('laceRun ended');
  });

  test('a run whose document says no completion is running, whatever its status', () => {
    expect(contextOf('run_1', 'applying')).toBe('laceRun running');
    expect(contextOf('run_2', 'awaiting_approval')).toBe('laceRun running');
    expect(contextOf('run_3', 'plan_succeeded')).toBe('laceRun running');
  });

  test('a run with a page offers it, ended or running', () => {
    expect(contextOf('run_1', 'applying', { url: PAGE })).toBe('laceRun running portal');
    expect(contextOf('run_2', 'apply_failed', { completedAt: COMPLETED, url: PAGE })).toBe(
      'laceRun ended portal',
    );
  });
});

describe('the state a refused list leaves', () => {
  test('is named by the reason', () => {
    const failure = (reason: LaceReason) => ({ reason, message: 'text' });
    expect(refusedState(failure('unauthenticated'))).toBe('signedOut');
    expect(refusedState(failure('no_organization'))).toBe('noOrganization');
    expect(refusedState(failure('unspecified'))).toBe('failed');
    expect(refusedState(undefined)).toBe('failed');
  });
});

describe('the state of a view that names no root', () => {
  test('is named by the reason finding one gave', () => {
    expect(rootlessState({ kind: 'noFolder' })).toBe('noFolder');
    expect(rootlessState({ kind: 'noModule' })).toBe('noModule');
    expect(rootlessState({ kind: 'several', roots: [] })).toBe('severalModules');
  });
});

describe('what a settled apply says', () => {
  test('each outcome has its notice; a failure offers the ways out its reason names, beside the failure the package answers', () => {
    const failure: CommandFailure = { reason: 'stale_certification', message: 'stale' };
    expect(outcomeNotice('prod', { outcome: { kind: 'succeeded' }, run: null })).toEqual({
      level: 'info',
      text: 'Applied prod.',
      offers: [],
    });
    expect(
      outcomeNotice('prod', {
        outcome: { kind: 'blocked', message: 'Error: stale\n', failure },
        run: null,
      }),
    ).toEqual({
      level: 'warn',
      text: 'Error: stale',
      offers: [{ kind: 'validate' }],
      failure,
    });
    expect(
      outcomeNotice('prod', { outcome: { kind: 'failed', message: 'Error: boom' }, run: null }),
    ).toEqual({
      level: 'error',
      text: 'Error: boom',
      offers: [],
    });
    expect(outcomeNotice('prod', { outcome: { kind: 'cancelled' }, run: null })).toEqual({
      level: 'info',
      text: 'Cancelled the apply of prod.',
      offers: [],
    });
    expect(
      outcomeNotice('prod', { outcome: { kind: 'detached', submitted: true }, run: null }).text,
    ).toBe('Stopped following the apply of prod; the run goes on.');
    expect(
      outcomeNotice('prod', { outcome: { kind: 'detached', submitted: false }, run: null }).text,
    ).toBe('The apply of prod stopped before it was sent; nothing ran.');
  });
});

describe('what an apply held for approval says', () => {
  type ChangeRequest = Extract<RunOutcome, { kind: 'awaiting-approval' }>['changeRequest'];
  type Requirement = ChangeRequest['requirements'][number];
  type Record = ChangeRequest['records'][number];
  const awaiting = (requirements: Requirement[], records: Record[], url?: string) =>
    outcomeNotice('prod', {
      outcome: {
        kind: 'awaiting-approval',
        changeRequest: {
          id: 'chg_1',
          state: 'pending',
          stateWords: 'awaiting approval',
          requirements,
          records,
        },
      },
      run: url === undefined ? null : run('run_1', 'awaiting_approval', { url }),
    });
  const jsm = (fields: Partial<Record>): Record => ({
    id: 'crec_jsm',
    changeManagementSystemId: 'cms_jsm',
    kind: 'jsm',
    systemWords: 'Jira Service Management',
    externalRef: 'CHG-42',
    externalUrl: 'https://acme.atlassian.net/browse/CHG-42',
    state: 'open',
    decision: null,
    shownState: 'awaiting_decision',
    line: 'Jira Service Management CHG-42: awaiting its decision, https://acme.atlassian.net/browse/CHG-42',
    ...fields,
  });
  const byJsm: Requirement = {
    id: 'creq_jsm',
    state: 'pending',
    shownState: 'pending',
    shownStateWords: 'awaiting approval',
    decidedBy: 'ecm',
    deciderWords: 'decided in Jira Service Management CHG-42',
    recordId: 'crec_jsm',
  };
  // A requirement Lace decides, in `state`, which it shows as it is, with
  // the words the CLI prints for it.
  const byLace = (state: string, shownStateWords: string): Requirement => ({
    id: 'creq_policy',
    state,
    shownState: state,
    shownStateWords,
    decidedBy: 'lace',
    deciderWords: 'decided in Lace',
    recordId: null,
  });

  test('a change request Lace alone decides names its requirement, and offers nothing to open', () => {
    expect(awaiting([byLace('pending', 'awaiting approval')], [])).toEqual({
      level: 'info',
      text: 'The change to prod awaits approval: change request chg_1, awaiting approval. Requirement creq_policy: awaiting approval, decided in Lace.',
      offers: [],
    });
  });

  test('a requirement a change-management system decides names the record that settles it, the record its state, the system’s decision and its page, and offers the page', () => {
    expect(awaiting([byLace('approved', 'approved'), byJsm], [jsm({})])).toEqual({
      level: 'info',
      text: 'The change to prod awaits approval: change request chg_1, awaiting approval. Requirement creq_policy: approved, decided in Lace. Requirement creq_jsm: awaiting approval, decided in Jira Service Management CHG-42. Record Jira Service Management CHG-42: awaiting its decision, https://acme.atlassian.net/browse/CHG-42.',
      offers: [
        {
          kind: 'openRecord',
          record: 'Jira Service Management CHG-42',
          url: 'https://acme.atlassian.net/browse/CHG-42',
        },
      ],
    });
  });

  test('the held Run’s page, where its requirements are decided, is offered first once the CLI names it', () => {
    const runPage = 'https://lace.cloud/acme/platform/stacks/stk_1/runs/run_9';
    expect(awaiting([byJsm], [jsm({})], runPage).offers).toEqual([
      { kind: 'openPortal', url: runPage },
      {
        kind: 'openRecord',
        record: 'Jira Service Management CHG-42',
        url: 'https://acme.atlassian.net/browse/CHG-42',
      },
    ]);
  });

  test('a record its system has not opened yet says so, names its system as the decider, and has no page to offer', () => {
    expect(
      awaiting(
        [{ ...byJsm, deciderWords: 'decided in Jira Service Management (record not opened yet)' }],
        [
          jsm({
            externalRef: null,
            externalUrl: null,
            state: null,
            shownState: 'not_opened',
            line: 'Jira Service Management: not opened yet',
          }),
        ],
      ),
    ).toEqual({
      level: 'info',
      text: 'The change to prod awaits approval: change request chg_1, awaiting approval. Requirement creq_jsm: awaiting approval, decided in Jira Service Management (record not opened yet). Record Jira Service Management: not opened yet.',
      offers: [],
    });
  });

  // Catches the notice printing a state's code where a person reads it: the
  // change request's or a requirement's, whose shown state's code and words
  // differ.
  test('says the words the CLI carries for each state, never its code', () => {
    const { text } = awaiting([byLace('pending', 'awaiting approval'), byJsm], []);
    expect(text).toContain('change request chg_1, awaiting approval.');
    expect(text).toContain('Requirement creq_policy: awaiting approval, decided in Lace.');
    expect(text).toContain(
      'Requirement creq_jsm: awaiting approval, decided in Jira Service Management CHG-42.',
    );
    expect(text).not.toContain('pending');
    expect(text).not.toContain('ecm');
  });

  // A control: catches an offer of a page a record does not have, and a
  // record said in anything but the line the CLI prints for it.
  test('a record with no page offers nothing to open', () => {
    const notRead = jsm({
      externalUrl: null,
      state: null,
      shownState: 'not_read',
      line: 'Jira Service Management CHG-42: not read yet',
    });
    const { text, offers } = awaiting([byJsm], [notRead]);
    expect(offers).toEqual([]);
    expect(text).toContain('Record Jira Service Management CHG-42: not read yet.');
  });
});
