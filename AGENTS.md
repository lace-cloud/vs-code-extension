# AGENTS.md: the Lace VS Code extension

For coding assistants and developers working on this repository. `CLAUDE.md` is the quick start (words, layout, the
libraries and the engine, build and test, branch flow); this file is the architecture and the rules each module
follows. Every source file opens with a comment saying what it owns: that comment is the authority for its file, and
this file is the map between them.

## What the extension is

The full VS Code host of Lace's module-authoring canvas. The canvas UI element is the canvas package's: the graph, its
inspectors, settings, Save, Generate, Validate, Convert, undo, groups, diagnostics, the conflict and refused-Terraform
states, and the badges of the stack picked for the module. The packages carry what a host builds on: the engine mapping,
the typed command contract, the command bindings with their runner and the reducers (`@lace-cloud/canvas/engine`); the
tool contract and the tool sets (`@lace-cloud/chat-core`). The extension supplies every port and draws its own UI over
that data: the registry sidebar and module detail, the Stacks tree, the palette commands, the
Problems panel, sign-in with organization, team and environment, the chat tools. It adds nothing no journey needs.

Three levels work on one module: the `.tf` files, the canvas, and the developer's coding assistant in VS Code's chat.
They share one authoring session per authoring root, so an edit through any level is what the others show next; git
shows what changed after Generate.

## Activation

`src/extension.ts` builds the window's base: the "Lace" Output channel, the engine, the root sessions, and the autosave
keeper observing every held session. `windowHost` (`src/features.ts`) builds the owners more than one feature reads (the
root state, the canvas panels, the commands mapping, the account, the window's one action runner with the prompts that
answer its forms, its runs' Output channels and the offers its notices make, the root sources over the canvas panels'
roots, Save and Generate's canvas operations, the palette's module commands with their Validate on a root, the one stack
pick, and Import Existing Resources on a root) and hands the same `Host` to every feature in `FEATURES`:

| Feature | Registers |
|---|---|
| engine controls | Start, Stop, Restart Engine, Open Logs; the engine's status bar item |
| canvas | Open Canvas; the canvas panels' lifetime |
| problems | the Problems observer on every held session |
| module commands | Save, Generate, Validate, Convert, Format, Scan, Lock Providers, Generate Docs |
| registry | the `laceRegistry` webview view, module detail, Refresh Registry, Add Module to Canvas |
| account | Sign In, Sign Out, Select Organization, Select Team, Select Environment; the selection's status bar item |
| stacks | the `laceStacks` tree and its commands, Import Existing Resources; the runner's and the run channels' lifetime |
| tools | the chat tools, where the Language Model Tools API exists |

`activate` returns `{engine, rootSessions, drawnDigest}`; the last is the window e2e's read of the working digest a canvas page reported drawing. `deactivate` flushes every held session's autosave, then stops the engine,
which closes every session and frees every lock, and disposes the "Lace" Output channel last, once every owner that logs
to it has stopped; VS Code disposes the context's subscriptions without waiting for `deactivate`, so the channel is not
one of them (`src/__tests__/extension.test.ts`). `src/__tests__/manifest.test.ts` holds the manifest and the features to
each other: every contributed command, view and tool is one a feature registers, and nothing else is registered.

## Who owns what

