// Records which account (email) owns each existing username folder in the
// bucket, in projects/index.json → "__owners__". Publishing reads this so the
// same person's new projects always go into their existing folder.
//
//   npm run s3:backfill-owners            (dry run: shows what would be recorded)
//   npm run s3:backfill-owners -- --apply (writes index.json)
//
// Existing "__owners__" entries are never changed. Needs s3:ListBucket,
// s3:GetObject and s3:PutObject (the publish user's permissions).
import '../env.js';
import { ListObjectsV2Command } from '@aws-sdk/client-s3';
import { s3, BUCKET, getObjectText, putObject } from '../s3.js';

const INDEX_KEY = 'projects/index.json';
const NOT_USER_FOLDERS = new Set(['projects/', 'drafts/', 'models/', 'assets/']);
const apply = process.argv.includes('--apply');

if (!s3) {
  console.error('No AWS credentials found (backend/.env).');
  process.exit(1);
}

const listAll = async (params) => {
  const out = [];
  let ContinuationToken;
  do {
    const r = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET, ContinuationToken, ...params }));
    out.push(r);
    ContinuationToken = r.IsTruncated ? r.NextContinuationToken : undefined;
  } while (ContinuationToken);
  return out;
};

const folders = (await listAll({ Delimiter: '/' }))
  .flatMap((r) => (r.CommonPrefixes || []).map((p) => p.Prefix))
  .filter((p) => !NOT_USER_FOLDERS.has(p));

// email → folder, from the publishedBy of every project.json in each folder
const found = new Map();
const conflicts = [];
for (const folder of folders) {
  const keys = (await listAll({ Prefix: folder }))
    .flatMap((r) => r.Contents || [])
    .map((o) => o.Key)
    .filter((k) => k.endsWith('/project.json'));
  for (const key of keys) {
    let email = '';
    try {
      email = String(JSON.parse(await getObjectText(key))?.publishedBy?.email || '').trim().toLowerCase();
    } catch {
      continue;
    }
    if (!email) continue;
    const name = folder.slice(0, -1);
    const prev = found.get(email);
    if (prev && prev !== name) conflicts.push(`${email}: ${prev} and ${name}`);
    else found.set(email, name);
  }
}

const index = JSON.parse((await getObjectText(INDEX_KEY)) || '{}');
const owners = (index.__owners__ ||= {});
const added = [];
for (const [email, folder] of found) {
  if (!owners[email]) {
    owners[email] = folder;
    added.push(`${email} → ${folder}`);
  }
}

console.log(`Bucket: ${BUCKET}`);
console.log(added.length ? `Would record:\n  ${added.join('\n  ')}` : 'Nothing new to record.');
if (conflicts.length) {
  console.log(`\nSame email found in more than one folder (first one kept):\n  ${conflicts.join('\n  ')}`);
}

if (!apply || added.length === 0) {
  if (!apply) console.log('\nDry run: nothing changed. Re-run with --apply to write index.json.');
  process.exit(0);
}

await putObject(INDEX_KEY, JSON.stringify(index), 'application/json', 'no-cache');
console.log(`\nindex.json updated with ${added.length} owner record(s).`);
