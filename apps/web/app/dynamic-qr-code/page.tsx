import type { Metadata } from 'next';
import { DynamicLinksDashboard } from '@/components/dynamic-links-dashboard';

export const metadata: Metadata = {
  title: 'Dynamic QR Code Management',
  description: 'Manage optional server-backed dynamic QR links. Static QR Studio remains browser-only.',
  alternates: { canonical: '/dynamic-qr-code' },
  robots: { index: false, follow: true },
};

export default function Page() {
  return <main className="page page-narrow">
    <header className="seo-hero">
      <span className="eyebrow">Optional server mode · Phase 3</span>
      <h1>Dynamic QR codes</h1>
      <p>Manage stable redirect URLs with editable destinations. This server-dependent mode is separate from the static QR Studio.</p>
    </header>
    <DynamicLinksDashboard/>
  </main>;
}
