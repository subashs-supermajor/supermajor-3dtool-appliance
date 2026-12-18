// Uploads the Android AR page (frontend/public/ar.html) to the root of the publish
// bucket, next to the published model files, on its https address:
//
//   npm run s3:ar-page            (dry run)
//   npm run s3:ar-page -- --apply (uploads)
//
// Chrome on Android only runs AR inside a page (WebXR) on https, and the site
// itself is plain http, so phones open AR on this page (see buildArPageUrl in
// src/services/ar/sceneViewer.ts). Re-run it whenever frontend/public/ar.html changes.
import '../env.js';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { s3, BUCKET, PUBLIC_BASE_URL } from '../s3.js';

const KEY = 'ar.html';
const apply = process.argv.includes('--apply');
const file = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'frontend', 'public', 'ar.html');
const body = await readFile(file);

console.log(`Bucket: ${BUCKET}`);
console.log(`File:   ${file} (${body.length} bytes)`);
console.log(`URL:    ${PUBLIC_BASE_URL}/${KEY}`);

if (!apply) {
  console.log('\nDry run: nothing uploaded. Re-run with --apply to upload it.');
  process.exit(0);
}
if (!s3) {
  console.error('No AWS credentials found (backend/.env).');
  process.exit(1);
}

try {
  await s3.send(
    new PutObjectCommand({
      Bucket: BUCKET,
      Key: KEY,
      Body: body,
      ContentType: 'text/html; charset=utf-8',
      // Phones always get the current page.
      CacheControl: 'no-cache',
    })
  );
  const check = await fetch(`${PUBLIC_BASE_URL}/${KEY}`, { cache: 'no-store' });
  console.log(`\nUploaded. Public check: HTTP ${check.status} ${check.headers.get('content-type') || ''}`);
  if (!check.ok) console.error('The page is not publicly readable: allow s3:GetObject on ar.html in the bucket policy.');
} catch (err) {
  console.error(`\nCould not upload: ${err?.name || ''} ${err?.message || err}`);
  process.exit(1);
}
