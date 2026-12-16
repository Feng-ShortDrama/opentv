import { execFileSync } from 'node:child_process';
import { isAbsolute } from 'node:path';

export function sign({ path, hash }) {
  const { CERTUM_CERT_THUMBPRINT: thumbprint, CERTUM_SIGNTOOL_PATH: tool } = process.env;
  if (!/^[a-f0-9]{40}$/i.test(thumbprint) || !tool || !isAbsolute(tool) || hash !== 'sha256') {
    throw new Error('Expected a Certum certificate thumbprint, absolute SignTool path and SHA-256.');
  }
  execFileSync(tool, [
    'sign', '/sha1', thumbprint, '/fd', 'SHA256',
    '/tr', 'http://time.certum.pl', '/td', 'SHA256', path,
  ], { stdio: 'inherit' });
}
