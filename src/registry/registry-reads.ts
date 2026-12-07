// The registry reads the sidebar, module detail, Add Module and the inputs
// of a stack made from a module's version (`stacks/stack-wires.ts`) run: each a
// command through the commands mapping in the developer's home, since none
// reads a directory. The module axis only, and up to the most rows one
// `registry list` returns.
import type { BoundPath, JsonOf } from '@lace-cloud/canvas/engine';
import {
  type CommandOutcome,
  commandDocument,
  commandOutcome,
  documentOf,
  failedWith,
  failureText,
} from '../engine/command-outcome';
import type { CommandsMapping } from '../engine/commands-mapping';
import type { Read, RegistryRow } from '../protocol/registry-protocol';

export const LIST_LIMIT = 500;

// A module's registry reference, as the registry commands take it: the
// module axis and the module's address (`moduleKey`),
// `module/<author>/<name>/<system>`.
const artifact = (key: string): string => `module/${key}`;

// `registry list`'s document, each of its rows a module's, naming its system.
export type ModuleList = Omit<JsonOf<'registry list'>, 'items'> & { items: RegistryRow[] };

// The rows of the module axis, each naming the system its module is published
// for. A module is named by its author, name and system, so a row without a
// system names no module, and the list is refused rather than read.
function moduleRows(rows: JsonOf<'registry list'>['items']): RegistryRow[] {
  return rows.map((row) => {
    if (row.system === null) {
      throw new Error(
        `The registry listed ${row.author}/${row.name} with no system, and a module is named by its author, name and system.`,
      );
    }
    return { ...row, system: row.system };
  });
}

export type RegistryReads = {
  // The module list. Rejects as a command that failed does (`commandDocument`),
  // and when the list holds a row that names no system.
  list: () => Promise<ModuleList>;
  get: (key: string) => Promise<CommandOutcome<'registry get'>>;
  describe: (key: string, version: string) => Promise<CommandOutcome<'registry describe'>>;
  // The organization registry reads are scoped to: the CLI's selection.
  organization: () => Promise<CommandOutcome<'org current'>>;
};

export function registryReads(commands: Pick<CommandsMapping, 'anywhere'>): RegistryReads {
  return {
    list: async () => {
      const list = await commandDocument(await commands.anywhere(), 'registry list', {
        axis: 'module',
        limit: LIST_LIMIT,
      });
      return { ...list, items: moduleRows(list.items) };
    },
    get: async (key) =>
      commandOutcome(await commands.anywhere(), 'registry get', {
        artifact: artifact(key),
      }),
    describe: async (key, version) =>
      commandOutcome(await commands.anywhere(), 'registry describe', {
        artifact: artifact(key),
        version,
      }),
    organization: async () => commandOutcome(await commands.anywhere(), 'org current', {}),
  };
}

// What a read's outcome draws: its document, or the message of the failure
// it ended with. A read that threw or ended on its failure is reported once.
export async function asRead<P extends BoundPath>(
  read: () => Promise<CommandOutcome<P>>,
  report: (error: unknown) => void,
): Promise<Read<JsonOf<P>>> {
  try {
    return { kind: 'loaded', value: documentOf(await read()) };
  } catch (error) {
    report(error);
    return { kind: 'failed', message: failureText(error) };
  }
}

// An outcome that ended on its failure is reported once, as `asRead` reports a
// read that threw; the outcome is returned as it was.
export function reportFailure<P extends BoundPath>(
  outcome: CommandOutcome<P>,
  report: (error: unknown) => void,
): CommandOutcome<P> {
  if (outcome.kind === 'failure') report(failedWith(outcome.failure));
  return outcome;
}