| Decision or state | Owner | Read by |
|---|---|---|
| The engine process, its state, `lace.binaryPath` and `lace.autoRestart` | `engine/engine.ts` | everything |
| A root's session: holders, `SessionOpen`, `SessionClose`, and what observers attach to it | `engine/root-sessions.ts` | canvas panels, tools, Save, Generate, placement, Problems, autosave |
| A canvas tool call's tool set, over the ports of its hold's session | `tools/lm-tools.ts` | that call |
| A command's working directory | `engine/commands-mapping.ts` | every command the host runs |
| Running a package binding (Stacks rows, stack palette commands, Create Stack, a Registry version's Create Stack, Wire and Unwire, Import Existing Resources, a failure's package answer); a run's form, what its context was answered, and its end | `engine/runner-host.ts` | the Stacks tree, Create Stack on a version, Wire and Unwire, Import Existing Resources, the offers, the canvas panels, the palette's Validate |
| How a run's form is answered: one VS Code prompt per argument name | `vscode/form-answerer.ts` (`formAnswerer`) | the window's runner |
| A quick pick whose items come from a read: on screen at once, busy, and filled when the read settles; a read that finds none closes it and runs the caller's own empty path, and one that fails closes it and rejects for the caller's notice | `vscode/pick.ts` (`pickFrom`) | the organization, team and environment picks, the stack pick, the connection prompt, Add Module to Canvas |
| A run a trigger starts, under a progress notification until it ends; the title of a run's progress and prompts | `vscode/run-progress.ts` (`runUnderProgress`, `runTitle`) | Preview, Create Stack, Import Existing Resources, a run row's Cancel, a failure's package answer, the answerer |
| A CLI command's effect, as the CLI declares it: a `read` changes nothing, a `write` may change something before its stream ends, a `rewrite` writes the module's own Terraform files | the package's `COMMANDS` (`COMMANDS[path].effect`) | what a stream that ended under a command says (`failureSays`); `saveBuffersBefore` (`commands/terraform-buffers.ts`), which saves the root's dirty `.tf` editors before a rewrite, for the module commands and Import Existing Resources |
| A command's outcome: its document or its failure, and every failure of it as a `CommandFailedError`: its `message`, the package's reading of the failure, and its `failure` document when it wrote one | `engine/command-outcome.ts` (`commandOutcome`) | every command's caller |
| What a failed command says: its failure document's message when it wrote one, the CLI's stderr when it wrote none, its exit code when it wrote nothing at all, and for a stream that ended under it, by the command's effect, that a read is to be run again or that a write or a rewrite ran and may have made changes | the package's `failureSays`, which `commandOutcome` reads into its `CommandFailedError`, and sign-in for `lace login`'s own stream; `failureText` says a failure | every notice of a failed command, the Stacks view's message and rows |
| What is under way | the package's result store, the runner host's `store`, asked through the package's `commandUnderWay` | the Stacks view's progress (`stacks/stacks-tree.ts`) |
| Which authoring root a surface acts on, or why none (`Named`), and what the developer is told then; what the module commands, the canvas tab, the Stacks view and the tools' results call a root (`rootLabel`; a root whose folder has left the workspace is called by its directory's full path). A tool's `root` input has its own grammar (`rootName`), which keeps `.` for the folder of a workspace of one folder: a tool call's invocation message echoes the `root` the model gave, and the unknown-root error lists its candidates in that grammar, `.` among them, since the model passes them back as `root` | `roots/authoring-roots.ts` (`nameRoot`, `findRoot`, `rootToAct`, `rootLabel`) | every surface that acts on a module |
| A root's canvas panel, and the long-lived hold; the canvas document's dirty state, its Save and its Revert (the Discard of the digest the page drew), as the custom editor provider | `canvas/canvas-panels.ts` (`ensure`) | Open Canvas, tools, placement, the Stacks tree, VS Code |
| Save's rule and Generate's rule | `commands/canvas-operations.ts` | the palette, the tools |
| Whether this window holds a root's session, root compared with root | `commands/canvas-operations.ts` (`held`) | Save, where a module command's report lands |
| The picked stack and the canvas arrangement per root | `state/root-state.ts` (`workspaceState`) | the Stacks tree, the canvas page |
| Favourites and recently used modules | `registry/registry-marks.ts` (`globalState`) | the registry sidebar |
| A version's deprecated mark, and its name where read or picked | `protocol/registry-protocol.ts` (`isDeprecated`, `DEPRECATED`, `versionTitle`, `statusOf`, `newestPublishedNote`), `registry-webview/VersionLabel.tsx` | the sidebar, module detail, Add Module to Canvas, placement |
| When a canvas saves, the canvas's saving claim (`claimSaving`) and the rule for edits a closed tab declined (by working digest) | `autosave/autosave-policy.ts`, from `files.autoSave` | the root sessions (flush before close), the canvas panels |
| How an engine refusal and an unsuccessful apply are worded in a notice | `engine/refusal.ts` | save, discard and placement failures |
| What reaches Problems | the package's report fold, read by `diagnostics/problems.ts` | the Problems panel |
| Whether the developer is signed in, organization, team, environment; the environments the selected team's deployments are in, and which the developer may act in | the CLI (`whoami`, `org current`, `team current`, `environment current`; `team list`, each team's `deployments` with its `reader.mayAct`) | the account, the views |
| When the account changed: a change this window makes, or a read that differs from the last one, whoever asked for the read (a focus, an ended `lace` command line, a view's refresh) | `account/account.ts` (`createAccount`, `onDidChange`, `refreshWith`) | the status bar, the registry view, the Stacks tree |
| Which CLI command a `lace` command line that ended in an integrated terminal ran | `vscode/lace-command-lines.ts` (`onDidEndLaceCommand`) | the account, the Stacks tree |
| What the window does for each offer a notice makes (Select Environment among them); sign-in and the picks an offer opens saying their own failure, as the palette's commands do, since a notice's caller only logs a rejection | `features.ts` (`windowOffers`), over `account/account.ts` (`sayingFailure`) | every notice that offers |
| The way out a failure names | `vscode/offers.ts`, by the failure's `reason`, and by the API's code (`apiCode`) for a failure the API decided (`environment_required` and `environment_has_no_deployment` offer Select Environment); the package actions that answer it, by their `answers` (`engine/runner-host.ts`) | every notice of a failed command |
| A slug-bearing row's slug beside its name: the slug only where it differs from the name, in its one-line description (then its markers, joined with ' · ') and in a tooltip's name (`Name (slug)`) | `vscode/slug-beside.ts` (`rowDescription`, `nameWithSlug`) | the organization, team, environment and stack picks, the Stacks tree's stack rows |
| What a settled apply says and offers | `stacks/stack-rows.ts` (`outcomeNotice`) | the Stacks tree's apply |
| Where a cloud connection reaches, in the clouds' own words: the account it is in, by what its cloud calls one (`@lace-cloud/ui/format`'s `accountNoun`) and its id, and the account hosting a cluster, as the CLI's `account` and `host` name them | `vscode/connection-words.ts` (`connectionWords`) | the connection prompt, the Stacks tree's stack rows, the stack pick |
| Which stacks are made from a Registry module's version (`fromModuleVersion`, by the stack's source), and how such a release is named: the module's address and the version as the Registry writes it, the source's `registryVersion` (`releaseWords`); the stack a run names, with the tree a runner plans it from (`stackRef`) | `stacks/stack-rows.ts` | the Stacks tree, the stack pick, Wire and Unwire |
| The inputs of a stack made from a Registry module's version, what an input row says, and Wire and Unwire on them: their `stack update` bindings and runs; every stack `stack list` lists, every page of it (`listedStacks`) | `stacks/stack-wires.ts` (`stackWires`, `stackInputs`, `inputLook`) | the Stacks tree |
| Whose a stack is, in Lace's words: the deployment it lies in, by its team's slug and its environment's name as the stack's document names them (`teamSlug`, `environment`), or the API's words for an administration stack, the organization's own (`ownerWords`); where it lies as `lace stack describe` and `lace stack create` print it, its Team and Environment lines (`placeLines`); the team a command sends now (`selectedTeam`), whose stack `stack create` makes with it (`createsWords`) and what Create Stack says with none selected; every page of a list, 500 a page as the CLI's own read of the teams asks, failing where a page says more follow and names no cursor (`everyPage`) | `stacks/stack-owner.ts` | the Stacks tree, the stack pick, Wire, Create Stack, Create Stack on a version; the account's reads of `team list` (`everyPage`) |
| Create Stack on a Registry module's version: its `stack create` binding and run | `stacks/stack-from-version.ts` (`stackFromVersion`) | the registry sidebar, module detail |
| Which stack of a root a stack command no row names acts on | `stacks/stack-pick.ts` (`pickStack`) | the palette's Preview, Apply and Scan; Import Existing Resources |
| Import Existing Resources on a root | `stacks/import-resources.ts` (`resourceImporter`) | the canvas's source-refused banner, the palette |
| Validate on a root, whatever offers it | `commands/authoring-commands.ts` (`validate`, the palette's Validate) | the palette, the Stacks tree's apply, a notice about a root |

## Engine and sessions

**One engine per window.** `engine.ts` runs one `lace engine` through `@lace-cloud/host`'s `ServerManager`, started on
demand by the first caller. The binary is the `lace` on `PATH`, where the CLI's own install puts it, unless
`lace.binaryPath` names another executable; the manager spawns the value as given, so on Windows the setting names a
`lace.exe` (Node runs no `.cmd` or `.bat` without a shell). VS Code answers an unset setting with the manifest's
default, never the code's fallback, so the two are one value (`src/__tests__/manifest.test.ts`). The engine is spawned
with a stdin pipe the manager holds and exits when it closes, so an extension host that dies takes its engine, sessions
and locks with it. The extension speaks engine protocol 40 (`@lace-cloud/proto`'s `ENGINE_PROTOCOL_VERSION`), the
protocol of the CLI release `LACE_CLI_VERSION` names, and the handshake's protocol version and engine contract
(`ENGINE_CONTRACT`) decide compatibility: `@lace-cloud/host` refuses an engine of another protocol or another contract
with `EngineIdentityMismatchError`, and the message names which side to update, or, for an engine of this protocol built
from another tree, to install the matching CLI release or update the extension. A start the spawn refused (the
`EngineSpawnError` `@lace-cloud/host` rejects with) says where the binary was read from, what happened, and, by its
`code`, how to get past it: a binary that is not found (`ENOENT`), to install the Lace CLI so `lace` is on `PATH` or to
set `lace.binaryPath` to its executable's full path; a `.cmd` or `.bat` binary the spawn refused (`EINVAL`), that
Windows cannot start one directly and to point `lace.binaryPath` at `lace.exe`. Any other failed start says where the
binary was read from and what happened. The extension host reaches the engine through an in-process bridge of its own
(`bridgeCaller` over `serveEngineBridge`), the same typed mapping a webview holds over its bridge. `whenRunning` waits
for a restart that `lace.autoRestart` or the developer starts.

**One session per authoring root, `root-sessions.ts` its only owner.**

- The engine names the session: `acquire(root)` sends the root as VS Code spells it and keys the holder map on the
  session id the engine answers, so two spellings of one directory are one session. The host canonicalises nothing.
- Holders are counted. Only the last release sends `SessionClose`, through `open → closing → closed`: `closing` awaits
  every observer's `flush` (autosave), then re-checks the holders; an `acquire` that arrived meanwhile rejoins and no
  close is sent. `SessionOpen` and `SessionClose` are sent one at a time.
- A hold follows its root across the end of a session's stream: a `failed` end re-opens (`SessionOpen` joins a live
  session), a `closed` end opens a new session; holders hear it through `renewed`. The end comes from the session
  mapping's `source`, never from a host announcement.
- Observers (Problems, autosave) attach to every held session and never hold one. What an observer attached is disposed
  when the root leaves that session (the last release's close, a renewal, `dispose`) or the observation ends.
- **The canvas panel is the one long-lived holder.** It takes its hold when the panel is created, before the page boots.
- **An edit is never made by the last holder.** Every editing entry point that is not the canvas (the change tool, the
  registry's "+", module detail's Add to Canvas, Add Module to Canvas) first calls
  `canvasPanels.ensure(root, {preserveFocus: true})`, then holds the session for its own call.
- One rule per operation, whichever trigger runs it:
  - an edit: `ensure` first, then a hold for the call;
  - Generate and describe: a hold for the call, the root's open session or a new one, no tab;
  - Save: the root's open session only; a root with none holds no unsaved edit, and Save says so;
  - Validate, Convert, Format, Scan, Docs, the stack verbs, the registry reads: no session; they are commands.

**Every command names its working directory** (`commands-mapping.ts`): `at(root)` for a command that reads a module
directory, `anywhere()` (the developer's home) for one that reads none. No invocation carries a session id; the engine
runs a command on the root's session's Workspace when the root has one and on the directory otherwise, and creates no
canvas state. A command run through the engine takes exactly its terminal inputs. The canvas page and the chat's canvas
tool sets run theirs on the session mapping's own `commands` port, whose directory is the root.

**A command's outcome is its document** (`command-outcome.ts`): `{kind: 'result', document, exitCode}` or
`{kind: 'failure', failure}`. A command can render its result and exit non-zero (`module scan` with findings, `module
validate` when Terraform found errors), and that is a result.

**The runner host** is the window's one `createActionRunner` over the home port and one result store. The Stacks tree,
the stack palette commands, Create Stack and Import Existing Resources run the package's bindings through it with a
`RunCtx` naming the root and the stack, the stack with the tree a runner plans it from (`stackRef`); a Registry
version's Create Stack runs its own binding of `stack create`, made with the package's `defineCommand`, over a `RunCtx`
naming neither, and Wire and Unwire their own bindings of `stack update`, made the same way, over a `RunCtx` naming the
stack alone; the binding owns the arguments, the confirmation and
the result folding, and the host draws the store. A binding that declares the root runs in it. What is under way is the store's to say, and the
Stacks view is the one place that asks it whether any command is, through the package's `commandUnderWay`; the host
keeps no count of its own. `onDidTick` tells each tick of the store with the command run the runner's own tick event
names (`ActionRunner.onDidTick`), whose `RunCtx` says which root and stack the tick is about; the runner built again
over a restarted engine tells its ticks the same way. The host runs each binding inside an async context
(`AsyncLocalStorage`) carrying its run, which attributes to the run what names none:

- The arguments a binding leaves to its host come as the runner's form (`onPendingFormChange`). What the run's `RunCtx`
  object was answered before is reused by argument name; the answerer (`vscode/form-answerer.ts`) asks the rest, one
  prompt per argument name: `slug` an input box that opens on the root's directory name as it is, selected, and refuses
  an empty value (which names are slugs is the API's rule, and the CLI refuses one that is none with the API's message;
  a run over no root proposes nothing), `connection` a pick of the connections of the selected team's deployment from `lace connection list`, each connection by its name,
  described by where it reaches in the clouds' own words (`connectionWords`) and detailed by the reason its last check
  gave, on screen while the list is read (a list that cannot be read, or an empty one, closes it, cancels the form and
  says why), `state` an open dialog for one file; any other name cancels the
  form with a notice. A dismissed prompt cancels the form. The host keeps the form the runner handed it last: a form
  superseded by a newer one submits and cancels nothing when its prompts settle. A submit runs in the run's context
  again.
- A run ends once nothing of it is pending: the runner's call, its form, its start after a submit (until the command
  starts, or the runner declines it: a confirmation answered no, or a refusal, which it states through `notify`), and
  each invocation it started. `run` resolves when the runner's call does, with `ended`. A run a trigger starts (Preview, Create
  Stack, a Registry version's Create Stack, Import Existing Resources, a run row's Cancel, a failure's package answer)
  runs under a progress notification
  until it ends (`vscode/run-progress.ts`), titled by its action and what it acts on, the run its target names, else the
  stack, else the root (`runTitle`), the title its prompts carry too. Preview's says it waits for a runner's plan, and
  its Cancel cancels the preview (`Waiting`).
- The window's presenter is told the `RunCtx` of the run a notice is about. A failure's notice offers the ways out its
  reason names, Validate on the run's root among them when that root is under a workspace folder, and after them each
  package action that answers the reason, as the package's `answering` lists them (`import-partial`, Import the rest,
  on `import_residual`; `lock-missing`, Lock providers, on `no_lockfile`). The one chosen runs under a progress
  notification over the failed run's own `RunCtx` object, so it reuses the statefile that run was given. The runner's
  requirement check gates it. The host's own ways out name no reason a package action answers (`vscode/offers.ts`).

## The canvas tab

- `canvas-panels.ts`: one custom editor (`lace.canvas`, a `CustomEditorProvider`) per root, on a `lace-canvas:` document
  named by the root. `ensure(root, {preserveFocus?})` opens it with `vscode.openWith` and resolves once the editor holds
  the session; VS Code also resolves it on its own (a tab restored on reload, Reopen With), and that panel is taken as
  any other. Two `ensure` calls in flight make one panel. A panel opened without focus (a chat tool, a registry add) is
  created beside the text editor the active group holds (`window.activeTextEditor`), so the developer's place stays in
  view, and in the active group when it holds none, where a split would leave an empty group; one opened with focus
  (**Lace: Open Canvas**) is created in the active group, as any editor opens. A panel already open is revealed in its
  own column. The title is the root's name (`rootLabel`: its path in the workspace, the folder's name first in a
  workspace of several folders), and a change of the workspace's folders titles it again; the tab's unsaved marker is VS
  Code's own, from the document, which is dirty exactly while the engine's frames say the session is unsaved, and
  closing a dirty tab asks Save / Don't Save / Cancel. Save is the session's own save (`editor.save`) and returns at
  once on a saved session; Save As is refused. Don't Save (and Revert File) is the engine's Discard:
  `editor.apply([{discard: {expected_working_digest}}])`, naming the working digest the page last reported over the host
  protocol (`digest`), so an edit another holder made since is refused by the engine and never discarded unseen; a
  Discard writes neither `state.lace` nor the Terraform. A session saved another way (the canvas's Save button, a tool)
  clears the tab by `workspace.save` of the document, which writes only the edits the saved frame had: a save that finds
  another working digest writes nothing. VS Code clears a document a macrotask after the save or revert it asked for
  resolves, so the panel also listens to `tabGroups.onDidChangeTabs` and, when the canvas's tab shows clean while the
  last frame says unsaved, tells VS Code the document changed again. No clear is asked for while a save or a revert is
  in flight. A tab closed with unsaved edits ends the autosave claim naming the digest it declined. There is no backup:
  `backupCustomDocument` rejects, so quitting or reloading the window with a dirty canvas shows VS Code's
  backup-failed dialog, and going on discards the edits (the engine holds them, not VS Code). A canvas tab open when the
  window reloads is restored as any editor is, and takes the root's session again; one whose folder left the workspace
  is closed when VS Code resolves it, with no message. A tab whose folder left the workspace while the window runs stays
  open on its session, titled by its directory's full path. The document's URI keeps its drive letter lowercase, as
  VS Code keys a resource, and the panels key a document by the directory it names. `roots` lists every open panel's root,
  focused or not: each is a candidate when a surface names its root.
- The page (`canvas-webview/`) shares one postMessage pair between the engine bridge and the host protocol. It boots with
  the host's `boot` call (the root, the kept arrangement, the picked stack), opens the root's session over the bridge,
  and mounts the canvas package's `App` with its ports: `source`, `editor`, `commands`, `context` from the engine
  mapping, `viewState` from what the host kept, and a `presenter` whose notices and confirmations are VS Code's dialogs
  (`vscode/dialogs.ts`: a modal question, or one input box that returns only the exact typed value). It passes the
  host's two contributions (`canvas-webview/contributions.ts`). **Open source**, a host action on each row of the
  canvas's Diagnostics list, sends the host the row's file, line and column (`openSource`); for a diagnostic that
  names no file, only its place on the canvas, it says so, and for one with no file and no place on the canvas it says
  it names no place on the canvas; the host opens the root's file at that place in the editor beside the canvas, and a
  file it cannot open fails the call with the reason. **Import existing resources**, a host action on the
  source-refused banner's row while the tree is out of lace shape (`requiredContext: ['root', 'needsConversion']`),
  after the package's Convert, with its own `choice` sentence, asks the host to run Import Existing Resources on the
  panel's root (`importResources`), which answers once the import's run has ended.
- A notice from the page is the shared notice of `vscode/offers.ts`: a failure the canvas's own commands hit (its toolbar's
  Convert stopped at Terraform it cannot represent) offers the ways out its reason names, and Validate validates the
  panel's root with the palette's Validate. After them it offers each package action that answers the failure
  (`failureAnswers`), run through the window's runner over a `RunCtx` naming the panel's root, under a progress
  notification: the canvas's Validate of a tree a Run refuses for keeping no lockfile (its `runRefusal`, `no_lockfile`)
  offers **Lock providers**, the package's `lock-missing`, `module lock` in that root.
