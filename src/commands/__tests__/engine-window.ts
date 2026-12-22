// A window over the real engine, for the module commands with no canvas
// open: the palette's module commands acting on the root `infra` of
// `repository`, a workspace of one folder, whose notices a test reads, each
// answered with its button titled `answer` (dismissed when it has none), the
// lines its "Lace" Output channel is written, and the window's runner over
// the same engine.
import { vi } from 'vitest';
import { realEngine } from '../../engine/__tests__/real-engine';
import { createRunnerHost } from '../../engine/runner-host';
import { folder } from '../../roots/__tests__/fake-uri';
import type { RootSources } from '../../roots/authoring-roots';
import { type Button, clicked } from '../../vscode/__tests__/fake-messages';
import { type AuthoringApi, authoringCommands } from '../authoring-commands';
import { canvasOperations } from '../canvas-operations';

export function window(repository: string, answer?: string) {
  const box = () => vi.fn(async (_text: string, ...buttons: Button[]) => clicked(buttons, answer));
  const api = {
    window: {
      showInformationMessage: box(),
      showWarningMessage: box(),
      showErrorMessage: box(),
      showTextDocument: vi.fn(async () => ({})),
      withProgress: (_options: unknown, task: () => Promise<unknown>) => task(),
      setStatusBarMessage: vi.fn(),
    },
    workspace: {
      workspaceFolders: [folder(repository)],
      textDocuments: [],
      openTextDocument: vi.fn(async (options: unknown) => options),
    },
    ProgressLocation: { Notification: 15 },
  };
  const [repo] = api.workspace.workspaceFolders;
  const sources: RootSources = {
    folders: () => [repo],
    activeCanvas: () => ({ folder: repo, relative: 'infra' }),
    openCanvases: () => [{ folder: repo, relative: 'infra' }],
    activeTerraformDirectory: () => undefined,
    terraformFiles: async () => [],
    pick: async () => undefined,
  };
  const { rootSessions, commands } = realEngine();
  const runner = createRunnerHost({
    commands: () => commands.anywhere(),
    presenter: () => ({ notify: vi.fn() }),
    answerer: (form) => form.cancel(),
    onRunLog: () => {},
  });
  const log = { appendLine: vi.fn(), show: vi.fn() };
  const { table } = authoringCommands({
    api: api as unknown as AuthoringApi,
    sources,
    operations: canvasOperations({ workspace: api.workspace, rootSessions }),
    commands,
    log,
    offers: {
      signIn: vi.fn(),
      selectOrganization: vi.fn(),
      selectTeam: vi.fn(),
      selectEnvironment: vi.fn(),
      openPortal: vi.fn(),
      install: vi.fn(),
      openRecord: vi.fn(),
    },
    runner,
  });
  return { api, table, log };
}
