// A cloud connection as a row or a pick says where it reaches, in the
// clouds' own words: the account it is in, by what an account of its cloud
// is called and its id there (`accountNoun`, the published Lace library's
// noun for each cloud's account: "AWS account", "Google Cloud project",
// "Kubernetes cluster"), and, for a cluster another account hosts, that
// account in its cloud's words too. The facts are the CLI's: `connection
// list` and a stack's connection in `stack list` each carry the connection's
// `account` and its `host`.
import { accountNoun } from '@lace-cloud/ui/format';

// One account of a cloud, as the CLI's documents name one: its cloud and its
// id there.
export type CloudAccount = { cloud: string; id: string };

// What a connection says of where it reaches: the account it is in, and the
// account that hosts it (a GKE cluster's Google Cloud project, an EKS
// cluster's AWS account), null for none.
export type ConnectionPlace = { account: CloudAccount; host: CloudAccount | null };

// An account in its cloud's words: what an account of the cloud is called,
// then the account's id.
const accountWords = ({ cloud, id }: CloudAccount): string => `${accountNoun(cloud)} ${id}`;

// Where a connection reaches: `AWS account 123456789012`, `Kubernetes cluster
// prod-1 · hosted in Google Cloud project acme-prod`.
export function connectionWords({ account, host }: ConnectionPlace): string {
  const where = accountWords(account);
  return host ? `${where} · hosted in ${accountWords(host)}` : where;
}