- The page's `editor` is the mapping's, its Generate telling the host what the package reads of the tree a Generate
  that succeeded wrote (`generatedTree`: the files it changed and removed, how many it left unchanged, whether the tree
  changed) as `generated`; the host shows the notice Lace: Generate ends with, **Show Changes** opening Source Control.
- A pick of the root's stack reaches the page as an event and replaces only `context.stack`, so the canvas keeps its
  runner; a `tick` (the Stacks tree read again for what may have changed the root's stacks, or a run about the root
  ticked) re-reads what the canvas reads through its result store (the badges).
- When the hold's session is opened again after an end, the panel serves a new bridge and assigns new HTML; every
  document carries a fresh nonce (`vscode/webview-html.ts`), so the page reloads and boots again through its one path.
- The panel takes its webview once, when it is created: the engine can still answer a page after its tab closed, and
  that answer, posted to the closed webview, goes nowhere.
- A directory with no top-level `.tf` opens editable, on the empty module: the module starts on the canvas, and its
  first Generate writes its first `.tf` files. In a workspace where no directory holds Terraform and no canvas is open,
  Open Canvas from the palette opens the canvas of the workspace's folder, the developer's pick in a workspace of
  several folders. The extension writes no source file: Generate, Format, Convert and Import Existing Resources are the
  CLI's writers.
- The page reports its focus, which `onFocusChange` autosave reads. The canvas package's keymap handles its own keys;
  the extension contributes no keybinding.
- The page follows VS Code's theme (`webview/theme.ts`): `data-theme` on `<html>`, which the canvas's design tokens
  read, is `high-contrast-light` while `<body>` carries `vscode-high-contrast-light`, `high-contrast` while it carries
  `vscode-high-contrast`, `light` under `vscode-light` and `dark` otherwise, and a theme switch, a change of that class,
  sets it again. Each mapped theme is one the pinned `@lace-cloud/design-tokens` `THEMES` declares (held by
  `theme.test.ts`). The registry pages are drawn from VS Code's own `--vscode-*`
  variables and read no `data-theme`.

## Protocols

`src/protocol/` holds the two webview ↔ host protocols; both bundles import them, so the wire cannot drift. A frame from
the other side is untrusted and parsed out of `unknown` before a field is read.

- **The envelope**: every canvas-panel message is `{ch: 'engine', frame}` or `{ch: 'host', frame}`; `splitChannel` gives
  each protocol a port of its own over the one pair. The engine frames are `@lace-cloud/proto`'s bridge frames.
