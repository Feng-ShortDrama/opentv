import { readFileSync, statSync } from 'node:fs';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';

// Electron's RunAsNode entry point also strips NODE_EXTRA_CA_CERTS. A JS
// assignment alone cannot change Node's startup-only CA selection.
export function installDesktopExtraCa() {
  if (process.env.OPENTV_DESKTOP_APP !== '1') return;
  const file = process.env.OPENTV_EXTRA_CA_CERTS;
  delete process.env.OPENTV_EXTRA_CA_CERTS;
  if (!file || process.env.NODE_EXTRA_CA_CERTS) return;
  try {
    if (!statSync(file).isFile()) return;
    const pem = readFileSync(file, 'utf8');
    const certs = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
    if (!certs?.length) return;
    setDefaultCACertificates([...getCACertificates('default'), ...certs]);
    process.env.NODE_EXTRA_CA_CERTS = file;
  } catch {
    // Keep the existing trust store. Do not log the path or certificate data.
  }
}
