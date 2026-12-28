# Lace Cloud

Author Terraform modules on Lace's canvas, inside VS Code.

A Lace module can be worked on at three levels, and you can move between them at any moment: the `.tf` files in the
text editor, the module's canvas (its module instances, the wires between their outputs and inputs, groups, settings and
diagnostics), and your coding assistant in VS Code's chat, which edits the canvas through Lace's tools. Each level shows
what the others did. The canvas is the visual layer between your assistant and the code, and git shows what changed once
the canvas is generated to Terraform.

The extension also brings the Lace registry into a sidebar, lists the stacks deployed from a module with their runs, puts
diagnostics in the Problems panel, and adds palette commands for everything that does not need a selection.

## What you need

- VS Code 1.96 or later, with the folder trusted. Lace runs the Lace CLI and executes Terraform over the folder's content,
  so it does not run in Restricted Mode or in a virtual workspace.
- The Lace CLI. The extension starts it as `lace engine`: the `lace` on your `PATH`, where the CLI's install puts it, or
  the executable whose full path the setting `lace.binaryPath` names. On Windows that executable is `lace.exe`, and
  `where.exe lace` prints its path; the extension runs no `.cmd` or `.bat` shim, so name the `.exe`. In a remote window
  (Remote - SSH, WSL, a dev container, Codespaces) or `code serve-web`, the setting is the machine's: set it under the
  **Remote** tab of Settings, to the CLI's path on that machine. The extension runs Lace CLI v2.90.0. It speaks engine
  protocol 41, which Lace CLI v2.90.0 speaks, and reads the engine contract that release serves; a CLI of another
  protocol or another contract is refused when the engine starts, and the extension says what to update.
- The module's directory inside a git repository: Generate writes Terraform only there, and git is how you review what it
  wrote.
- A Lace account for your organization's registry modules and the stacks; the public registry needs none. Sign in from
  VS Code with **Lace: Sign In**.
