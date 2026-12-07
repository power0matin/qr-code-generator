import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

test('home has product metadata and structured data', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/Free QR Code Generator & Designer/);
  await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(1);
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest');
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /\/og\.png$/);
});

test('scanner landing page enters the real scanner', async ({ page }) => {
  await page.goto('/qr-code-scanner');
  await expect(page.getByRole('link', { name: 'Open QR Scanner' })).toHaveAttribute('href', '/scanner');
});

test('dynamic link dashboard stays noindex and keeps the API key out of browser storage', async ({ page }) => {
  await page.goto('/dynamic-qr-code');
  await expect(page.getByRole('heading', { name: 'Dynamic QR codes' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Connect to your ModuQR API' })).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/i);

  const apiKey = 'mqk_live_AbCdEf123456.' + 'A'.repeat(43);
  const apiOrigin = 'https://api.example.test';
  const pageOrigin = new URL(page.url()).origin;
  const corsHeaders = { 'access-control-allow-origin': pageOrigin, vary: 'Origin' };
  await page.route('https://api.example.test/v1/links**', async (route) => {
    const method = route.request().method();
    if (method === 'OPTIONS') {
      await route.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': pageOrigin,
          'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
          'access-control-allow-headers': 'Authorization, Content-Type, Idempotency-Key, X-Request-Id',
          'access-control-max-age': '600',
        },
      });
      return;
    }
    if (method === 'GET' && route.request().url().includes('/analytics')) {
      const today = '2026-12-07';
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: corsHeaders,
        body: JSON.stringify({
          data: {
            linkId: '550e8400-e29b-41d4-a716-446655440000',
            days: 30,
            totalRequests: '3',
            daily: Array.from({ length: 30 }, (_, index) => ({
              day: today,
              requestCount: index === 29 ? '3' : '0',
            })),
          },
          requestId: 'e2e-analytics',
        }),
      });
      return;
    }
    if (method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: corsHeaders,
        body: JSON.stringify({ data: { items: [], nextCursor: null }, requestId: 'e2e-list' }),
      });
      return;
    }
    if (method === 'POST') {
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        headers: corsHeaders,
        body: JSON.stringify({
          data: {
            id: '550e8400-e29b-41d4-a716-446655440000',
            code: 'A'.repeat(22),
            destinationUrl: 'https://example.com/campaign',
            label: 'E2E campaign',
            status: 'active',
            expiresAt: null,
            createdAt: '2026-12-07T12:00:00.000Z',
            updatedAt: '2026-12-07T12:00:00.000Z',
            shortUrl: 'https://links.example.test/r/' + 'A'.repeat(22),
          },
          requestId: 'e2e-create',
        }),
      });
      return;
    }
    await route.fulfill({ status: 405, contentType: 'application/json',
        headers: corsHeaders, body: '{}' });
  });

  await page.getByLabel('API origin').fill(apiOrigin);
  await page.getByLabel('API key').fill(apiKey);
  await page.getByRole('button', { name: 'Connect' }).click();
  await expect(page.locator('.dynamic-connection-bar strong')).toHaveText('Connected to ' + apiOrigin);

  await page.getByLabel('Destination URL').fill('https://example.com/campaign');
  await page.getByLabel('Label (optional)').fill('E2E campaign');
  await page.getByRole('button', { name: 'Create dynamic QR' }).click();
  await expect(page.getByText('E2E campaign', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: /links\.example\.test\/r\// })).toBeVisible();
  await expect(page.locator('.dynamic-qr svg')).toHaveCount(1);
  await page.getByRole('button', { name: 'Load analytics' }).click();
  await expect(page.getByText('Redirect requests', { exact: true })).toBeVisible();
  await expect(page.locator('.dynamic-analytics-total')).toHaveText('3');
  await expect(page.locator('.dynamic-analytics-bars .dynamic-analytics-bar')).toHaveCount(30);

  const storedValues = await page.evaluate(() => {
    const readStorage = (storage: Storage) => Array.from({ length: storage.length }, (_, index) => {
      const key = storage.key(index);
      return key ? key + '=' + (storage.getItem(key) ?? '') : '';
    }).join('\n');
    return readStorage(localStorage) + '\n' + readStorage(sessionStorage);
  });
  expect(storedValues).not.toContain(apiKey);

  const viewport = page.viewportSize();
  const mainBox = await page.locator('.dynamic-main-column').boundingBox();
  const previewBox = await page.locator('.dynamic-preview').boundingBox();
  expect(viewport).not.toBeNull();
  expect(mainBox).not.toBeNull();
  expect(previewBox).not.toBeNull();
  if (viewport && mainBox && previewBox) {
    if (viewport.width <= 760) {
      expect(previewBox.y).toBeGreaterThanOrEqual(mainBox.y + mainBox.height - 1);
    } else {
      expect(previewBox.x).toBeGreaterThan(mainBox.x + mainBox.width - 1);
    }
  }

  const hasHorizontalOverflow = await page.evaluate(() =>
    document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(hasHorizontalOverflow).toBe(false);

  const accessibility = await new AxeBuilder({ page })
    .include('.dynamic-dashboard')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(accessibility.violations).toEqual([]);
});

test('batch generator is shipped and indexable', async ({ page }) => {
  await page.goto('/batch-qr-code-generator');
  await expect(page.getByRole('heading', { name: 'Batch QR Generator' })).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
});


test('private workspace and roadmap-only routes stay out of the sitemap', async ({ page, request }) => {
  await page.goto('/projects');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/i);

  const sitemap = await request.get('/sitemap.xml');
  expect(sitemap.ok()).toBe(true);
  const body = await sitemap.text();
  expect(body).not.toContain('/projects');
  expect(body).not.toContain('/dynamic-qr-code');
  expect(body).toContain('/batch-qr-code-generator');
});