- **The host protocol** (`host-protocol.ts`): calls from the page `boot`, `confirm`, `openSource` and
  `importResources`; notices from the page `arrangement`, `notify` (with the failure document of the command it is
  about, when there is one), `focus`, `digest` (the working digest of the frame the page last drew, which a Discard
  names), `generated` (what the package reads of the tree the canvas's own
  Generate wrote, `generatedTree`); events from the host `stack` and `tick`.
- **The registry protocol** (`registry-protocol.ts`): the host sends the page its whole state (`{op: 'state', state}`);
  the page says what the developer did. The registry pages reach no engine.

## Registry sidebar and module detail

- `registry-reads.ts`: `registry list --axis module --limit 500`, `registry get`, `registry describe`, `org current`, each
  in the home. The sidebar reads once, unfiltered, and the page filters as the developer searches and picks categories; a
  row's versions are read on expand. The view shows loading at once, and has the account read itself first
  (`refreshWith`, see Account), when it is first shown, becomes visible again, or Refresh Registry or Retry runs: a
  change that read finds is announced and the view reads the registry on the announcement, else it reads the registry
  itself. It also reads again at each change of the account, made in this window or found outside it.
- The sidebar's states come from a failed list's `reason`: `unauthenticated` → Sign In, `no_organization` → Select
  Organization, anything else its message with Retry; a refused list or organization read is written once to the "Lace"
  Output channel. An empty registry shows "No modules are published yet" with the publishing guide link the list itself
  carries.
- Module detail (`module-detail.ts`, one panel per module): `registry get` for the README and versions, `registry
  describe` of the shown version for the interface (it downloads and certifies the version, so it settles later and can
  be refused). Tabs: Details, Interface, Versions, Examples.
- Placement (`place-module.ts`): `nameRoot` (in a workspace with no module, the workspace folder the module starts in),
  `ensure` without focus, a hold for the call, one `place_module`. A refusal is read by its reason: `unauthenticated`
  offers Sign In; `not_lace_form`, `hash_mismatch`, `registry_unavailable`, `not_found`, `version_not_found`,
  `forbidden` are named with the module (any other reason as "the engine refused it"), and **Show Details** writes the
  engine's full message to the "Lace" Output channel.
