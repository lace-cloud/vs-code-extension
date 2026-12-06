import { describe, expect, test } from 'vitest';
import { connectionWords } from '../connection-words';

describe('connectionWords', () => {
  // Each cloud by its own name, never the code its documents carry.
  test.each([
    ['aws', 'AWS'],
    ['gcp', 'Google Cloud'],
    ['linode', 'Akamai Cloud'],
    ['kubernetes', 'Kubernetes'],
    ['cloudflare', 'Cloudflare'],
  ])('names %s as %s where the account is not named', (cloud, words) => {
    expect(connectionWords({ cloud })).toBe(words);
  });

  test('names the account by its id after its cloud', () => {
    expect(connectionWords({ cloud: 'aws', account: { cloud: 'aws', id: '123456789012' } })).toBe(
      'AWS 123456789012',
    );
    expect(
      connectionWords({
        cloud: 'linode',
        account: { cloud: 'linode', id: 'E1F2A3B4-C5D6-4E7F-8A9B-0C1D2E3F4A5B' },
      }),
    ).toBe('Akamai Cloud E1F2A3B4-C5D6-4E7F-8A9B-0C1D2E3F4A5B');
  });

  test('a cluster another account hosts says that account in its cloud words', () => {
    expect(
      connectionWords({
        cloud: 'kubernetes',
        account: { cloud: 'kubernetes', id: 'prod-1' },
        host: { cloud: 'gcp', id: 'acme-prod' },
      }),
    ).toBe('Kubernetes prod-1 · hosted in Google Cloud acme-prod');
  });

  test('a cluster no other account hosts names none', () => {
    expect(
      connectionWords({
        cloud: 'kubernetes',
        account: { cloud: 'kubernetes', id: 'edge-7' },
        host: null,
      }),
    ).toBe('Kubernetes edge-7');
  });

  test('an account the document names as null says the cloud alone', () => {
    expect(connectionWords({ cloud: 'gcp', account: null })).toBe('Google Cloud');
  });
});
