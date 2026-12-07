import { describe, expect, it } from 'vitest';
import { normalizeDestinationUrl } from '../../src/destination-url.js';

describe('dynamic destination URL validation', () => {
  it('normalizes absolute HTTP and HTTPS destinations', () => {
    expect(normalizeDestinationUrl('https://Example.com/path')).toBe('https://example.com/path');
    expect(normalizeDestinationUrl('http://example.com')).toBe('http://example.com/');
  });

  it.each([
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    '//example.com/path',
    'https://user:password@example.com/',
    'http://localhost/',
    'http://admin.localhost/',
    'http://localhost./',
    'http://localhost../',
    'http://admin.localhost./',
    'http://printer.local/',
    'http://printer.local./',
    'http://service.internal/',
    'http://service.internal./',
    'http://127.0.0.1/',
    'http://10.1.2.3/',
    'http://172.16.0.1/',
    'http://192.168.1.1/',
    'http://169.254.169.254/',
    'http://0.0.0.0/',
    'http://224.0.0.1/',
    'http://192.0.2.1/',
    'http://[::1]/',
    'http://[fe80::1]/',
    'http://[fc00::1]/',
    'http://[2001:db8::1]/',
    'http://[2001:2::1]/',
    'http://[2002:0808:0808::1]/',
    'http://[3fff::1]/',
    'https://links.example.test/path',
    'https://example.com/with\ncontrol',
    ' https://example.com/',
  ])('rejects unsafe or non-canonical destination %s', (value) => {
    expect(normalizeDestinationUrl(value, 'https://links.example.test')).toBeNull();
  });

  it('allows a public IPv4 and global-unicast IPv6 destination', () => {
    expect(normalizeDestinationUrl('https://8.8.8.8/')).toBe('https://8.8.8.8/');
    expect(normalizeDestinationUrl('https://[2001:4860:4860::8888]/')).toBe('https://[2001:4860:4860::8888]/');
  });

  it('rejects oversized values and non-string input', () => {
    expect(normalizeDestinationUrl('https://example.com/' + 'a'.repeat(2_050))).toBeNull();
    expect(normalizeDestinationUrl('https://example.com/' + ' '.repeat(700))).toBeNull();
    expect(normalizeDestinationUrl({ url: 'https://example.com' })).toBeNull();
  });
});
