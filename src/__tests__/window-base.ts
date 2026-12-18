// A window as a repository test builds it: an API that records what the
// features register on it, each kind by its id, and the pages it is asked to
// open, over an engine that cannot start, with no folder open.
import { vi } from 'vitest';
import type { WindowBase } from '../features';

export function recordingWindow() {
  const commands: string[] = [];
  const webviewViews: string[] = [];
  const treeViews: string[] = [];
  const tools: string[] = [];
  const customEditors: string[] = [];
  const disposable = { dispose: () => {} };
  const base = {
    api: {
      commands: {
        registerCommand: (id: string) => {
          commands.push(id);
          return disposable;
        },
        executeCommand: vi.fn(),
      },
      window: {
        createStatusBarItem: () => ({ show: vi.fn(), hide: vi.fn(), dispose: vi.fn() }),
        createTreeView: (id: string) => {
          treeViews.push(id);
          return {
            ...disposable,
            onDidChangeSelection: () => disposable,
            onDidChangeVisibility: () => disposable,
          };
        },
        registerWebviewViewProvider: (id: string) => {
          webviewViews.push(id);
          return disposable;
        },
        registerCustomEditorProvider: (viewType: string) => {
          customEditors.push(viewType);
          return disposable;
        },
        onDidChangeWindowState: () => disposable,
        onDidEndTerminalShellExecution: () => disposable,
        onDidChangeActiveTextEditor: () => disposable,
        showErrorMessage: vi.fn(),
      },
      env: { openExternal: vi.fn(async () => true) },
      Uri: { parse: (url: string) => ({ url }) },
      workspace: {
        registerTextDocumentContentProvider: () => disposable,
        onDidChangeWorkspaceFolders: () => disposable,
        save: vi.fn(),
      },
      lm: {
        registerTool: (name: string) => {
          tools.push(name);
          return disposable;
        },
      },
      EventEmitter: class {
        event = () => disposable;
        fire() {}
        dispose() {}
      },
    },
    context: {
      extensionUri: { path: '/ext', with: () => ({}) },
      workspaceState: { get: () => ({}), update: vi.fn() },
      globalState: { get: () => [], update: vi.fn() },
    },
    engine: {
      state: () => 'stopped',
      onState: () => () => {},
      caller: () => Promise.reject(new Error('no engine in this test')),
    },
    rootSessions: { observe: () => ({ of: () => undefined, dispose: () => {} }), held: () => [] },
    autosave: { pageFocus: vi.fn(), claimSaving: vi.fn() },
    log: { show: vi.fn() },
    report: vi.fn(),
  } as unknown as WindowBase;
  return { base, commands, webviewViews, treeViews, tools, customEditors };
}
