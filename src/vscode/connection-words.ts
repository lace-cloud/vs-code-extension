// A cloud connection as a row or a pick says where it reaches, in the
// clouds' own words: the cloud's name (`providerLabel`, the published Lace
// library's word for each cloud: "Akamai Cloud", "Google Cloud"), the id of
// the account there, and, for a cluster another account hosts, that account
// in its cloud's words too. The facts are the CLI's: `account` and `host`
// are read where its document carries them, and a document that carries
// neither says the cloud alone.
import { providerLabel } from '@lace-cloud/ui/format';

// One account of a cloud, by its id, as the CLI's documents name one.
export type CloudAccount = { cloud: string; id: string };

// What a connection says of where it reaches: its cloud, the account it is
// in, and the account that hosts it (a GKE cluster's Google Cloud project,
// an EKS cluster's AWS account), null for none.
export type ConnectionPlace = {
  cloud: string;
  account?: CloudAccount | null;
  host?: CloudAccount | null;
};

// An account in its cloud's words: the cloud's name, then the account's id.
const accountWords = ({ cloud, id }: CloudAccount): string => `${providerLabel(cloud)} ${id}`;

// Where a connection reaches: `AWS 123456789012`, `Kubernetes prod-1 ·
// hosted in Google Cloud acme-prod`; `Akamai Cloud` where the account is not
// named.
export function connectionWords({ cloud, account, host }: ConnectionPlace): string {
  const where = account ? accountWords({ cloud, id: account.id }) : providerLabel(cloud);
  return host ? `${where} · hosted in ${accountWords(host)}` : where;
}