- A version's status is the registry's own (`registry list`'s row `status`, `registry get`'s `versions[].status` and
  `latest.status`), and only `deprecated` marks it. `VersionLabel` draws a version with the word **Deprecated** after
  it (`DEPRECATED`, `isDeprecated`; one `deprecated-mark.css` rule in both pages' stylesheets) on a row, among its
  versions, in module detail's header, Details (`Latest Version`: the page's own `registry get`'s `latest` once it has
  loaded, else a dash) and Versions; a row's label shortens with an ellipsis and never the version beside it. Where a
  name is read or picked, `versionTitle` says `v0.4.0 (Deprecated)`: the "+" titles, the Add Module to Canvas pick,
  the usage example, the placement's progress notification, status-bar message and warning. A deprecated version places
  as any other: the host takes its status with `statusOf`, in the one `placement` read of the row (the row's, else the
  one of the versions its sidebar read or its detail's `registry get` lists) and hands `place` that status, which names
  the version with `versionTitle`, while the engine is sent the module and its version alone. After a deprecated
  placement, once the module is added and the root's session released, a warning follows the added line (`addedLine`,
  the status bar's too) with one sentence: `newestPublishedNote` from the `latest` of the sidebar's versions read or
  module detail's own `registry get`, else one `registry get` read by the placement, then "place that one instead."; "No
  newer version is published." when there is none; or "Lace could not read the newest published version." when the read
  failed, which is logged once and offers Show Details on the "Lace" Output channel as a refusal does. The status bar
  says only that the module was added. Module detail shows the `.error-banner` "This version is deprecated." above its
  tabs, with the same note.
- Favourites and recently used (five) are keyed on the module's address, `author/name/system`, so a new version keeps its star.
- A system is headed, sorted and searched by its cloud's name as the cloud spells it, for every cloud Lace connects
  (`@lace-cloud/ui/format`'s `providerLabel`: "Akamai Cloud" for `linode`, "Google Cloud" for `gcp`, "Cloudflare" for
  `cloudflare`; any other system as it is spelled), and drawn as written, never transformed to capitals; module
  detail's header, Quick Reference and usage example name it the same way.
- **Create Stack** on a row, on each of its other versions and in module detail's header (`createStack`, a version)
  makes a stack from that version (`stacks/stack-from-version.ts`): `lace stack create <slug> --source-module
  module/<author>/<name>/<system>@<version>` through the window's runner, under a progress notification titled by the
  version, the form asking for the slug and the connection as Create Stack's does. The stack lies in the selected
  team's deployment: the team `team current` reports is read before the run, and the run's title, which its progress
  and both prompts carry, says whose stack it makes (`createsWords`: "Create stack in team platform from …"). Its
  notice says the stack was created and where it lies by the stack the CLI answers, never by the team read before the
  prompts: its Team and Environment lines as `lace stack create` prints them (`placeLines`: "Created stack edge (Team:
  platform, Environment: production)"), so a stack created is always said. Its tick reads the Stacks tree again. A
  create the CLI or the API refuses is their notice, and a read of the create's own that fails, or a run that
  rejects, is the shared notice of `vscode/offers.ts` with the ways out its reason names, never a line in a log
  alone; the Stacks view's Create Stack says a failed read of the selection the same way.
- **With no team selected Create Stack creates nothing**, on a version or on a root. `stack create` then asks for a
  stack of the organization (kind `administration` in the API: the one stack that administers a cloud account),
  which only an org admin creates, on a cloud account's own connection whose setup grants administration, from a
  published module release alone. The API refuses one on any deployment's connection (a stack of the organization
  deploys through an account's anchor) and from any other source (`source_not_admitted`), and
  `connection list`, which the connection prompt reads, never holds an account's own connection: `account list`
  lists them, with each one's `administration`, and the canvas package binds no document of it, so the extension
  cannot read it. So each Create Stack reads `team current` first and, with none selected, says before it asks
  anything why it creates nothing (`stacks/stack-owner.ts`): on a root, that a stack of the organization runs a
  published module release, never a directory; on a version, that it deploys through a cloud
  account's own connection, with the `lace stack create <slug> --source-module <release> --connection` command
  that creates one from an id `lace account list` lists, and that only an org admin creates one. Each is the shared
  notice of `vscode/offers.ts` with one offer, **Select Team** (the `selectTeam` offer, the account's team pick,
  which no failure's reason names); the create is not run again after the pick. Sign In and a pick an offer opens
  (Select Team, Select Organization) say their own failure with the ways out its reason names, as the palette's
  commands do (`features.ts`, `windowOffers`).
- Add Module to Canvas (`add-module.ts`) is a pick of the module axis, on screen while `registry list` is read; a list
  that cannot be read closes it and says why with the ways out its reason names (and is written once to the "Lace"
  Output channel), and an empty registry closes it and offers the publishing guide the list carries. The module
  picked is placed as the sidebar's "+" places it.

## Stacks tree

- `laceStacks` lists the current root's stacks (`stack list --source <root>`), each with its ten latest runs
  (`run list --stack`), and after them, under one **From the Registry** row, expanded, the stacks made from a
  Registry module's version, which no directory deploys and `--source` never lists: every page of `stack list` read
  with the root's, kept by their source (`fromModuleVersion`). Their rows act as any stack row; selecting one picks
  nothing for the root, whose canvas badges are its own module's. A stack row says its slug where it differs, whether
  it is picked, the module release it is made from, where its connection reaches (`connectionWords`), its drift and an
  apply under way; its tooltip names its connection, and who the stack shares outputs with (`sharedWith`: each
  deployment by its team's slug and its environment, the outputs it may read and since when, as `stack describe` lists
  them under Shared with) where it shares any. The root follows the active canvas (one whose folder is open) and the active `.tf` editor;
  **Show Stacks of a Module** picks it, and is in the view's title bar while more than one root is a candidate (the
  context key `lace.stacks.choice`, set on each read of the tree). The view's description names it (`rootLabel`),
  then whose stacks the lists are of. A change of the workspace's folders reads the tree again, and a root whose
  folder left the workspace is dropped and found again.
- The lists are those of the selected team's deployment, the one in the selected environment or the team's only one,
  and the description names that team (`team current`, read beside the lists). With no team selected `stack list`
  refuses nothing and lists the organization's: the stacks of every deployment the developer reads and, for an org
  admin, the administration stacks, the organization's own. The view then reads `org current` beside the lists and
  the description says `organization <slug>`. Each stack row names whose it is from the stack's own document
  (`stacks/stack-owner.ts`, `ownerWords`), never from a read of its own: the deployment it lies in, by its team's slug
  and its environment's name (`<team> (<environment>)`), or "Belongs to the organization", the words the API's
  document declares on a Stack's `deploymentId` for a stack in no deployment (`x-null-words`). The stack pick and
  Wire's pick of a stack say whose each stack is the same way.
- A stack made from a Registry module's version is named in every `RunCtx` the tree builds with the tree a runner
  plans it from, that version (`stackRef`, its `planTree`), so the package's bindings take its way: Preview and Apply
  run it with nothing read from the root. Its row lists, before its runs, **Inputs** (`stacks/stack-wires.ts`):
  each input its version declares, as `registry describe` of the version reads it, the version named as the Registry
  writes it (the source's `registryVersion`; the source's `version` is the terraform form, which the Registry does not
  resolve), read once per version while the window runs (a read that failed is read again at the next ask, and says why
  above the inputs the stack wires or has not applied yet), with the output it is wired to (`wires`), said from where
  the stack's document says the input reads it (`wiredFrom`) in `stack describe`'s words (its `wiredInputWords`):
  `wired to <team>/<slug>.<output> (<environment>)`, the upstream's slug alone for an administration stack,
  ` (not shared with this deployment)` after it while the stack's deployment may not read that output, and
  `wired to <stack id>.<output> (the stack no longer exists)` for an upstream whose record is gone; or
  `set on the stack` (`variables`), then, by name, each
  input the version does not declare that the stack wires or has not applied yet. An input the stack holds otherwise
  than its last apply carried (`unappliedInputs`) says `, not applied yet` after its wire or its value, and
  `removed from the stack, not applied yet` where the stack neither wires nor sets it, each in `stack describe`'s
  words. An input row's `contextValue` is `laceInput`, then `wired` while it is wired; **Wire**
  (`lace.stacks.wireInput`) is on every input and **Unwire** (`lace.stacks.unwireInput`) on a wired one alone
  (`__tests__/manifest.test.ts` reads both against each input row's state). Wire picks the stack whose output the input
  reads among every page of `stack list` (`listedStacks`), nothing filtered but the stack itself, then the output among those `output list --stack`
  lists, or asks for the output's name when it lists none (a stack that has not applied, whose wire a plan checks), and
  runs `stack update <stack> --wire <input>=<stack id>.<output>`; Unwire runs `stack update <stack> --unwire <input>`;
  each through the window's runner under a progress notification ("Wire <input>: <stack>"), over a `RunCtx` naming the
  stack alone, in the home. Wire's notice names the stack the CLI answers and the upstream with its output as the input
  rows name a wire's upstream (`wiredWords`: "Wired zone_id of platform/dns (production) to platform/zone.zone_id
  (production)"; the slug alone for an administration stack). What the CLI or the API refuses (a loop through the wires, an input set on the stack,
  an output the applied state does not hold or its deployment does not share) is their notice. Each edit's tick reads the tree again, as an apply's does;
  a read that finds a stack's wires, where they read from, values, inputs not applied yet or version changed redraws its Inputs row, the one
  object the tree keeps for it while it holds the stack's row.
- A run row is labelled by its kind and id, and described by its status in the words of its kind as `run list` prints
  them (`statusWords`: "auto-applying", "auto-destroying" for a destroy), never the code, then, once it is planned,
  its plan as the Plan line writes it (`@lace-cloud/ui/format`'s `planLineText`: "1 to import +3 ~1 −1", "no
  changes"), as `lace run get` prints it; its tooltip says the same words, and its icon is read from the status code.
- Row actions are the canvas package's bindings run through the runner: `preview`, `apply`, `scan` on a stack,
  `follow-logs`, `run-cancel` on a run; Open in Portal opens the URL the CLI gave the run. Cancel runs under a progress
  notification titled by the run ("Cancel: <run id>") until its run ends, and ends with the package's notice: the run's
  status as `run cancel` reports it, or the failure's message. A run row's `contextValue` is a list of tokens:
  `laceRun`, then `ended` when its `run list` document carries a `completedAt` and `running` when it carries none, then
  `portal` when the CLI gave the run its page. Each run menu entry's `when` matches a token: Cancel Run `running`, Open
  in Portal `portal` (`__tests__/manifest.test.ts` reads every one against each state a run row draws). A run action
  invoked with no run row says it acts on a run of the Stacks view and runs nothing. The tree opens no session: the
  stack commands run the Terraform on disk. From the palette, Preview, Apply and Scan Stack pick a stack of the named
  root with the one stack pick (`stacks/stack-pick.ts`). A refusal of a stack command names the root its run was over,
  so `no_certification` and `stale_certification` offer Validate on it.
- Selecting a stack deployed from the root picks it for its root (`root-state.ts`), and the root's canvas draws its badges; the tree redraws
  the row picked before and the row picked now, the objects `getChildren` gave (VS Code redraws an element by identity,
  and names each by its id: a stack by its root and id, a run by its stack and id, so a menu opened on a row before a
  redraw names the same row after it). VS Code drops what it holds under a row it redraws, and every row when it redraws
  the whole tree, until the provider answers its ask again, and a row's menu command chosen in that time arrives with no
  row: so the tree reads first and tells VS Code to redraw once it holds the answer, and answers VS Code's asks from
  what it read (the stacks, and the runs of each stack VS Code has asked runs of, read again with them, a stack asked
  for while a read was under way among them); a read started later supersedes one under way. A read's answer redraws the
  whole tree only when it names another root or other stacks (which, in which order, and which are made from a
  version); else it redraws the rows VS Code
  holds whose look or runs it changed, each kept as the object VS Code holds with its stack as the read found it, and a
  read that changed nothing redraws nothing, so no row loses its element. Only what may change the list reads it whole:
  a tick, a change of the account, a `lace` command that ended in an integrated terminal and that the CLI declares
  more than a read (`COMMANDS[path].effect`; `lace stack destroy` among them), a change of the workspace's folders, a
  change of the root the view names, and the view shown again and Refresh Stacks, which draw the view's progress at
  once and have the account read itself first (`refreshWith`, as the Registry does): a change that read finds reads
  the tree through the announcement, else the view reads it itself, and either way the tree is read and the canvas
  ticked once. A stack row whose look changes with the runner's store (an apply of it started, reached a stage or
  settled) is redrawn at once, and again once its stack's runs are read; any other change of the store redraws
  nothing. The tree and the root's canvas badges read the same facts, so one
  invalidation serves both: each read for what may have changed the stacks (all of these but a change of the folders or
  of the root, which change no stack) ticks the canvas of the view's root once, and each tick of the runner's store (a
  run started or settled, a scan or a cancel done) ticks the canvas of the root that run was about too, its
  `RunCtx.root` as the runner's tick event names it, whatever the tree ran since; a canvas both name ticks once. The
  view draws its progress while a read of the whole tree is under way (the view shows the tree it holds until the read's
  answer is held; a read reads the runs of every stack it holds runs of at once) and while the package's
  `commandUnderWay` reads a command under way in the store (the run slot's run, the preview slot's preview, or a
  command's running mark, by the target it runs on), and ends it when neither is; a follow of a run's logs is a
  subscription, not a command under way, and draws none.
- An apply runs under a cancellable progress notification; every `log` line, the Preview Advisory included, goes to the
  stack's Output channel `Lace: <slug>` (`run-output.ts`), which Follow Logs writes to as well. When it settles, each
  provider version its Run ran under an organization's admission (the result's `run.providers` with an `admission`)
  is written there after its lines, as `lace run get` prints it (`admittedLines`). Its notice offers the
  ways out its failure names; `no_certification` and `stale_certification` offer **Validate**, the palette's Validate
  on the root that apply ran in, whose report lands where the palette's does. After them it offers each package action
  that answers the failure's reason (`failureAnswers`, as a notice of the window's runner does), run over the apply's
  own `RunCtx` under a progress notification: `no_lockfile` offers **Lock providers**, `module lock` in the apply's
  root, whose notice names the lockfile it wrote. An apply held for approval says what the Run waits on, from the change
  request its gate event carries, in the words and lines the CLI carries beside each code (`stateWords`,
  `shownStateWords`, `deciderWords`, a record's `line`), never a state's code: the change request and its state, each
  requirement with its state and its decider, and each record a change-management system keeps; each record that carries
  its reference and its page is offered as **Open <system> <reference>**, the system named in the words the CLI carries
  (`systemWords`), which opens that page. A preview opens as a read-only `lace-preview:` document once its plan lands:
  each part as `lace stack preview` prints it and its JSON carries it (`plan.human`, `resolution.human`,
  `advisories.human`, `planTree.human`), composing none: the plan as its Plan line and the resources it changes; the
  gate's resolution; the Advisories; and the tree a Runner planned it from. The document is set to the language
  `lace-plan` as it opens; the manifest contributes that language with no file of its own and with `editor.wordWrap` on, so its lines wrap.
- When the view names no root, the context key `lace.stacks.state` selects the welcome view by the reason `findRoot`
  gives (`rootlessState`): `noFolder` (Open Folder, VS Code's own `workbench.action.files.openFolder`), `noModule` (Open
  Canvas starts one), `severalModules` (Choose Module). When the stacks cannot be listed, or a read of the tree fails at
  any step before that (the workspace's search for Terraform, finding the root), it holds no stack for the root the read
  was for and selects the welcome view by the failure's reason: `signedOut`, `noOrganization`, `noStack`,
  `failed` (the error's text, with Retry). Every welcome but the one shown before the first read offers exactly one
  action, a contributed command or one of VS Code's own; welcome text holds no inline code, which VS Code draws with its
  backticks. The tree does not offer `lace stack destroy`; it is a terminal command.
- `noStack`'s action is **Create Stack** (`lace.stacks.create`, not in the palette): the package's `create` binding
  run through the runner over the view's root, under a progress notification until its run ends, titled, as its
  prompts are, with whose stack it makes (`createsWords`, from the team `team current` reports before the run):
  "Create stack in team <team>: <root>"; with no team selected it creates nothing and says why (above). While the
  root has no stack and stacks made from a version fill the view, the view's title bar offers it too.
  The binding reads `stack validate` over the root first, and only a root the CLI accepts raises the runner's form,
  which asks for the slug, proposing the root's directory name, and the connection, one of the selected team's
  deployment's; the
  package's notice says "Created stack <slug>", naming no team, and its tick reads the tree again, which lists the
  stack. A refusal is the CLI's, by its reason,
  through the offers (`not_git_repository`, `no_origin_remote` and `no_commit` say the CLI's message), and comes before
  the form asks anything; a create the API refuses says the API's message as the CLI ends on it.
- The one stack pick (`stacks/stack-pick.ts`) lists `stack list --source <root>`, each stack saying whose it is,
  and is on screen while the list is read; a list that cannot be read closes it and is shown with the ways out its reason names, and a root with no stack
  closes it and says "No stack is deployed from <root> yet. Create one in the Stacks view." No pick is shown empty.
- **Import Existing Resources** (`stacks/import-resources.ts`) is a stack command the host draws: the canvas's
  source-refused banner offers it beside Convert on the panel's root, and **Lace: Import Existing Resources**
  (`lace.importResources`) on the root `rootToAct` names; never on the canvas's toolbar or a stack row. It picks the
  stack with the one stack pick (a root with no stack stops there), saves the root's dirty `.tf` editors as Convert
  does, the CLI declaring `module import` a rewrite (`saveBuffersBefore`), then runs the package's `import` binding over
  `{root, stack}` under a progress notification ("Import existing resources: <stack>") until its run ends; the form asks
  for the statefile. The package's notice says what the import did, then, at warn, the comments of the tree it did not
  keep, in the CLI's words (the package's `commentsNotKept`), and an import that stopped at `import_residual`
  offers Import the rest over the same run's context. Nothing detects a statefile and nothing filters the stacks by
  their state: the CLI refuses a stack that holds state (`stack_has_state`).

## Module commands

`commands/authoring-commands.ts`; every command acts on the root `nameRoot` names and says which. With nothing pointed
at, the candidates are the directories that hold Terraform and the roots of the canvases open, focused or not (a canvas
whose folder has left the workspace is under no open folder, and is none); the sole candidate is named without asking, and among several the developer picks. When none is named, `rootToAct` says why by
the reason `nameRoot` gives (no folder is open; no directory holds Terraform and no canvas is open; several are
candidates and the sources have no pick to ask; the folder pointed at is outside the workspace, or is or is inside
`.terraform` or `.lace`, which is not a module directory), and a pick the developer dismissed says nothing. The stack
palette commands (Preview, Apply, Scan Stack, Show Stacks of a Module) and Import Existing Resources name their root the
same way. Open Canvas and
placement name theirs over `startingSources`, whose `start` asks which workspace folder a module starts in where there
is no candidate (a workspace of one folder is not asked); every other surface's sources have no `start`, so a module
command in such a workspace says there is no module: an empty tree has nothing to validate. The Stacks view finds its
root with `findRoot`, which asks nothing, and shows why it found none by that reason's state.

- **Save** and **Generate** run `canvas-operations.ts`, the same functions the chat tools run. Generate first saves the
  root's dirty `.tf` editors, holds the session for the call with no tab, shows its progress by the stage the engine
  reports (the package's `GenerateStage`), and ends with what it did to the tree as the package reads its success
  (`generatedTree`; `generated`: the files it changed, the source tf it removed, and how many of the files it wrote it
  left unchanged, with **Show Changes**, which opens Source Control, the notice the canvas's own Generate ends with too;
  a Generate that left the tree unchanged says nothing changed and offers nothing) or the engine's refusal (an unsaved
  canvas offers **Save**).
- **Validate**, **Format**, **Scan**, **Lock Providers** (`lace.lockModule`) and **Generate Docs** run `module
  validate`, `module fmt`, `module scan`, `module lock`, `module docs` through `commands.at(root)`, with no session.
  Scan says the tool that ran at the version the CLI reports (its result's `tool`); Lock Providers says what the package
  says of a lock (`lockNotice`: how many providers it pinned, in which lockfile, to commit beside the tree) for the root
  it names. **Convert Module** (`lace.convertModule`) runs `module convert` the same way and reports as Validate does,
  naming the lockfile its lock of the tree wrote (the package's `lockedIn`), with no confirmation (the canvas action has
  none); an open canvas picks the rewritten Terraform up live. When the package reads the tree's providers as not locked
  (`lockFailed`), the report says so in the package's words (`DID_NOT_LOCK`) at warn, wherever it lands, and offers the
  package's **Lock providers** (`LOCK_LABEL`) on the root. The comments of the tree a Convert did not keep (its
  `droppedComments`) are said last, in the package's words, the CLI's (`commentsNotKept`), at warn, wherever the report
  lands: Problems holds none of them, so **Show Report** is offered beside a report left to Problems too, and writes
  them after the report's diagnostics as the CLI's report prints them (`commentsNotKeptReport`); the extension words
  none itself. Format and Convert are the commands the CLI declares rewrites
  (`COMMANDS[path].effect`): they write the root's Terraform, so they first save its dirty `.tf` editors
  (`saveBuffersBefore`), as Generate does; Validate, Scan, Lock Providers (a write: it writes the lockfile beside the
  tree) and Generate Docs read the files as they are on disk, as in a terminal. A Validate whose tree a Run refuses (its
  `runRefusal`: `no_lockfile` for a root that keeps no lockfile) says the refusal's message after its report at warn,
  wherever the report lands, with the ways out its reason names and each package action that answers it
  (`failureAnswers`), run through the window's runner over a `RunCtx` naming the root, as a canvas page's notice offers
  them: **Lock providers**, `module lock` in the root. One operation behaves the same by every trigger: the chat's
  validate tool and the canvas's Validate read the disk too, and a read writes nothing into the tree (a save before it
  would, and with saved but ungenerated canvas edits it would raise the conflict unasked).
- A report reaches Problems when this window holds the root's session (`operations.held`, which reads each held session's
  path back as the root it names and compares roots; the engine publishes the result to the session);
  otherwise it is the command's result: a notification with the verdict, when the run reached one (a tree Lace's rules or
  the parse refuse has none, and its diagnostics are its outcome), and **Show Report** writes each diagnostic with its
  file and line to the "Lace" Output channel. What Problems cannot hold (providers a Convert did not lock, the refusal
  a Run meets that a Validate names, the comments a Convert did not keep) is said beside a report left to Problems.
