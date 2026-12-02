// The repository's configuration names only what exists: each tsconfig
// includes directories that hold tracked files, and each workflow runs on
// the branches of the branch flow, `develop` and `main`. The release tags a
// version only once the Marketplace holds it, so a `vX.Y.Z` tag means the
// Marketplace holds that version. It reads the index, never the working
// tree.
import { execFileSync } from 'node:child_process';
import { describe, expect, test } from 'vitest';

const git = (...args: string[]): string => execFileSync('git', args, { encoding: 'utf8' });

const tracked = (pattern: string): string[] => git('ls-files', pattern).split('\n').filter(Boolean);

// A path pattern's directory: the part before its first wildcard.
const directoryOf = (pattern: string): string => pattern.split(/[*?{[]/)[0];

const BRANCH_FLOW = ['develop', 'main'];

// A workflow's named steps, in the order they run: each the text from its
// `- name:` line to the next one.
const namedSteps = (path: string): string[] =>
  git('show', `:${path}`)
    .split(/^\s*- name: /m)
    .slice(1);

describe('the configuration', () => {
  test('every directory a tsconfig includes holds tracked files', () => {
    const empty: string[] = [];
    for (const path of tracked('*tsconfig*.json')) {
      const config = JSON.parse(git('show', `:${path}`));
      const base = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '';
      for (const include of config.include ?? []) {
        const directory = `${base}${directoryOf(include)}`;
        if (tracked(directory).length === 0) empty.push(`${path}: ${include}`);
      }
    }
    expect(empty).toEqual([]);
  });

  test('every workflow runs on the branches of the branch flow alone', () => {
    const named: string[] = [];
    for (const path of tracked('.github/workflows/*.yml')) {
      for (const [, list] of git('show', `:${path}`).matchAll(/^\s*branches:\s*\[([^\]]*)\]/gm)) {
        for (const branch of list.split(',').map((each) => each.trim())) {
          if (!BRANCH_FLOW.includes(branch)) named.push(`${path}: ${branch}`);
        }
      }
    }
    expect(named).toEqual([]);
  });

  // Catches a tag pushed before the Marketplace accepted its version: a
  // publish that then fails leaves a `vX.Y.Z` tag naming a version nobody
  // can install. A re-run publishes nothing twice: `--skip-duplicate`.
  test('the release publishes the version to the Marketplace, skipping one already there, before it pushes its tag', () => {
    const steps = namedSteps('.github/workflows/release.yml');
    const publish = steps.findIndex((step) => /\bvsce publish\b/.test(step));
    const tag = steps.findIndex((step) => /\bgit push origin\b/.test(step));

    expect(publish).toBeGreaterThanOrEqual(0);
    expect(steps[publish]).toContain('--skip-duplicate');
    expect(tag).toBeGreaterThan(publish);
  });

  // Catches a tag step that looks for the tag in the job's own clone, which
  // holds no tags (actions/checkout fetches with `--no-tags`): a re-run then
  // pushes the tag again, origin refuses to update it, and the run fails
  // before the GitHub Release.
  test("the release's tag step asks origin whether the tag is there", () => {
    const tag = namedSteps('.github/workflows/release.yml').find((step) =>
      /\bgit push origin\b/.test(step),
    );

    expect(tag).toMatch(/\bgit ls-remote --exit-code --tags origin "refs\/tags\/v\$VERSION"/);
  });

  // Catches a version check that compares with the previous commit or reads
  // the clone's tags: a push whose run never started then leaves its version
  // unshipped by every later run, or a run stopped before its GitHub Release
  // is never finished.
  test("the release's version check asks GitHub for the version's release", () => {
    const check = namedSteps('.github/workflows/release.yml').find((step) =>
      step.startsWith('Check whether the version is released'),
    );

    expect(check).toMatch(/\/releases\/tags\/v\$CURRENT_VERSION"/);
    expect(check).not.toMatch(/HEAD~1/);
  });

  // Catches a run started by hand on develop publishing develop's version to
  // the stable channel.
  test('a release run started by hand ships only from main', () => {
    const workflow = git('show', ':.github/workflows/release.yml');
    const checkJob = workflow.slice(
      workflow.indexOf('\n  check-version:'),
      workflow.indexOf('\n  release:'),
    );

    expect(workflow).toMatch(/^\s*workflow_dispatch:/m);
    expect(checkJob).toMatch(/^\s*if: github\.ref == 'refs\/heads\/main'$/m);
  });
});
