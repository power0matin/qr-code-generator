'use client';

import { renderQR, DEFAULT_STYLE } from '@moduqr/renderer';
import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';

interface DynamicLink {
  readonly id: string;
  readonly code: string;
  readonly destinationUrl: string;
  readonly label: string | null;
  readonly status: 'active' | 'disabled';
  readonly expiresAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly shortUrl: string;
}

interface LinksPage {
  readonly items: readonly DynamicLink[];
  readonly nextCursor: string | null;
}

interface DynamicLinkAnalytics {
  readonly linkId: string;
  readonly days: number;
  readonly totalRequests: string;
  readonly daily: readonly { readonly day: string; readonly requestCount: string }[];
}

interface ApiEnvelope<T> {
  readonly data?: T;
  readonly error?: { readonly code?: string; readonly message?: string };
}

function normalizeApiOrigin(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if (
      (url.protocol !== 'https:' && url.protocol !== 'http:') ||
      !url.hostname ||
      url.username.length > 0 ||
      url.password.length > 0 ||
      url.pathname !== '/' ||
      url.search.length > 0 ||
      url.hash.length > 0
    ) return null;

    const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    const local = host === 'localhost' || host.endsWith('.localhost') ||
      host === '127.0.0.1' || host === '::1';
    if (!local && url.protocol !== 'https:') return null;
    if (url.protocol === 'http:' && process.env.NODE_ENV !== 'development') return null;
    const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    const configuredOrigins = (process.env['NEXT_PUBLIC_API_ORIGINS'] ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0)
      .map((origin) => {
        try { return new URL(origin).origin; } catch { return ''; }
      });
    if (url.origin !== currentOrigin && !configuredOrigins.includes(url.origin)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function readApiError(payload: unknown, fallback: string): string {
  if (typeof payload !== 'object' || payload === null || !('error' in payload)) return fallback;
  const error = payload.error;
  if (typeof error !== 'object' || error === null || !('message' in error)) return fallback;
  return typeof error.message === 'string' && error.message.length <= 240
    ? error.message
    : fallback;
}

function formatDate(value: string | null): string {
  if (!value) return 'No expiry';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : 'Invalid date';
}

export function DynamicLinksDashboard() {
  const [apiOriginInput, setApiOriginInput] = useState('');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [connectedOrigin, setConnectedOrigin] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [links, setLinks] = useState<readonly DynamicLink[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [destinationUrl, setDestinationUrl] = useState('');
  const [label, setLabel] = useState('');
  const [expiresLocal, setExpiresLocal] = useState('');
  const [editDestination, setEditDestination] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [analytics, setAnalytics] = useState<DynamicLinkAnalytics | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);

  const selectedLink = links.find((link) => link.id === selectedId) ?? null;
  const selectedQr = useMemo(() => {
    if (!selectedLink) return null;
    try {
      return renderQR(selectedLink.shortUrl, DEFAULT_STYLE, 320).svg;
    } catch {
      return null;
    }
  }, [selectedLink]);

  const request = async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
    const origin = connectedOrigin;
    const token = apiKey;
    if (!origin || !token) throw new Error('Connect to your API before managing links.');

    const headers = new Headers(init.headers);
    headers.set('authorization', 'Bearer ' + token);
    if (init.body !== undefined && !headers.has('content-type')) {
      headers.set('content-type', 'application/json');
    }

    const response = await fetch(origin + path, {
      ...init,
      headers,
      cache: 'no-store',
      redirect: 'error',
    });

    let payload: unknown = null;
    try {
      payload = await response.json() as unknown;
    } catch {
      if (response.ok) throw new Error('The API returned an unreadable response.');
    }
    if (!response.ok) {
      throw new Error(readApiError(payload, 'The API request could not be completed.'));
    }
    return payload as T;
  };

  const fetchLinks = async (cursor: string | null = null, append = false): Promise<void> => {
    setLoading(true);
    setError('');
    try {
      const query = new URLSearchParams({ limit: '25' });
      if (cursor) query.set('cursor', cursor);
      const result = await request<ApiEnvelope<LinksPage>>('/v1/links?' + query.toString());
      const page = result.data;
      if (!page || !Array.isArray(page.items)) throw new Error('The API returned an invalid links page.');
      setLinks((current) => append ? [...current, ...page.items] : page.items);
      setNextCursor(page.nextCursor);
      setSelectedId((current) => {
        if (current && page.items.some((link) => link.id === current)) return current;
        return append ? current : page.items[0]?.id ?? null;
      });
      setMessage(append ? 'More links loaded.' : 'Connected. Your dynamic links are ready.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Links could not be loaded.');
      if (!append) setLinks([]);
    } finally {
      setLoading(false);
    }
  };

  const connect = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setMessage('');
    const origin = normalizeApiOrigin(apiOriginInput);
    if (!origin) {
      setError('Use the same origin or one listed in NEXT_PUBLIC_API_ORIGINS. External origins must use HTTPS.');
      return;
    }
    const token = apiKeyInput.trim();
    if (!/^mqk_live_[A-Za-z0-9_-]{12}\.[A-Za-z0-9_-]{43}$/.test(token)) {
      setError('The API key format is invalid.');
      return;
    }
    setLinks([]);
    setNextCursor(null);
    setSelectedId(null);
    setLoading(true);
    try {
      const query = new URLSearchParams({ limit: '25' });
      const response = await fetch(origin + '/v1/links?' + query.toString(), {
        headers: { authorization: 'Bearer ' + token },
        cache: 'no-store',
        redirect: 'error',
      });
      const payload = await response.json() as ApiEnvelope<LinksPage>;
      if (!response.ok) throw new Error(readApiError(payload, 'The API connection failed.'));
      if (!payload.data || !Array.isArray(payload.data.items)) throw new Error('The API returned an invalid links page.');
      setConnectedOrigin(origin);
      setApiKey(token);
      setLinks(payload.data.items);
      setNextCursor(payload.data.nextCursor);
      setSelectedId(payload.data.items[0]?.id ?? null);
      setMessage('Connected. The API key remains in memory only.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The API connection failed.');
    } finally {
      setLoading(false);
    }
  };

  const disconnect = () => {
    setConnectedOrigin(null);
    setApiKey('');
    setApiKeyInput('');
    setLinks([]);
    setNextCursor(null);
    setSelectedId(null);
    setEditDestination('');
    setError('');
    setMessage('Disconnected. The API key was cleared from this page.');
  };

  const createLink = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!destinationUrl.trim()) {
      setError('Enter a destination URL.');
      return;
    }
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const expiresAt = expiresLocal ? new Date(expiresLocal).toISOString() : null;
      const result = await request<ApiEnvelope<DynamicLink>>('/v1/links', {
        method: 'POST',
        headers: { 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({
          destinationUrl: destinationUrl.trim(),
          label: label.trim() || null,
          expiresAt,
        }),
      });
      if (!result.data) throw new Error('The API did not return the created link.');
      setLinks((current) => [result.data!, ...current.filter((link) => link.id !== result.data!.id)]);
      setSelectedId(result.data.id);
      setAnalytics(null);
      setDestinationUrl('');
      setLabel('');
      setExpiresLocal('');
      setMessage('Dynamic link created. The printed QR points to its stable redirect URL.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The dynamic link could not be created.');
    } finally {
      setSaving(false);
    }
  };

  const updateDestination = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedLink || !editDestination.trim()) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const result = await request<ApiEnvelope<DynamicLink>>('/v1/links/' + selectedLink.id, {
        method: 'PATCH',
        body: JSON.stringify({ destinationUrl: editDestination.trim() }),
      });
      if (!result.data) throw new Error('The API did not return the updated link.');
      setLinks((current) => current.map((link) => link.id === result.data!.id ? result.data! : link));
      setEditDestination('');
      setMessage('Destination updated. The existing QR code URL has not changed.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The destination could not be updated.');
    } finally {
      setSaving(false);
    }
  };

  const loadAnalytics = async () => {
    if (!selectedLink) return;
    setAnalyticsLoading(true);
    setError('');
    try {
      const result = await request<ApiEnvelope<DynamicLinkAnalytics>>(
        '/v1/links/' + selectedLink.id + '/analytics?days=30',
      );
      if (!result.data) throw new Error('The API did not return analytics for this link.');
      setAnalytics(result.data);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Analytics could not be loaded.');
    } finally {
      setAnalyticsLoading(false);
    }
  };

  const disableLink = async (link: DynamicLink) => {
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const result = await request<ApiEnvelope<DynamicLink>>('/v1/links/' + link.id, { method: 'DELETE' });
      if (!result.data) throw new Error('The API did not return the disabled link.');
      setLinks((current) => current.map((item) => item.id === result.data!.id ? result.data! : item));
      setMessage('Link disabled. Its public redirect no longer resolves.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The link could not be disabled.');
    } finally {
      setSaving(false);
    }
  };

  return <section className="dynamic-dashboard" aria-labelledby="dynamic-dashboard-title">
    <div className="dynamic-intro">
      <div>
        <span className="eyebrow">Optional server mode</span>
        <h2 id="dynamic-dashboard-title">Dynamic link management</h2>
        <p>Dynamic QR codes use a server redirect. The destination can change later without changing the printed QR.</p>
      </div>
      <span className="dynamic-status-label">{connectedOrigin ? 'API connected' : 'Not connected'}</span>
    </div>

    {!connectedOrigin ? <form className="dynamic-connect panel" onSubmit={(event) => void connect(event)}>
      <div className="panel-header">
        <div>
          <h3>Connect to your ModuQR API</h3>
          <p>Use the same-origin API or an HTTPS origin explicitly listed in NEXT_PUBLIC_API_ORIGINS. The API must allow this web origin in API_CORS_ORIGINS. Use links:read, links:write, links:delete and analytics:read scopes for the full dashboard.</p>
        </div>
      </div>
      <div className="dynamic-fields">
        <div className="field">
          <label htmlFor="dynamic-api-origin">API origin</label>
          <input id="dynamic-api-origin" className="input" type="url" inputMode="url" autoComplete="url" placeholder="https://links.example.com" value={apiOriginInput} onChange={(event) => setApiOriginInput(event.target.value)} required/>
        </div>
        <div className="field">
          <label htmlFor="dynamic-api-key">API key</label>
          <input id="dynamic-api-key" className="input" type="password" autoComplete="off" spellCheck={false} placeholder="mqk_live_..." value={apiKeyInput} onChange={(event) => setApiKeyInput(event.target.value)} required/>
        </div>
      </div>
      <p className="help">The key is used only in this page&apos;s memory. Cross-origin API access is restricted by the web build origin allowlist and the API CORS allowlist. It is not written to localStorage, IndexedDB, cookies or the URL, and it is cleared when you disconnect or reload.</p>
      <button className="button accent" type="submit" disabled={loading}>{loading ? 'Connecting…' : 'Connect'}</button>
    </form> : <div className="dynamic-connected">
      <div className="dynamic-connection-bar panel">
        <div>
          <strong>Connected to {connectedOrigin}</strong>
          <p className="help">The bearer key is held in memory for this page session only.</p>
        </div>
        <button className="button" type="button" onClick={disconnect}>Disconnect</button>
      </div>

      <div className="dynamic-workspace">
        <div className="dynamic-main-column">
          <form className="panel dynamic-create-form" onSubmit={(event) => void createLink(event)}>
            <div className="panel-header">
              <div>
                <h3>Create a dynamic QR</h3>
                <p>Only HTTP(S) destinations are accepted. Private and local IP destinations are rejected.</p>
              </div>
            </div>
            <div className="form-stack">
              <div className="field">
                <label htmlFor="dynamic-destination">Destination URL</label>
                <input id="dynamic-destination" className="input" type="url" inputMode="url" placeholder="https://example.com/campaign" value={destinationUrl} onChange={(event) => setDestinationUrl(event.target.value)} required/>
              </div>
              <div className="dynamic-fields">
                <div className="field">
                  <label htmlFor="dynamic-label">Label (optional)</label>
                  <input id="dynamic-label" className="input" maxLength={120} value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Campaign poster"/>
                </div>
                <div className="field">
                  <label htmlFor="dynamic-expires">Expiry (optional)</label>
                  <input id="dynamic-expires" className="input" type="datetime-local" value={expiresLocal} onChange={(event) => setExpiresLocal(event.target.value)}/>
                </div>
              </div>
              <button className="button accent" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Create dynamic QR'}</button>
            </div>
          </form>

          <div className="dynamic-list-panel panel">
            <div className="panel-header">
              <div>
                <h3>Your links</h3>
                <p>{links.length} loaded · maximum 25 per page</p>
              </div>
              <button className="button compact" type="button" onClick={() => void fetchLinks()} disabled={loading}>{loading ? 'Refreshing…' : 'Refresh'}</button>
            </div>
            {links.length === 0 ? <p className="dynamic-empty">No links yet. Create your first dynamic QR above.</p> : <div className="dynamic-link-list">
              {links.map((link) => <article className={'dynamic-link-card' + (selectedId === link.id ? ' is-selected' : '')} key={link.id}>
                <button className="dynamic-link-select" type="button" onClick={() => { setSelectedId(link.id); setEditDestination(link.destinationUrl); setAnalytics(null); }}>
                  <span className="dynamic-link-title">{link.label || 'Untitled dynamic QR'}</span>
                  <span className="dynamic-link-destination">{link.destinationUrl}</span>
                  <span className="dynamic-link-meta"><span className={'dynamic-state ' + link.status}>{link.status}</span> · Expires: {formatDate(link.expiresAt)}</span>
                </button>
                <button className="button compact danger" type="button" disabled={saving || link.status === 'disabled'} onClick={() => void disableLink(link)}>Disable</button>
              </article>)}
            </div>}
            {nextCursor ? <button className="button" type="button" onClick={() => void fetchLinks(nextCursor, true)} disabled={loading}>Load more</button> : null}
          </div>
        </div>

        <aside className="dynamic-preview panel" aria-label="Selected dynamic QR preview">
          <div className="panel-header">
            <div>
              <h3>Selected QR</h3>
              <p>{selectedLink ? selectedLink.status : 'Select a link to preview'}</p>
            </div>
          </div>
          {selectedLink ? <>
            {selectedQr ? <div className="dynamic-qr" role="img" aria-label={'QR code for ' + (selectedLink.label || 'dynamic link')} dangerouslySetInnerHTML={{ __html: selectedQr }}/> : <p className="error">This redirect URL could not be rendered as a QR.</p>}
            <a className="dynamic-short-url" href={selectedLink.shortUrl} target="_blank" rel="noopener noreferrer">{selectedLink.shortUrl}</a>
            <p className="help">Keep this QR artwork. Updating the destination changes the redirect target, not this URL.</p>
            <div className="dynamic-analytics">
              <div className="dynamic-analytics-heading">
                <div>
                  <strong>Redirect requests</strong>
                  <p className="help">Aggregate HTTP GET requests · last 30 days</p>
                </div>
                <button className="button compact" type="button" onClick={() => void loadAnalytics()} disabled={analyticsLoading}>
                  {analyticsLoading ? 'Loading…' : 'Load analytics'}
                </button>
              </div>
              {analytics ? <>
                <strong className="dynamic-analytics-total">{analytics.totalRequests}</strong>
                <div className="dynamic-analytics-bars" role="img" aria-label={'Daily redirect requests for the last ' + analytics.days + ' days'}>
                  {analytics.daily.map((day) => {
                    const maximum = Math.max(1, ...analytics.daily.map((item) => Number(item.requestCount)));
                    const value = Number(day.requestCount);
                    const height = value === 0 ? 2 : Math.max(5, Math.round((value / maximum) * 100));
                    return <span
                      className="dynamic-analytics-bar"
                      key={day.day}
                      title={day.day + ': ' + day.requestCount + ' redirect requests'}
                      style={{ height: height + '%' }}
                    />;
                  })}
                </div>
                <p className="help">These are redirect requests, not guaranteed human scans. HEAD checks and visitor identity data are not stored.</p>
              </> : <p className="help">Analytics are loaded only when requested. Your API key needs the analytics:read scope.</p>}
            </div>
            <form className="form-stack" onSubmit={(event) => void updateDestination(event)}>
              <div className="field">
                <label htmlFor="dynamic-edit-destination">Change destination</label>
                <input id="dynamic-edit-destination" className="input" type="url" value={editDestination} onChange={(event) => setEditDestination(event.target.value)} required/>
              </div>
              <button className="button" type="submit" disabled={saving || selectedLink.status === 'disabled'}>{saving ? 'Saving…' : 'Update destination'}</button>
            </form>
          </> : <p className="dynamic-empty">Choose a link to see its QR preview and update the destination.</p>}
        </aside>
      </div>
    </div>}

    {error ? <p className="dynamic-error" role="alert">{error}</p> : null}
    {message ? <p className="dynamic-message" role="status">{message}</p> : null}
    <p className="dynamic-privacy-note">Static QR Studio remains browser-only and independent of this API. Dynamic link redirects require your server to stay available. DNS names that later resolve to private network addresses are not checked by this instance; only literal IPs and local hostname patterns are blocked.</p>
  </section>;
}
