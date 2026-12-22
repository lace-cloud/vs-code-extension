// Registry documents as the CLI's `-o json` prints them, for the registry's
// host and page tests.
import type { JsonOf } from '@lace-cloud/canvas/engine';
import type { ModuleInterface, RegistryRecord, RegistryRow } from '../registry-protocol';

// A row as `registry list` prints it, whose system may be null.
type ListedRow = JsonOf<'registry list'>['items'][number];

export function row(over: Partial<RegistryRow> = {}): RegistryRow {
  return {
    id: 'man_2',
    axis: 'module',
    author: 'acme',
    name: 'vpc',
    displayName: 'ACME VPC',
    version: 'v2.0.0',
    status: 'published',
    visibility: 'public',
    description: 'A VPC module',
    categories: ['networking'],
    authorProfile: null,
    domains: [],
    publishedFrom: null,
    system: 'aws',
    sourceAddress: 'lace.cloud/acme/vpc/aws',
    publisherVerdict: 'lace',
    ...over,
  };
}

// Each cloud Lace connects, by the system a module of it names, with the
// cloud's name as the cloud spells it, which the sidebar heads its modules by.
export const CLOUDS: [system: string, name: string][] = [
  ['aws', 'AWS'],
  ['gcp', 'Google Cloud'],
  ['linode', 'Akamai Cloud'],
  ['kubernetes', 'Kubernetes'],
  ['cloudflare', 'Cloudflare'],
];

export const LOGO = 'https://acme.example/logo.svg';

export const authorProfile = (logoUrl: string | null): RegistryRow['authorProfile'] => ({
  displayName: 'ACME Corp',
  logoUrl,
});

export const GUIDE = 'https://portal.example/docs/registry-publishing';

export const list = (items: ListedRow[], truncated = false) => ({
  items,
  truncated,
  publishingGuideUrl: GUIDE,
});

// A version as `registry get` lists it.
export const versionEntry = (
  version: string,
  status: string,
): RegistryRecord['versions'][number] => ({
  version,
  status,
});

export function record(
  over: {
    readme?: string | null;
    versions?: string[];
    // The versions of `versions` the registry has deprecated.
    deprecated?: string[];
    // The version the registry names as latest, and its status.
    latest?: { version: string; status: string };
  } = {},
): RegistryRecord {
  const latest = row(over.latest);
  return {
    axis: 'module',
    author: latest.author,
    name: latest.name,
    treeHash: 'h',
    latest: {
      version: latest.version,
      description: latest.description,
      readme: over.readme ?? null,
      authorProfile: null,
      status: latest.status,
      publishedAt: '2026-09-30T10:00:00Z',
    },
    versions: (over.versions ?? ['v2.0.0', 'v1.1.0', 'v1.0.0']).map((version) =>
      versionEntry(version, over.deprecated?.includes(version) ? 'deprecated' : 'published'),
    ),
  };
}

export const described: ModuleInterface = {
  author: 'acme',
  name: 'vpc',
  system: 'aws',
  version: 'v2.0.0',
  source: 'lace.cloud/acme/vpc/aws',
  treeHash: 'h',
  verdict: 'already-lace-style',
  interface: {
    inputs: [
      {
        name: 'cidr',
        type: 'string',
        required: true,
        description: 'The VPC range',
        default: null,
        sensitive: false,
        ephemeral: false,
      },
    ],
    outputs: [{ name: 'vpc_id', description: 'The VPC', sensitive: false, ephemeral: false }],
  },
  domains: [],
  publishedFrom: null,
};