- A failure is the shared notice of `vscode/offers.ts`, with the ways out its reason names: `tool_missing` names the
  tool with **Install** on the URL the failure carries; `source_refused` (a Convert stopped at Terraform it cannot
  represent as written) offers **Validate** of the same root, whose report names what is refused; `not_git_repository`
  offers nothing, its message says to run `git init`. A notice that names the root a failure is about offers Validate on
  that root: a module command's, a canvas page's, an apply's, and a notice of the window's runner, whose run's `RunCtx`
  names it. A canvas page's notice and the palette's Validate of a tree a Run refuses offer, after them, the package
  actions that answer the failure, over a `RunCtx` naming the root. Validate and Convert run through the commands
  mapping, not the runner: the package's bindings for them hand the presenter a verdict line and no document. Generate
  Docs opens the markdown in an untitled editor and writes nothing into the tree (a README beside the `.tf` would move
  the tree's hash).

## Problems

`diagnostics/problems.ts` observes every held session and keeps one `DiagnosticCollection` per root. It only maps: which
report is current, which diagnostics are duplicates and what a document means are the package's (`foldReport`,
`currentReport`, `reportDiagnostics`, `diagnosticsOf`), the same fold the canvas runs, so a report the canvas drops leaves
Problems with it. A result the session published before the observer subscribed is replayed to it. A diagnostic's file
is root-relative and joined to the workspace folder's own URI; no line is line 1, and a diagnostic that names no file
(located in the graph, or a command's failure) is skipped: it stays on the canvas.
Entries clear when the session ends.

## Autosave

`autosave/autosave-policy.ts` maps `files.autoSave`, read per workspace folder, onto the package's `autosave` primitive,
attached once per held session: `off` attaches nothing; `afterDelay` saves `files.autoSaveDelay` after the latest edit;
`onFocusChange` flushes on the page's blur, the window's blur, and an edit applied while the page has no focus;
`onWindowChange` flushes on the window's blur. Under every mode but `off`, the last release and `deactivate` flush
before the session closes, with the session's own save. A root with a canvas open (`claimSaving(root, save)`) keeps its
folder's policy, and its timer and triggers save through `workspace.save` of the canvas's document, so VS Code clears
the tab and a session saved once is not saved again by VS Code's own `files.autoSave`. A tab closed with unsaved edits
ends the claim, before it releases its hold, naming the working digest the session holds (the edits the tab declined, and any another holder made since): the keeper attaches no autosave to
that session until a frame carries another digest, so neither the last release nor, in a session another holder (a chat
tool) keeps, a timer saves them. A change to the setting re-arms every attachment. There is no `lace.autoSave` setting.

## Account

`account/`: Sign In runs `lace login` (the confirmation code shown once with Copy Code, the page opened once, under a
cancellable progress notification); Sign Out runs `lace logout`. Each ends credentials the machine held, and its notice
says, after a frame of its own (who signed in and that the credentials held before are replaced; that the credentials
are removed), what became of their API key, one reading of the result's key revocation for both (`keyFate`: its
`revocation`, and `detail`, why it was not revoked); while the key may still be live (the result names the portal page,
`portalUrl`, where it is revoked) the notice is a warning whose Open Portal opens that page.
Organization, team and environment are the CLI's: `org list`, `org use`, `team list`, `team use`, `team clear`,
`environment use`, `environment clear`, `org current`, `team current`, `environment current`, all in the home. Each
pick is on screen at once and fills when its read settles (`vscode/pick.ts`). Selecting an organization goes on to its
team: the team pick opens as the organization is saved, its read `org use` then the teams, listed and saved with
`--org` naming the organization just picked, so the saved team is that organization's even while `LACE_ORGANIZATION`
sets another. Beside the teams the pick offers the organization itself, **No team** (described "commands act in the
organization", `team clear`'s words, and marked current while no team is selected), which runs `team clear`, with the
same `--org`: commands then act in the organization. An organization with no team closes the pick and says teams are
created in the portal, with Open Portal on the page `team list` names (`createUrl`). A team pick dismissed while the
organization is saved still announces the saved organization.

A team holds at most one deployment in each environment, and `team list` names each team's deployments, each by its
environment and whether the developer may act in it (`deployments`, `reader.mayAct`); every page of `team list` is
read (`everyPage`), for the team pick, Select Environment and the status bar alike. The environment pick offers a
choice while the team's deployments are in more than one environment, or while its one deployment is in another
environment than the one `environment current` reports, which every command of the team would be refused in
(`offersChoice`). A team picked goes on to the environment pick, with the same `--org`, wherever it offers a choice:
one whose deployments are in more than one environment opens it as the team is saved; any other is asked once the
team is saved and `environment current` read, since `team use` keeps the saved environment. Select Environment
(`lace.selectEnvironment`) reads the selected team's deployments from `team list` and lists the environments of those
the developer may act in, as the API's `environment_required` refusal offers them, beside **No environment**
(described "commands name no environment", and marked current while none is selected), which runs `environment
clear`; an environment picked runs `environment use`. With no team selected and an environment saved, it offers **No
environment** alone. Otherwise it saves nothing and says why: no team selected, a team the list does not name, a team
with no deployment yet (an org admin makes one in the portal), or a team with one deployment, named by its environment,
which commands act in. Each pick says so when `LACE_ORGANIZATION`, `LACE_TEAM` or `LACE_ENVIRONMENT` sets what it
saves, naming the variable alone, as `environment current`'s help names its source: the saved choice applies once that
variable is unset.

The status bar item shows the selection: `<organization> · <team> · <environment>` once each is chosen; the
organization alone while no team is selected, when its tooltip's team line says `No team selected: commands act in
organization "<slug>"`, and `<organization> · environment <environment>` while an environment is saved with it; `<organization> · <team>` while the team has one deployment, the deployment its tooltip names
by its environment; and `<organization> · <team> · choose an environment` while the team's deployments are in more
than one environment and none is selected. It reads the selection, then the selected team's deployments from `team
list` beside it; a list that cannot be read (signed out) leaves the selection shown alone, and only the newest read
draws the item. Its click runs Select Organization while no organization is selected, Select Environment while an
environment is still to be chosen, else Select Team. The account's one change event (`onDidChange`) fires after each
sign-in, sign-out or saved selection this window makes, and when a read of the account differs from the last one, the
first read after a failed one included. A read is who is signed in (`whoami`'s user, or the reason its failure gives)
and the selection (`org current`, `team current`, `environment current`); `lace logout` clears only the credentials,
so the selection alone cannot see it. The account is read when the window starts, after each change made here, when the window regains focus (a terminal
or another window outside it), when a command line running `lace` ends in an integrated terminal with shell integration
(`window.onDidEndTerminalShellExecution`, read by `vscode/lace-command-lines.ts`), which changes no focus, and when a
view's refresh asks: `refreshWith(refresh)` reads the account and, when the read found a change, announces it and leaves
the redraw to the listeners, else runs `refresh` (the Registry's first showing, showing again, Refresh and Retry; the
Stacks view's showing again and Refresh Stacks). The status bar, the registry view and the Stacks tree read again on the
event, each by its plain refresh, never by `refreshWith`. Nothing is cached but the last read. A failed account command
offers the way out its reason names (`vscode/offers.ts`).

## The chat tools

The extension contributes tools to VS Code's own chat and nothing else: no chat view, no participant, no MCP server, no
model of Lace's. The tools run in the developer's own model; what each one sends over the network is stated once, in
the README ("The tools run in your own model"), and is what the CLI command the tool runs does in a terminal. The tool
sets are chat-core's (`canvasTools({source, editor, commands})` and `moduleTools({commands})`), each tool a schema and
a handler on chat-core's one tool contract.

| Tool | Reference | Runs |
|---|---|---|
| `lace_change_module_canvas` | `#laceChangeModuleCanvas` | `ensure` without focus, then a hold for the call; each change one `ApplyAction` |
| `lace_describe_module_canvas` | `#laceDescribeModuleCanvas` | a hold for the call, no tab |
| `lace_save_module_canvas` | `#laceSaveModuleCanvas` | Save's rule: the open session only |
| `lace_generate_module_terraform` | `#laceGenerateModuleTerraform` | Generate's rule: dirty `.tf` editors saved, a hold for the call, no tab |
| `lace_validate_module_terraform` | `#laceValidateModuleTerraform` | `module validate` in the root, no session |
| `lace_search_module_registry` | `#laceSearchModuleRegistry` | `registry list --axis module` in the home, no session |
| `lace_describe_registry_module` | `#laceDescribeRegistryModule` | `registry describe` in the home, no session |

**The adapter** (`tools/lm-tools.ts`) adds what only VS Code knows:

- the `root` input every tool requires: the module directory's path in the workspace (`.` for a folder itself, the
  folder's name first in a multi-root workspace) or its absolute path, `\` separating as `/` does, so a path spelled as
  Windows spells it names the same directory; named as a directory pointed at is (`placeOf`): any directory there under
  a workspace folder that is not, and is not inside, `.terraform` or `.lace`, one with no Terraform yet included, where
  the canvas tools start a module; any other is an error listing the directories that hold Terraform and the roots of
  the canvases open;
- the reference name, the tool's name in camel case;
- the manifest's `languageModelTools` entries, generated from the tool sets' schemas (`canvasToolSchemas`,
  `moduleToolSchemas`, chat-core's data, read with no ports): `pnpm manifest:tools` writes them, and
  `__tests__/lm-tools.manifest.test.ts` fails on any hand edit. No entry has a `when` clause.

Registration is feature-detected: where `vscode.lm.registerTool` is absent the extension activates without its
tools. No tool returns `confirmationMessages`; the chat shows the row with its invocation message.
A result chat-core marks as an error is thrown, which is how a Language Model Tool fails.

**A canvas tool set per call.** chat-core's `canvasTools` keeps nothing between calls: a tool reads the session's frames
only while its call runs. Every canvas tool call (change, describe, save, generate) takes its hold by its operation's
rule and runs on a set made for that call over the ports of the session the hold is on (`source`, `editor`,
`commands`), so the tools keep nothing per session and observe no session. A call under way when its root's session is
opened again finishes on the ports it began on; the next call is on the new session. Where the Language Model Tools API
is absent no tool is registered.

**How a change resolves** (chat-core): the change tool takes `{changes: [{operation, instance?, input?,
sourceInstance?, output?, targetInstance?, resource?, withResource?, module?, value?}]}`, one entry per change, each naming what it works on as
the canvas lists it and the literal the developer gave in `value`. A name resolves exactly, then ignoring case; a name
that matches nothing or several things, or a slot the operation needs and the change does not state, leaves that
change unapplied, and the result lists the candidates. A place resolves `module` among what `registry list --query`
lists; a module that listing does not hold lists no candidates, and the result points to `lace_search_module_registry`.
A connect that names no pin is the canvas's `auto_connect`, and the pairs the engine's matcher leaves tied come back to
choose between. The changes apply in order, each as one `ApplyAction`. Every result ends with the current canvas;
sensitive values are withheld.

**Cancellation.** `invoke` resolves the call's `root` first, which reads the workspace's files and nothing else. A
call whose token is cancelled by then, whether before it was invoked or while its root was resolved, throws VS Code's
`CancellationError`, for every tool and whatever the resolution found (an unknown `root` included): no panel opened, no
session held, no handler called. Otherwise `invoke` maps the `CancellationToken` to an `AbortSignal` (aborted on
`onCancellationRequested`, the listener disposed when the call settles) and hands it to the tool. A canvas tool stops
at its steps: cancelled while its tab is ensured or its session acquired, it takes no hold (or gives back the one it
took), runs no handler and throws the same `CancellationError`. Once chat-core's handler runs, the signal is its own: a
change cancelled during the call starts nothing further and applies nothing after the cancellation, and the module
tools stop waiting on their command.

**The text level.** `resources/instructions/lace-modules.instructions.md`, contributed through `chatInstructions` and
applied to `**/*.tf`, tells the developer's coding assistant the rules of editing a Lace module's `.tf` files directly.
It names no tool, so it is true wherever the tools are absent (`src/__tests__/instructions.test.ts`).

## Tests

| Project | Files | Needs |
|---|---|---|
| `unit` | `src/**/*.test.ts(x)` | the installed dependencies |
| `build` | `src/**/*.build.test.ts` | the bundles in `out/` (`pnpm build`) |
| `engine` | `src/**/*.engine.test.ts` | the `lace` CLI that `LACE_CLI_VERSION` names, in `bin/` or on `PATH` |

- **Fakes for unit tests**: `engine/__tests__/fake-commands.ts` (one commands mapping and home port whose commands a
  test scripts per path, recording each invocation's directory), `engine/__tests__/fake-engine.ts` (an engine at the
  bridge, so the real caller, mapping and codecs run; its Invoke says `started`, then its exit, as the engine protocol
  orders them; its Generate reports each stage and the files it wrote, changed and removed),
  `tools/__tests__/fake-session.ts` (a session over a small Bundle whose Generate holds each stage, root sessions with
  the real rule for holders, VS Code's cancellation of a tool call), `roots/__tests__/fake-uri.ts`,
  `diagnostics/__tests__/fake-problems-api.ts`, `vscode/__tests__/fake-messages.ts` (VS Code's message boxes, which hand
  back the button clicked, string or item), `vscode/__tests__/fake-quick-pick.ts` (VS Code's `createQuickPick`: on
  screen from `show()` until hidden, each hiding firing `onDidHide` once, with whether it was busy when it came on
  screen; a test's developer answers each pick once its items are in), `account/__tests__/fake-outside.ts` (what tells
  the window that what the CLI reports may have changed outside it: focus, and a command line ending in an integrated
  terminal), `account/__tests__/fake-status-bar.ts` (the status bar item the account's controls draw).
- **The real engine**: `engine/__tests__/real-engine.ts` is the one helper every engine test builds on: a git repository
  with module directories; a developer of each test's own, signed out, with no saved selection and no tool of their own,
  in a home of the test's own, which every process the test starts inherits, whatever the shell that runs the tests
  holds; an engine with its root sessions and commands mapping as one window has them; and cleanups run after each test,
  latest first. `engine/__tests__/engine-binary.mjs`, which the window e2e reads too, names the engine and the
  developer. The engine is `bin/lace` when one is there, else the `lace` on `PATH`, and it is the release
  `LACE_CLI_VERSION` names: a binary whose `lace version -o json` says another version, any other build of the CLI
  included, is refused before a test runs. The developer's environment (`signedOutEnvironment`) unsets each variable the
  CLI reads a developer's state from (`DEVELOPER_STATE_ENV`: the home, the Lace config directory and the user
  configuration directory, the key, the Lace server, the organization, team and environment, the cache directory, and a binary for
  each tool the CLI pins) but the home's. A test that sets the cache directory (`XDG_CACHE_HOME`) sets an absolute
  path, the only kind the CLI reads.
- **The chat tools end to end**: `tools/__tests__/lm-tools.engine.test.ts` invokes every tool `registerLaceTools`
  registers with a `root`, over the real engine, the window's canvas panels (with stand-in custom editors) and
  commands mapping, signed out; a delete makes no request of the extension's own beyond the engine. The same file
  holds the canvas document's Save (writes `state.lace`, not the Terraform) and Don't Save (writes neither) on the real
  engine. The Save / Don't Save / Cancel prompt is VS Code's and no test drives it: it is checked by hand.
- **The window e2e** (`packages/host-e2e/`, `pnpm --filter @lace-cloud/host-e2e test` after `pnpm build`): Mocha suites,
  bundled by the package's rspack config, that `@vscode/test-cli` runs in a real VS Code against the engine the engine
  tests run (or the binary `LACE_E2E_ENGINE` names, held to the same version). Each run opens two windows, each on a
  fresh git repository of its own whose settings name the engine, for the engine tests' developer in a home of the run's
  own, so every case is signed out; on macOS, where that home holds no keychain, each window uses Chromium's mock
  keychain. `window/` runs in a repository whose tests make their module directories: activation (every manifest command
  registered, an engine of the extension's protocol), the palette's module commands (Validate, Generate with no tab,
  Convert in place), the canvas tab over one session per root (another client's edit, Save by the document's URI, a
  close that discards, a hand edit, the lock, `files.autoSave`, the engine's restart), and an engine that cannot start. `empty/` runs in one that holds no
  Terraform: Open Canvas from the palette starts the module in the workspace's folder.
- **CI** (`.github/workflows/ci.yml`, every PR to `develop`) runs lint, typecheck, the `unit` tests, the build, the
  `build` tests and the `engine` tests on Linux and on Windows, and the window e2e on Linux alone, under `xvfb-run`.
  Both run the release `LACE_CLI_VERSION` names. On Linux the CLI's published installer installs it; on Windows, which
  the installer refuses, the job downloads the release's `lace-cli-windows-amd64-<version>.exe` with its `.sha256` and
  `.minisig` and checks them as the installer does (the checksum, then the signature by the installer's key, whose
  trusted comment names that object and its digest) before it puts the binary on `PATH` as `lace.exe`. Both jobs then
  put the tools that release pins on `PATH` (`.github/actions/setup-cli-tools`): terraform and tfsec at the versions the
  CLI reports (`lace version -o json`, `tools`), each archive held to the digest the CLI pins for it, and check that the
  CLI runs them: a format and a scan, in a home that holds nothing, download nothing. `.gitattributes` checks every text
  file out with LF, the line ending biome checks, on Windows too.
- **Nothing in the tests signs in.** Signed out, the registry reads answer from the public catalog on lace.cloud, and
  the engine tests read it there. What needs a developer who is signed in (an organization's registry, the Stacks
  tree, the organization, team and environment) is unit-tested over scripted commands.
- **Repository tests** in `src/__tests__/`: the manifest against the features (and each run row's menu against the
  run's state, each input row's against its wire), the tracked pins (published versions only, and a lockfile that locks exactly what the manifests name),
  the configuration (every tsconfig include holds tracked files, every workflow runs on `develop` or `main`, and the release publishes a version to the Marketplace before it tags it, decides whether to ship by the version's GitHub
  Release, and ships a run started by hand only from `main`), the host
  bundle's imports (only `vscode`, `node:*`, `@lace-cloud/host`, `@lace-cloud/canvas/engine`, `@lace-cloud/proto`,
  `@lace-cloud/chat-core`, `@lace-cloud/ui/format`), the bundles (one React per page, no canvas or engine in the registry pages, the host bundle
  loading in Node with `vscode` stubbed), the text-level instructions, and the README naming every command, setting and
  tool.

## Gotchas

- **The host bundle is Node.** Code reachable from `src/extension.ts` imports `@lace-cloud/canvas/engine`, never the
  `@lace-cloud/canvas` barrel, React or a stylesheet; webview code imports no `vscode`. The two tsconfigs split along
  that line.
- **A new command** is a manifest entry, a feature's registration (the parity test) and a README row (the README test).
  **A new tool** is chat-core's, then `pnpm manifest:tools`.
- **A failure is read by its `reason`**, from the failure document the CLI ends with; never match its message.

## Style

- TypeScript strict. No `any`; a cast names why in a comment.
- Small modules with one owner each, composed in `features.ts`; a function from the ports it needs to what it does.
- Every source file opens with a comment saying what it owns, and the comment stays true.
- Test names state behaviour. A test fake models the real thing's rule, not the code under test.
- No dead code: every export has a consumer.
