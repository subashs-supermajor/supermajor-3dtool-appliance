// Adds a CORS rule to the publish bucket so the app's origin(s) can upload
// large models with a link from the server, and read published files.
//
//   npm run s3:cors -- http://supermajor-appliances.s3-website.eu-north-1.amazonaws.com            (dry run)
//   npm run s3:cors -- http://supermajor-appliances.s3-website.eu-north-1.amazonaws.com --apply    (writes)
//
// Existing CORS rules on the bucket are kept; only the rule with ID
// "supermajor-app" is created or replaced. Needs s3:GetBucketCORS and
// s3:PutBucketCORS for the credentials in backend/.env.
import '../env.js';
import { GetBucketCorsCommand, PutBucketCorsCommand } from '@aws-sdk/client-s3';
import { s3, BUCKET } from '../s3.js';

const RULE_ID = 'supermajor-app';
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const origins = args.filter((a) => !a.startsWith('--')).map((o) => o.replace(/\/+$/, ''));

if (origins.length === 0 || origins.some((o) => !/^https?:\/\/[^/]+$/.test(o))) {
  console.error('Usage: npm run s3:cors -- <origin> [<origin> ...] [--apply]');
  console.error('  origin = scheme + host (+ port), e.g. http://supermajor-appliances.s3-website.eu-north-1.amazonaws.com');
  process.exit(1);
}
if (!s3) {
  console.error('No AWS credentials found (backend/.env).');
  process.exit(1);
}

let existing = [];
try {
  const res = await s3.send(new GetBucketCorsCommand({ Bucket: BUCKET }));
  existing = res.CORSRules || [];
} catch (err) {
  if (err?.name !== 'NoSuchCORSConfiguration') {
    console.error(`Could not read the CORS config of ${BUCKET}: ${err?.name || ''} ${err?.message || err}`);
    process.exit(1);
  }
}

const previous = existing.find((r) => r.ID === RULE_ID);
const rule = {
  ID: RULE_ID,
  AllowedOrigins: [...new Set([...(previous?.AllowedOrigins || []), ...origins])],
  AllowedMethods: ['GET', 'HEAD', 'PUT'],
  // The SDK signs requests with x-amz-* headers and sends x-amz-meta-sha256.
  AllowedHeaders: ['*'],
  // Exposed so the dedup HEAD can read the stored hash, and the SDK can read ETags.
  ExposeHeaders: ['ETag', 'x-amz-meta-sha256', 'x-amz-request-id'],
  MaxAgeSeconds: 3000,
};
const next = [...existing.filter((r) => r.ID !== RULE_ID), rule];

console.log(`Bucket: ${BUCKET}`);
console.log(JSON.stringify({ CORSRules: next }, null, 2));

if (!apply) {
  console.log('\nDry run: nothing changed. Re-run with --apply to write this CORS configuration.');
  process.exit(0);
}

try {
  await s3.send(new PutBucketCorsCommand({ Bucket: BUCKET, CORSConfiguration: { CORSRules: next } }));
  console.log(`\nCORS updated on ${BUCKET}. Allowed origins: ${rule.AllowedOrigins.join(', ')}`);
} catch (err) {
  console.error(`\nCould not update CORS: ${err?.name || ''} ${err?.message || err}`);
  if (err?.name === 'AccessDenied') console.error('The IAM user needs s3:PutBucketCORS on this bucket (or apply the JSON above in the S3 console).');
  process.exit(1);
}
