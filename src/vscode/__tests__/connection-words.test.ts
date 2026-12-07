import { describe, expect, test } from 'vitest';
import { connectionWords } from '../connection-words';

describe('connectionWords', () => {
  // Each account by what its cloud calls one, never the code its documents
  // carry nor the cloud's name alone. Catches a raw cloud id, or a noun of
  // the extension's own making, standing in for the library's.
  test.each([
    ['aws', '123456789012', 'AWS account 123456789012'],
    ['gcp', 'acme-prod', 'Google Cloud project acme-prod'],
    [
      'linode',
      'E1F2A3B4-C5D6-4E7F-8A9B-0C1D2E3F4A5B',
      'Akamai Cloud account E1F2A3B4-C5D6-4E7F-8A9B-0C1D2E3F4A5B',
    ],
    ['kubernetes', 'edge-7', 'Kubernetes cluster edge-7'],
    [
      'cloudflare',
      '023e105f4ecef8ad9ca31a8372d0c353',
      'Cloudflare account 023e105f4ecef8ad9ca31a8372d0c353',
    ],
  ])('names an account of %s by its noun and its id', (cloud, id, words) => {
    expect(connectionWords({ account: { cloud, id }, host: null })).toBe(words);
  });

  // Catches a host account dropped, or said by its raw cloud id.
  test('a cluster another account hosts says that account in its cloud words', () => {
    expect(
      connectionWords({
        account: { cloud: 'kubernetes', id: 'prod-1' },
        host: { cloud: 'gcp', id: 'acme-prod' },
      }),
    ).toBe('Kubernetes cluster prod-1 · hosted in Google Cloud project acme-prod');
  });
});
