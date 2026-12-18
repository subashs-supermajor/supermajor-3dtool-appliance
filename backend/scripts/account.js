// Manages who may sign in. Run from the project root:
//
//   npm run account -- add name@company.com --role SUPER_ADMIN     (prints a new password)
//   npm run account -- add name@gmail.com --google                 (Google sign-in only)
//   npm run account -- list
//   npm run account -- password name@company.com                   (prints a new password)
//   npm run account -- role name@company.com ADMIN
//   npm run account -- disable|enable|remove name@company.com
//   npm run account -- export                                      (for AUTH_ACCOUNTS on Vercel)
//
// Roles: SUPER_ADMIN, ADMIN, USER (default). --username picks the bucket folder
// the account publishes into; by default it keeps the folder its email already owns.
import '../env.js';
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { createAccount, deleteAccount, findAccountByEmail, listAccounts, updateAccount } from '../accounts.js';
import { s3, getObjectText } from '../s3.js';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    role: { type: 'string' },
    username: { type: 'string' },
    first: { type: 'string' },
    last: { type: 'string' },
    google: { type: 'boolean' },
  },
});
const [command, email, value] = positionals;

const newPassword = () => randomBytes(12).toString('base64url');
const target = () => {
  const account = findAccountByEmail(email);
  if (!account) throw new Error(`No account for "${email || ''}".`);
  return account;
};

async function readIndex() {
  if (!s3) return {};
  try {
    return JSON.parse((await getObjectText('projects/index.json')) || '{}');
  } catch (err) {
    throw new Error(`Could not read who owns which bucket folder (${err?.name || err}). Check the AWS keys, or remove them to continue without.`);
  }
}

const commands = {
  async add() {
    const password = values.google ? undefined : newPassword();
    const account = await createAccount(
      { email, password, role: values.role, username: values.username, firstName: values.first, lastName: values.last },
      { index: await readIndex() }
    );
    console.log(`Added ${account.email} (${account.role}). Publishes to: ${account.username}/`);
    console.log(password ? `Password: ${password}\nShown only once. It can be changed under Profile after signing in.` : 'Signs in with Google only.');
  },
  list() {
    const accounts = listAccounts();
    if (!accounts.length) console.log('No accounts yet.');
    for (const a of accounts) {
      console.log(`${a.email}  ${a.role}  ${a.username}/  ${a.disabled ? 'disabled' : a.passwordHash ? 'password or Google' : 'Google only'}`);
    }
  },
  async password() {
    const password = newPassword();
    await updateAccount(target().id, { password });
    console.log(`New password for ${email}: ${password}`);
  },
  async role() {
    await updateAccount(target().id, { role: value });
    console.log(`${email} is now ${value}.`);
  },
  async disable() {
    await updateAccount(target().id, { disabled: true });
    console.log(`${email} can no longer sign in.`);
  },
  async enable() {
    await updateAccount(target().id, { disabled: false });
    console.log(`${email} can sign in again.`);
  },
  remove() {
    deleteAccount(target().id);
    console.log(`Removed ${email}. Published projects stay online.`);
  },
  export() {
    console.log(JSON.stringify(listAccounts()));
  },
};

if (!Object.hasOwn(commands, command || '')) {
  console.error('Usage: npm run account -- add|list|password|role|disable|enable|remove|export [email] [--role ROLE] [--username NAME] [--google]');
  process.exit(1);
}
try {
  await commands[command]();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
