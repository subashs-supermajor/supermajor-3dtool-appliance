// Loads backend/.env regardless of the process working directory. AWS keys are
// read from there only: anything in frontend/.env ends up in the public website.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const backendDir = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: join(backendDir, '.env') });

// Values that aren't secret may come from the frontend's settings.
let frontendEnv = {};
try {
  frontendEnv = dotenv.parse(readFileSync(join(backendDir, '..', 'frontend', '.env')));
} catch {
  /* no frontend/.env on this machine */
}
const SHARED = {
  AWS_REGION: 'VITE_AWS_REGION',
  S3_BUCKET: 'VITE_AWS_S3_BUCKET',
  DYNAMODB_SETTINGS_TABLE: 'VITE_AWS_DYNAMODB_EXPERIENCES_TABLE',
  GOOGLE_CLIENT_ID: 'VITE_GOOGLE_CLIENT_ID',
};
for (const [name, frontendName] of Object.entries(SHARED)) {
  const value = process.env[frontendName] || frontendEnv[frontendName];
  if (!process.env[name] && value) process.env[name] = value;
}

/** Where accounts and the local copy of workspace settings are kept. */
export const DATA_DIR = process.env.DATA_DIR || join(backendDir, 'data');
