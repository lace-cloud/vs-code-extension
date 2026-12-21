// The documents the stack commands' tests script: who plans a stack, as `lace
// stack list` names it beside each stack; a stack as `lace stack list` lists
// it, and the list; a deployment as a stack's document names one; the teams
// of an organization as `lace team list` lists them, each with its
// deployments; a run as `lace run list` lists it, with its status in the
// words of its kind, and the list; and a `Memento` that keeps what the window
// keeps per root.
import type { JsonOf } from '@lace-cloud/canvas/engine';
import type * as vscode from 'vscode';
import type { Run, Stack } from '../stack-rows';

// Who plans a stack (`plannedBy`), its code and the words the API declares
// for it: the machine a command runs on, for a stack whose source is a tree a
// developer holds or none, and a Runner, for a stack made from a Registry
// module's version.
export const PLANNED_HERE: Stack['plannedBy'] = {
  kind: 'client',
  human: 'Planned on this machine',
};
export const PLANNED_BY_RUNNER: Stack['plannedBy'] = {
  kind: 'runner',
  human: 'Planned by a Runner',
};

// A deployment as a stack's document names one (`DeploymentRef`: a wire's
// upstream, a share, a reader of an output): its id, and the team and the
// environment it is placed in, each by id and by name. The team `platform`
// has id `team_platform`, and the environment `production` has id
// `env_production`.
export const deploymentRef = (team: string, environment = 'production') => ({
  id: `dep_${team}_${environment}`,
  teamId: `team_${team}`,
  teamSlug: team,
  teamName: team[0].toUpperCase() + team.slice(1),
  environmentId: `env_${environment}`,
  environment,
});

// The one deployment of the team `platform`, in `production`.
const PLATFORM = deploymentRef('platform');

// A stack of the team `platform`'s deployment in `production` that shares no
// output and wires no input, as `lace stack list` lists one.
export const stack = (id: string, slug: string): Stack => ({
  id,
  orgId: 'org_1',
  deploymentId: PLATFORM.id,
  teamId: PLATFORM.teamId,
  teamSlug: PLATFORM.teamSlug,
  environmentId: PLATFORM.environmentId,
  environment: PLATFORM.environment,
  connectionId: 'conn_1',
  slug,
  name: slug[0].toUpperCase() + slug.slice(1),
  description: null,
  source: { kind: 'git' as const, repoUrl: 'https://github.com/acme/repo', path: 'infra/prod' },
  plannedBy: PLANNED_HERE,
  variables: null,
  stateSerial: 1,
  stateLineage: null,
  stateVersion: null,
  stateLastWrittenAt: null,
  lastAppliedRunId: null,
  lastDriftScanAt: null,
  lastDriftStatus: null,
  lastDriftCount: 0,
  lastDriftSuppressedCount: 0,
  lastDriftStale: false,
  lastDriftConfirmedAt: null,
  lastDriftUndeterminedReason: null,
  createdBy: { kind: 'user', id: 'usr_1', name: null },
  createdAt: '2026-09-01T00:00:00Z',
  updatedAt: '2026-09-01T00:00:00Z',
  archivedAt: null,
  connection: null,
  unappliedInputs: [],
  lastApply: null,
  wires: null,
  wiredTo: [],
  sharedWith: [],
  wiredFrom: {},
  behind: null,
});

// An administration stack at the organization, the organization's own, in no
// deployment and no environment, as `lace stack list` lists one for an org
// admin with no team selected.
export const organizationStack = (id: string, slug: string): Stack => ({
  ...stack(id, slug),
  deploymentId: null,
  teamId: null,
  teamSlug: null,
  environmentId: null,
  environment: null,
});

// `lace team list` of an organization whose teams are `slugs`, each of id
// `team_<slug>` with one deployment, in `production`, with the portal page
// that creates a team.
export const teams = (...slugs: string[]): JsonOf<'team list'> => ({
  items: slugs.map((slug) => ({
    id: `team_${slug}`,
    slug,
    name: slug[0].toUpperCase() + slug.slice(1),
    orgId: 'org_1',
    description: '',
    createdBy: { kind: 'user', id: 'usr_1', name: 'Pat Example' },
    createdAt: '2026-09-01T00:00:00Z',
    updatedAt: '2026-09-01T00:00:00Z',
    role: 'admin',
    memberCount: 3,
    deployments: [deploymentRef(slug)],
  })),
  nextCursor: null,
  hasMore: false,
  createUrl: 'https://portal/o/acme/settings/teams/new',
});

export const stacks = (...items: Stack[]) => ({
  items,
  nextCursor: null,
  hasMore: false,
});

// The words of each status of an apply Run, as the API declares them
// (`RUN_STATUS_WORDS`, apps/api/src/kernel/storage/constants.ts in the Lace
// repository) and `run list` prints them as `statusWords`.
const APPLY_STATUS_WORDS: Readonly<Record<string, string>> = {
  plan_succeeded: 'plan ready',
  policy_eval: 'awaiting Verdicts',
  policy_blocked: 'blocked',
  auto_apply: 'auto-applying',
  awaiting_approval: 'awaiting approval',
  approved: 'approved (pending apply)',
  applying: 'applying',
  apply_succeeded: 'applied',
  apply_failed: 'apply failed',
  cancelled: 'cancelled',
};

// An apply run of `stk_1`, made in the team `platform`'s deployment in
// `production`, in `status`, worded as `run list` words it;
// `more` sets what else its document says, such as `completedAt` once it
// ended and the `url` of its page.
export const run = (
  id: string,
  status: string,
  more: { completedAt?: string; url?: string } = {},
): Run => ({
  id,
  stackId: 'stk_1',
  stackName: null,
  orgId: 'org_1',
  deploymentId: PLATFORM.id,
  kind: 'apply',
  kindWords: 'apply Run',
  status,
  statusWords: APPLY_STATUS_WORDS[status],
  initiatedVia: 'cli',
  initiatingActor: { kind: 'user', id: null, name: null },
  runner: null,
  bundleSnapshotId: null,
  sourceCommitSha: null,
  sourceRef: null,
  sourcePrUrl: null,
  sourceOverride: false,
  sourceTreeHash: null,
  planResourceImport: 0,
  planResourceAdd: 1,
  planResourceChange: 2,
  planResourceDestroy: 0,
  planLocation: null,
  applyLogLocation: null,
  gateEvaluatedWithoutBlock: null,
  gateResolution: null,
  changeRequestId: null,
  cancelReason: null,
  keepStack: false,
  version: 0,
  lastHeartbeatAt: null,
  startedAt: null,
  completedAt: more.completedAt ?? null,
  errorMessage: null,
  attestationStatus: null,
  attestedAt: null,
  attestation: null,
  createdAt: '2026-09-01T00:00:00Z',
  updatedAt: '2026-09-01T00:00:00Z',
  ...(more.url === undefined ? {} : { url: more.url }),
});

export const runs = (...items: Run[]) => ({
  items,
  nextCursor: null,
  hasMore: false,
});

export function memento(): vscode.Memento {
  const kept = new Map<string, unknown>();
  return {
    keys: () => [...kept.keys()],
    get: ((key: string, fallback?: unknown) => (kept.has(key) ? kept.get(key) : fallback)) as never,
    update: async (key, value) => {
      kept.set(key, value);
    },
  };
}