- For **Lace: Generate Docs**, [terraform-docs](https://terraform-docs.io). Without it, the notification names it with an
  **Install** link; Lace does not install it. **Lace: Scan Module** needs nothing of yours: `lace module scan` runs
  [tfsec](https://github.com/aquasecurity/tfsec) at the version Lace pins, the one on `PATH` when it is that version,
  else the pinned release, downloaded once, checked against its checksum and kept in `~/.lace/bin`.

## Getting started

1. Open the folder that holds your Terraform, or the folder your module starts in, and trust it.
2. Run **Lace: Open Canvas** from the Command Palette, or right-click a folder in the Explorer and choose it there.
3. Work on the canvas. Place modules from the **Registry** view in the Lace activity bar.
4. Save the canvas (the canvas's Save button, `Cmd+S` / `Ctrl+S` while the canvas has focus, or **Lace: Save**).
5. Run **Generate** (the canvas's button or **Lace: Generate**). Lace writes the `.tf` files and names the ones it
   changed; **Show Changes** opens Source Control, where git shows the diff.

Under the module's `.lace/` directory, a stack's **Apply** reads `verdict.json`, `bundle.pb` and `tree-manifest.json`
from the working tree, never from git, and the pre-commit hook that `lace hooks install` writes stages them;
`.lace/.canvas/state.lace` is the module's canvas state, derived from the `.tf` files when it is absent, or when its
base differs from them and it holds no edits the files lack; `.lace/.canvas/state.lace.lock` is the running engine's
lock.

Each entry of the canvas's Diagnostics list has **Open source**, which opens the file the diagnostic names at its line
and column, beside the canvas. For one located on the canvas alone, such as a required input not set, it says the
diagnostic names no file; for one with no place either, it says it names no place on the canvas.

A directory with no `.tf` file opens an empty canvas you can edit: the module starts there, as it would in a new `.tf`
file, and Generate writes its first `.tf` files. In a workspace with no `.tf` file and no canvas open, **Lace: Open
Canvas** from the Command Palette and placing a registry module start the module in the workspace folder; in a
workspace of several folders you pick which. The extension writes no Terraform of its own; only Generate, Format,
Convert and Import Existing Resources write source files.

## Modules, canvases and authoring sessions

**A module directory** (Lace calls it an *authoring root*) is any directory under a workspace folder that holds a `.tf`
file, or one with none yet whose module you start on the canvas. A workspace can hold several, such as `infra/prod` and
`infra/staging`; `.terraform` and `.lace` directories are not module directories. Every Lace surface acts on one module
directory, chosen in this order: the directory you pointed at (a folder you right-click in the Explorer, a Stacks row, a
tool's `root`); else the module of the active canvas tab; else the directory of the active `.tf` editor; else the one
module directory in the workspace, a directory holding `.tf` files or one whose canvas is open, or your pick among
several; else, for **Lace: Open Canvas** and placing a registry module, the workspace folder, where the module starts.
When none can be named, the command says why, such as a folder inside `.terraform`; dismissing the pick ends the command
quietly.

A module directory has one name: its path in the workspace, with the folder's name first in a workspace of several
folders, and the folder's name for a workspace folder itself. The module commands say it in their progress and their
results, and the canvas tab, the Stacks view's description and the chat tools' results name the module by it;
**Preview**, **Apply** and **Scan for Drift** name the stack they act on instead.

**One canvas tab per module directory.** Its title is the directory's name. While the canvas holds unsaved edits VS Code marks the tab unsaved, and closing it asks Save / Don't Save / Cancel; Don't Save drops the edits the canvas showed. Quitting or reloading the window with unsaved canvas edits shows VS Code's "could not be saved to the backup location" dialog, because Lace holds those edits in its engine, not in VS Code's backup; going on discards them.
A tab whose folder you remove from the workspace stays open, titled by the directory's full path; its own toolbar
still works, and no other surface names it as a module directory.

**One authoring session per module directory.** The canvas tab, the palette commands and the chat tools all work on the
same session, so an edit made through any of them is what the others show next. A text edit to a `.tf` file reaches the
open canvas live. The session lasts while the module's canvas tab is open, and closing the tab ends it; a command or a
tool that needs the session while no tab is open holds it for that call only.

**Unsaved, saved, generated.** A canvas edit is unsaved until it is saved; Save writes the canvas to
`.lace/.canvas/state.lace`. Generate renders the saved canvas to the module's `.tf` files. A text edit made while the
canvas holds edits the files do not have yet is a conflict: the canvas asks you to keep the canvas edits or reload the
files, and one side is taken whole. To edit the files by hand, generate first.

**Lace style.** Lace style is the form of Terraform the canvas works in, and `lace module validate` says whether a module
is in it. The first
Generate on a hand-written module writes it in that style: comments, blank lines, argument order and the file a block sits
in are not carried through. A module whose own `.tf` declares managed resources is not in Lace style: its canvas opens
read-only, and its banner says "This Terraform is not in lace shape yet" and offers two choices. **Convert** runs
`lace module convert`, which restructures the module in place, each of those resources composed into a module of its
own, so a stack's apply creates only what its state does not hold yet. **Import existing resources** restructures it the
same way and adds import blocks from a statefile you pick, so an empty stack's first apply adopts the resources that
statefile records instead of creating them again (see the Stacks view). Neither keeps a comment of the files it
rewrites: each names every comment it did not keep, at the file and line it was on, as `lace module convert` does. A
module whose Terraform does not parse opens with the canvas locked until it parses again.

## Saving follows `files.autoSave`

The canvas saves when VS Code's own `files.autoSave` setting says, read for the module's workspace folder. There is no
Lace setting for it.

| `files.autoSave`   | When the canvas saves                                                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `off`              | Only when you save. Closing the canvas tab discards unsaved edits.                                                                                     |
| `afterDelay`       | `files.autoSaveDelay` after the latest edit.                                                                                                           |
| `onFocusChange`    | When the canvas loses focus, when the window does, and as soon as an edit lands while the canvas does not have focus (an edit from a tool or the registry). |
| `onWindowChange`   | When the window loses focus.                                                                                                                           |

With any mode but `off`, closing the window saves unsaved edits first. Closing the canvas tab saves or drops them as VS
Code's own handling of an unsaved editor says. A save cannot run while the module's
Terraform does not parse, and the save at window close has the few seconds VS Code gives an extension to stop.

## Diagnostics in the Problems panel

While a module's canvas is open, the Problems panel shows what its canvas lists: the engine's live diagnostics, the
module's latest Validate or Convert report (or the validate a Generate runs), and its latest Scan. Entries are labelled
`lace`. A report is dropped, whole, once the module's files change after it, and every entry clears when the canvas tab
closes. A diagnostic with a file but no line is placed at line 1. One that names no file, such as a required input
not set, has no place in a file and stays on the canvas's Diagnostics list.

With no canvas open, **Lace: Validate Module** and **Lace: Scan Module** report as commands do: a notification with the
verdict, when Validate reached one, and the number of diagnostics, whose **Show Report** writes each diagnostic with its
file and line to the "Lace" Output channel. Nothing goes to Problems then, since nothing would clear it when the files
change.

## The Registry view and module detail

The **Registry** view in the Lace activity bar lists the modules of the Lace registry: search, category filters,
favourites (the star), recently used, your organization's modules and the public ones, each grouped by system under its
cloud's name as the cloud spells it, for every cloud Lace connects (**Akamai Cloud**, **AWS**, **Cloudflare**,
**Google Cloud**, **Kubernetes**); search finds a module by its cloud's name too. Expand a row for its versions. The **Organization** dropdown under the search shows the organization the Lace CLI has selected;
it runs **Lace: Select Organization** to switch it.

- **+** on a row places that version on the canvas of the module you are working in. The canvas tab opens beside the
  file you are editing, or comes forward, without taking focus, so you see the edit land.
- **Create Stack** (☰) on a row, on each of its other versions, and in module detail's header makes a stack from
  that version (`lace stack create --source-module`): it asks for the new stack's slug, then for the cloud connection
  it deploys through, one of the connections of your selected team's deployment, as the Stacks view's **Create Stack**
  does, and creates it in that deployment under a progress notification. The notification and both prompts name the
  team before anything is created, and the notice that follows names the team and the environment of the stack Lace
  made. With no team selected,
  `lace stack create` asks for a stack of the organization, the one that administers a cloud account: only an org
  admin creates it, and it deploys through that account's own connection, which `lace account list` lists and the
  extension cannot offer. So with no team selected Create Stack creates nothing: it says so before it asks anything,
  with the `lace stack create --source-module … --connection` command an org admin creates one with and a
  **Select Team** button, which opens the team pick. A runner plans a stack made
  from a version with the inputs it stores; the Stacks view lists it under **From the Registry**.
- A version the registry has deprecated is marked **Deprecated**, in your theme's warning colour, wherever it is
  listed: on its row, among a row's versions, and in module detail's header, **Details** and **Versions**; a tooltip,
  the Add Module to Canvas pick, the version line of the **Examples** tab, the progress notification
  ("Lace: adding … to …") and the status-bar message ("Lace: added … to …") of a placement say `(Deprecated)` after
  it. **+** and **Add to Canvas** still place it, and a warning notification repeats the added line, then says
  "<version> is the newest published version; place that one instead." when there is a newer one, "No newer version
  is published." when there is none, or "Lace could not read the newest published version." with a **Show Details**
  button that opens the Output channel, where the read's failure is logged. Module detail shows "This version is
  deprecated." above its tabs with that version, and its **Latest Version** is the one the registry names.
- Clicking a row opens **module detail**: **Details** renders the module's README above a Quick Reference table of
  System, Kind, Latest Version, Author, Source, Inputs, Outputs and, when the registry has a date, Published;
  **Interface** lists its inputs and outputs as Lace certified them (describing a version downloads and certifies
  it, so it loads after the rest), **Versions** and **Examples**, with **Add to Canvas** and **Create Stack** in the
  header. The header and the Quick Reference name the module's cloud as it spells its name.
- Signed out, the view lists the public registry's modules, and the **Organization** dropdown reads **Public
  Registry**; sign in to see your organization's. A session Lace no longer accepts offers **Sign In**; with no
  organization selected, the view offers **Select Organization**; with no module published, it says so and links to
  the guide on publishing one. A sign-in, sign-out or organization picked in a
  terminal reaches the view as described under
  [Sign-in, organization, team and environment](#sign-in-organization-team-and-environment).
- A placement the registry refuses says why, naming the module; **Show Details** opens the full message in the "Lace"
  Output channel.

## The Stacks view

The **Stacks** view lists the stacks deployed from the current module directory (`lace stack list --source`), each with
its ten most recent runs, and after them, under **From the Registry**, the stacks made from a published version
of a Registry module, which no directory deploys: the ones **Create Stack** on a version in the Registry view makes, and
any made with `lace stack create --source-module`. The stacks are those of your selected team's deployment: the one
in your selected environment, or the team's only one. With no team selected they are the organization's, as `lace stack
list` lists them then: the stacks of every deployment you read and, for an org admin, the organization's own, and each
row says whose it is, its team and environment or "Belongs to the organization". The view's description names the
module, then the team, or the organization with no team selected; it follows the canvas or
`.tf` file you turn to, and **Lace: Show Stacks of a Module**, in its title bar while the workspace holds more than one
module, picks another.

- Each stack says where its cloud connection reaches, in the cloud's own words: the account it is in, by what its cloud
  calls one, and, for a cluster another account hosts, that account ("AWS account 123456789012", "Kubernetes cluster
  prod-1 · hosted in Google Cloud project acme-prod"); a stack made from a Registry module's version says that version
  first. Its tooltip names the connection, and each deployment the stack shares outputs with, by its team and
  environment, with the outputs that deployment may read and since when.
- On a stack: **Preview**, **Apply** and **Scan for Drift**. On a run: **Follow Logs**, **Cancel Run** while the run
  has not ended, and **Open in Portal** when the run has a page there.
- A runner makes every plan. **Preview** and **Apply** on a stack of a module directory send the runner the files in
  that directory. A stack made from a Registry module's version is planned from that version and the inputs the stack
  stores: **Preview** and **Apply** read nothing on your machine. Before its runs, its row lists
  its **Inputs**: each input its version declares, as `lace registry describe` reads the version, with the output of
  another stack it is wired to or the value set on it, then any input the version does not declare that the stack wires
  (a plan refuses such a wire until it is removed) or has not applied yet. A wire reads as `lace stack describe` prints
  it: "wired to platform/network.vpc_id (production)", the stack by its team and slug, then the environment of its
  deployment, by its slug alone for a stack of the organization; "(not shared with this deployment)" after it while
  the stack's deployment may not read that output, whose plan is refused until the output is shared again or the input
  is unwired; and "(the stack no longer exists)" for a stack that is gone. As `lace stack describe` says, an input set,
  wired or removed since the stack last applied (every input, on a stack that has not applied) is "not applied yet"
  until an apply carries it, and one removed reads "removed from the stack, not applied yet". **Wire** on an input sets
  it from an output of another stack `lace stack list` lists (`lace stack update --wire`): you pick the stack, then the
  output among those `lace output list` lists, or, for a stack that has not applied yet, type the output's name, which a
  plan checks when it reads the wire. **Unwire** on a wired input removes its wire (`lace stack update --unwire`). Lace
  refuses a wire that would loop through the wires, an input set on the stack, or an output the stack's applied state
  does not hold or its deployment does not share, in its own words.
- Selecting a stack picks it for its module, and the module's canvas draws that stack's badges on its nodes. A stack
  made from a Registry module's version is no stack of the module's: selecting it picks nothing.
- **Apply** runs under a progress notification you can cancel. Every line it prints, the Preview Advisory included, goes to
  the stack's Output channel ("Lace: *stack*"), which **Follow Logs** writes to as well. When it ends, each provider
  version its run ran under your organization's admission is written there too, as `lace run get` prints it. An apply held for approval
  names the change request the run waits on: each requirement with its state and whether Lace or a change-management
  system decides it, and each record that system keeps, with its state and **Open** on the record's page.
- **Preview** waits for one of your organization's runners to make the plan, under a progress notification you can
  cancel, then opens the plan, the gate's resolution, the Advisories of the Agents bound at Preview and what the runner
  planned it from as a read-only Lace Plan document, whose lines wrap. Cancelling stops the wait, not the runner.
- A stack command refused because the module has no current certification offers **Validate**, which validates that
  module. One refused because the module keeps no `.terraform.lock.hcl` offers **Lock providers**, which runs
  `lace module lock` in the module and names the lockfile it wrote, to commit before you run the command again.
- The stack commands run the Terraform on disk, not the canvas: generate canvas edits before you preview or apply them.
  Per-environment values are `--var-file` and `--var` on `lace stack preview` and `lace stack apply` in a terminal.
  Tearing a stack down is `lace stack destroy` in a terminal. A `lace` command that may change a stack, run in
  VS Code's integrated terminal, lists the stacks again when it ends, and the module's canvas reads its badges again;
  for one run elsewhere, **Lace: Refresh Stacks** does the same.
- With no module to list the stacks of, the view says why: no folder is open, with **Open Folder**; no directory holds a
  module yet, with **Open Canvas** to start one; or several do, with **Choose Module** to pick one.
- When the stacks cannot be listed, the view says why with the one action that gets past it: **Sign In**,
  **Select Organization**, **Create Stack** (no stack deployed from the module yet), or **Retry**.
- **Create Stack** (`lace.stacks.create`) creates a stack of the module the view lists (`lace stack create`): it first
  has the CLI read the module's git repository (`lace stack validate`), and a repository the CLI refuses (not a git
  repository, no `origin` remote, no commit yet) is told in the CLI's words before anything is asked; otherwise it asks
  for the new stack's slug, proposing the module directory's name, then for the cloud connection it deploys through,
  picked from the connections of your selected team's deployment as `lace connection list` lists them, each by its
  name and where it
  reaches in the cloud's own words, with the reason its last check gave when it gave one, and creates it under a
  progress notification. The stack is your selected team's deployment's: the notification and both prompts name the
  team ("Create
  stack in team platform") before anything is created, and a create Lace refuses is told in Lace's words. With no
  team selected it creates nothing and says why before it asks anything: `lace stack create` would ask for a stack
  of the organization, which runs a published module release, never a module directory; **Select Team** on that
  notice opens the team pick. The
  stack is bound to the module's place in its git repository, and the view lists it. A deployment with no cloud
  connection yet is told so, with **Open Portal**, where connections are made. While the module has no
  stack and stacks made from a Registry module's version fill the view, **Create Stack** is in the view's title bar.
  **Preview**, **Apply** and **Scan for Drift** from the Command Palette on a module with no stack say to create one
  in the Stacks view.
- **Lace: Import Existing Resources** (`lace.importResources`), also on the canvas's banner for a module not in Lace
  style, adopts resources that already exist into a stack of the module (`lace module import`): you pick the stack,
  then the statefile that records them, any file you name. It saves the module's open `.tf` editors, then restructures
  the module as Convert does and writes an import block for each resource the statefile records, under a progress
  notification. Review the change in git, commit it, then apply the stack to adopt them. An import that cannot derive
  an import ID for some resources writes nothing and offers **Import the rest**, which names them, then imports the
  others from the same statefile under a progress notification and leaves those to be created anew. Lace refuses an
  import into a stack that already holds state.

## Sign-in, organization, team and environment

**Lace: Sign In** runs `lace login`: it shows the confirmation code once, with **Copy Code**, and opens the sign-in page.
Signed in over credentials this machine held, it says what became of their API key: revoked, or not revoked and why.
**Lace: Sign Out** runs `lace logout` and says the same of the API key of the credentials it removes. While the key may
still be live, the notice is a warning, and **Open Portal** opens the page where you revoke it. The
extension keeps no credentials; the CLI reads them for every command.

The organization, team and environment every scoped command runs in are the CLI's own selection, saved by `lace org
use`, `lace team use` and `lace environment use`, so a terminal and VS Code always agree. A team holds at most one
deployment in each environment, and its commands act in one of them. **Lace: Select Organization** picks an
organization and goes on to its team; **Lace: Select Team** picks a team of the current organization, or **No team**,
the organization itself, which runs `lace team clear`: commands then act in the organization, so the Stacks view lists
the stacks of every deployment you read, and its picks of a stack say whose each is. A team whose deployments are in
more than one environment goes on to the environment, and so does a team whose one deployment is in another
environment than the one selected, which `lace team use` keeps. **Lace: Select Environment** picks among the
environments of the selected team's deployments you may act in, or **No environment**, which runs `lace environment
clear`; a team with one deployment has nothing to choose, and the command names that deployment's environment. With
no team selected and an environment saved, it offers **No environment** alone. **Create Stack** needs a team
selected: a stack of the organization is created with `lace stack create` in a terminal. For an organization with no
team it offers **Open Portal** on the page that makes one. The status bar shows the selection: the organization, the
team and the environment; the organization alone while no team is selected, when its tooltip says commands act in the
organization, with "environment" before an environment saved with it; and "choose an environment" while the team's
deployments are in more than one environment and none is selected. Clicking it selects an organization while none is
selected, the environment while one is still to be chosen, and otherwise a team. When `LACE_ORGANIZATION`,
`LACE_TEAM` or `LACE_ENVIRONMENT` is set in the engine's environment, that variable decides, and the pick says so.

A `lace login`, `lace logout`, `lace org use`, `lace team use`, `lace team clear`, `lace environment use` or `lace
environment clear` run in VS Code's integrated terminal reaches the status
bar, the Registry view and the Stacks view when the command ends (the terminal's shell integration, on by default,
tells VS Code it ended); one run in a terminal outside VS Code, when the window regains focus. **Lace: Refresh
Registry** and **Lace: Refresh Stacks** read the account first, so a change they find reaches the status bar, the
Registry view's organization and the Stacks view's description together, and a `lace org use` that focus did not
catch is picked up by either.

## Lace in VS Code's chat

Lace adds tools to VS Code's own chat. There is no Lace chat view and no model of Lace's: your coding assistant, in agent
mode, calls Lace's tools as it calls any other, and you can name one with `#` (for example `#laceChangeModuleCanvas`).
Every tool takes `root`, the module directory, as its path in the workspace (`infra/prod`, or `.` for the workspace
folder itself; in a workspace of several folders, the folder's name first). A directory with no `.tf` file yet is a
module directory too: the canvas tools start its module there.

**The tools run in your own model.** Your conversation stays between you and the model you chose in VS Code; Lace runs
no model of its own on it, and the conversation itself is never sent. A tool reaches the network only as the same Lace
CLI command does in a terminal. A request the Lace CLI makes to Lace carries your Lace credential and the organization
you selected; the requests Terraform makes carry no credential of yours (see validate below):

- `lace_search_module_registry` sends Lace's registry the search words, system and category your assistant gave it
  (`lace registry list`).
- `lace_describe_registry_module` sends the module and version, and downloads that version from Lace's registry to
  describe it (`lace registry describe`).
- A change that places a module sends the module's name to Lace's registry to find it, and the module it adds is fetched
  from the registry.
- `lace_validate_module_terraform`, and `lace_generate_module_terraform` after it writes the Terraform, run Terraform as
  `lace module validate` does. On first use the Lace CLI downloads Terraform from HashiCorp's releases
  (`releases.hashicorp.com`) and keeps it under `~/.lace/bin`; later runs do not contact HashiCorp's releases. Terraform
  checks HashiCorp for a newer version (`checkpoint-api.hashicorp.com`) when it runs, which can happen on every validate
  when another Terraform version is on your PATH; `CHECKPOINT_DISABLE=1` in the environment turns that off. The module's
  providers come from Lace's provider mirror, or from the public Terraform registry when your organization has a
  break-glass grant; when you are signed in with an organization selected, validate asks Lace which grant is active (the
  tool names no organization of its own). The module's `lace.cloud/` modules come from Lace's registry. Terraform's
  requests to Lace's provider mirror and registry carry no credential of yours: the CLI keeps your Lace credential out
  of Terraform's environment, and Terraform reaches the registry with a read token the CLI mints for your selected
  organization, only when the module calls a `lace.cloud/` module (`lace module validate --help`).

Describing and saving the canvas, and every change other than placing a module, work only on your files and the Lace
engine on your machine.

| Tool                             | Reference                      | What it does                                                                                                                                                             |
| -------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `lace_change_module_canvas`      | `#laceChangeModuleCanvas`      | Changes the canvas, one change per entry: place a registry module, connect, disconnect, set or clear an input, bind it to a variable, rename, delete, ungroup, or have a resource of one instance replaced whenever a resource of the instance beside it is (`join_trigger`). |
| `lace_describe_module_canvas`    | `#laceDescribeModuleCanvas`    | Describes the canvas: instances with their inputs and outputs, wires, groups, diagnostics, and whether it holds unsaved or ungenerated edits.                             |
| `lace_save_module_canvas`        | `#laceSaveModuleCanvas`        | Saves the canvas, when you ask.                                                                                                                                          |
| `lace_generate_module_terraform` | `#laceGenerateModuleTerraform` | Generates the saved canvas to Terraform, when you ask, and reports the files it changed and removed or why Lace did not generate.                                     |
| `lace_validate_module_terraform` | `#laceValidateModuleTerraform` | Runs `lace module validate` on the Terraform on disk and returns the verdict and the diagnostics.                                                                        |
| `lace_search_module_registry`    | `#laceSearchModuleRegistry`    | Searches the Lace registry by words, system and category.                                                                                                                |
| `lace_describe_registry_module`  | `#laceDescribeRegistryModule`  | Describes a registry module before it is placed: inputs, outputs, version and certification verdict.                                                                    |

**How Lace's canvas tools resolve what you ask for.** Your assistant reads what you ask and states each change as the
canvas lists it: the operation (place, connect, disconnect, set, bind, clear, rename, delete, ungroup), the instance,
input, output or registry module it works on by the name the canvas gives it, and the literal you gave (an input's
value, a new name, the variable an input is bound to) in a slot of its own. Each name settles in order: exactly, then
ignoring case. The changes apply in the order given, each on the canvas the one before it left, and the result says
what was applied.

- A name that matches nothing, a name that fits several things, or a choice the change leaves open applies nothing for
  that change, and the result lists the candidates the canvas offers, so your assistant can ask you or send the change
  again naming one. The call's other changes still apply.
- A place whose module the registry lists nothing for applies nothing and lists no candidates: the result points your
  assistant to `lace_search_module_registry` to find the module.
- A connection that names no output and no input wires the two instances as the canvas does when you drag one onto the
  other; pairs that tie come back for you to choose between.
- A registry module named with a version (`author/name/system@version`) is placed at that version.

- The change tool opens the module's canvas tab beside the file you are editing, or brings it forward, without taking
  focus, so every edit lands where you can see it, one undo step each.
- Every result carries the current canvas. Values an input marks `sensitive` are withheld.
- No tool asks for confirmation. The save and generate tools tell your assistant to call them only when you ask.
  Describe and Generate open no tab; Save acts only on a canvas that is open, since unsaved edits exist only there.
- The validate tool and the two registry tools run as commands and take no session.

Where VS Code's Language Model Tools API is not available, the extension runs without its tools; your assistant works
on the `.tf` files and with the `lace` CLI, and the canvas follows the files.

Your assistant editing the `.tf` files directly is a level of its own. The extension contributes instructions for it that
apply to `.tf` files: a Lace module stays in Lace style and `lace module validate` says whether it is, generate pending
canvas edits before editing `.tf` by hand, Generate does not keep comments or layout, a group is a child module,
per-environment values go to the stack commands, and a conflict or a locked canvas is yours to resolve on the canvas.

## The Lace engine

The extension runs one Lace engine per window, started when something first needs it. The status bar shows its state
(**Lace Engine: running**); clicking it opens the "Lace" Output channel. The engine exits with the window, and with
`lace.autoRestart` on it is restarted when it exits unexpectedly.

An engine that does not start says where the CLI was read from (`lace.binaryPath`) and what happened. When no executable
is found there, it also says to install the Lace CLI so `lace` is on your `PATH`, or to set `lace.binaryPath` to the
full path of its executable.

## Commands

| Command                              | ID                             | What it does                                                                                                     |
| ------------------------------------ | ------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Lace: Open Canvas                    | `lace.openCanvas`              | Opens the module's canvas tab; in a workspace with no module, starts one in the workspace folder. Also on the Explorer folder menu. |
| Lace: Save                           | `lace.save`                    | Saves the module's open canvas; with none open there is nothing unsaved, and it says so.                         |
| Lace: Generate                       | `lace.generate`                | Generates the saved canvas to the module's `.tf` files, with no tab, after saving the module's open `.tf` editors. |
| Lace: Validate Module                | `lace.validateModule`          | Runs `lace module validate` on the module's Terraform and writes its certification under `.lace/`.              |
| Lace: Convert Module                 | `lace.convertModule`           | Runs `lace module convert`, which rewrites the module's Terraform in Lace style and locks its providers, and reports as Validate does, naming the lockfile; an open canvas picks the rewritten files up. When the providers did not lock, it says so and offers **Lock providers**, which runs Lace: Lock Providers. It names each comment it did not keep, at its file and line, even when the report is in Problems, and **Show Report** writes each with its first line to the "Lace" Output channel, as `lace module convert` prints them. |
| Lace: Import Existing Resources      | `lace.importResources`         | Runs `lace module import` on a stack of the module you pick, with a statefile you pick: converts the module as Convert does and adds an import block for each resource the statefile records. Also on the canvas's banner. |
| Lace: Format Module                  | `lace.formatModule`            | Runs `lace module fmt` and names the files it changed.                                                           |
| Lace: Lock Providers                 | `lace.lockModule`              | Runs `lace module lock`, which writes the module's `.terraform.lock.hcl`, and says how many providers it locked, in which lockfile, to commit beside the tree. |
| Lace: Scan Module                    | `lace.scanModule`              | Runs `lace module scan` (tfsec) and names the tfsec version that ran.                                            |
| Lace: Generate Docs                  | `lace.generateDocs`            | Runs `lace module docs` (terraform-docs) and opens the markdown in an untitled editor; your save is the write. Also on the Explorer folder menu. |
| Lace: Add Module to Canvas           | `lace.addModuleToCanvas`       | Picks a registry module and places it on the module's canvas; in a workspace with no module, on the canvas of the workspace folder, where the module starts. |
| Lace: Refresh Registry               | `lace.refreshRegistry`         | Reads the account, then the registry again: the status bar, the Registry's organization and the Stacks view's description move together. |
| Lace: Sign In                        | `lace.signIn`                  | Signs in to Lace.                                                                                                |
| Lace: Sign Out                       | `lace.signOut`                 | Signs out of Lace.                                                                                               |
| Lace: Select Organization            | `lace.selectOrganization`      | Selects the organization, then its team.                                                                         |
| Lace: Select Team                    | `lace.selectTeam`              | Selects a team of the current organization, or no team: the organization itself; then, for a team whose deployments are in more than one environment, the environment. |
| Lace: Select Environment             | `lace.selectEnvironment`       | Selects the environment of the selected team's deployment, or no environment.                                    |
| Lace: Refresh Stacks                 | `lace.refreshStacks`           | Reads the account, then lists the stacks again (the status bar, the Registry's organization and the Stacks view's description move together), and the module's canvas reads its stack badges again. |
| Lace: Show Stacks of a Module        | `lace.stacks.chooseModule`     | Picks the module whose stacks the Stacks view lists.                                                             |
| Lace: Preview Stack                  | `lace.previewStack`            | Previews a stack of the module: its row's, or one you pick.                                                      |
| Lace: Apply Stack                    | `lace.applyStack`              | Applies a stack of the module: its row's, or one you pick.                                                       |
| Lace: Scan Stack for Drift           | `lace.scanStack`               | Scans a stack of the module for drift: its row's, or one you pick.                                               |
| Lace: Follow Logs                    | `lace.followRunLogs`           | Follows a run's logs in the stack's Output channel. On a run row.                                                |
| Lace: Cancel Run                     | `lace.cancelRun`               | Cancels a run. On a run row.                                                                                     |
| Lace: Open in Portal                 | `lace.openRunInPortal`         | Opens a run's page in the Lace portal. On a run row.                                                             |
| Lace: Create Stack                   | `lace.stacks.create`           | Creates a stack of the module, asking for its slug and its cloud connection. In the view, while no stack is deployed from the module. |
| Lace: Wire Input                     | `lace.stacks.wireInput`        | Sets an input of a stack made from a Registry module's version from another stack's output. On an input row.      |
| Lace: Unwire Input                   | `lace.stacks.unwireInput`      | Removes the wire of an input of a stack made from a Registry module's version. On a wired input row.             |
| Lace: Start Engine                   | `lace.startEngine`             | Starts the Lace engine.                                                                                          |
| Lace: Stop Engine                    | `lace.stopEngine`              | Stops the Lace engine.                                                                                           |
| Lace: Restart Engine                 | `lace.restartEngine`           | Restarts the Lace engine.                                                                                        |
| Lace: Open Logs                      | `lace.openLogs`                | Shows the "Lace" Output channel.                                                                                 |

The module commands act on the module directory chosen as described above. Validate, Convert, Format, Scan, Lock
Providers and Generate Docs run on the module's files as the same command typed in a terminal there would, and open no
session. Generate, Format, Convert and Import Existing Resources write the module's `.tf` files, so they save its open
`.tf` editors first; Validate, Scan, Lock Providers and Generate Docs read the files as they are on disk, as the chat's
validate tool and the canvas's Validate do, and write none of them (Lock Providers writes the lockfile beside them).
Lace binds no keys of its own.

## Settings

| Setting            | Default          | What it does                                                                                                 |
| ------------------ | ---------------- | ------------------------------------------------------------------------------------------------------------ |
| `lace.binaryPath`  | `lace` on `PATH` | The Lace CLI the engine runs: `lace` on your `PATH`, or the full path of an executable (`lace.exe` on Windows). Machine-overridable: in a remote window, set it under the **Remote** tab. |
| `lace.autoRestart` | `true`           | Restart the Lace engine when it exits unexpectedly.                                                          |

Lace also reads VS Code's `files.autoSave` and `files.autoSaveDelay` (see above).

## Links

- [Documentation](https://lace.cloud)
- [Report an issue](https://github.com/lace-cloud/vs-code-extension/issues)
- [Source and contributing](https://github.com/lace-cloud/vs-code-extension): building the extension is in its
  `CLAUDE.md` and `AGENTS.md`
