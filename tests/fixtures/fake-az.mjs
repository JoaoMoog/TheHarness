// A stand-in for the Azure CLI (`az`), for the tests. It knows the two
// commands the app runs, `account get-access-token` and `login`, and keeps
// whether the "person" signed in in a folder given by FAKE_AZ_DIR.
//
//   FAKE_AZ_DIR      where it keeps its state; every call is written to calls.log
//   FAKE_AZ_LOGIN    "ok" (default), "blocked" (Conditional Access), "cancel"
//   FAKE_AZ_DELAY_MS how long `login` takes, as if the person were typing
//
// Started through tests/fixtures/fake-az/az (Linux) or az.cmd (Windows).
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.env.FAKE_AZ_DIR;
if (!dir) {
  process.stderr.write('ERROR: FAKE_AZ_DIR is not set.\n');
  process.exit(2);
}
mkdirSync(dir, { recursive: true });
const args = process.argv.slice(2);
appendFileSync(join(dir, 'calls.log'), `${JSON.stringify(args)}\n`);
const signedIn = join(dir, 'signed-in');

const option = (name) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};

if (args[0] === 'account' && args[1] === 'get-access-token') {
  if (!existsSync(signedIn)) {
    process.stderr.write("ERROR: Please run 'az login' to setup account.\n");
    process.exit(1);
  }
  if (option('--resource') !== '499b84ac-1321-427f-aa17-267ca6975798') {
    process.stderr.write('ERROR: AADSTS500011: The resource principal was not found in the tenant.\n');
    process.exit(1);
  }
  const expires = Math.floor(Date.now() / 1000) + 3600;
  process.stdout.write(
    `${JSON.stringify({
      accessToken: `fake-az-token-${Math.random().toString(36).slice(2)}`,
      expiresOn: new Date(expires * 1000).toISOString().replace('T', ' ').replace('Z', ''),
      expires_on: expires,
      tenant: option('--tenant') ?? '3f2a9c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b',
      tokenType: 'Bearer',
    })}\n`,
  );
  process.exit(0);
}

if (args[0] === 'login') {
  const how = process.env.FAKE_AZ_LOGIN ?? 'ok';
  setTimeout(() => {
    if (how === 'blocked') {
      process.stderr.write('ERROR: AADSTS53003: Access has been blocked by Conditional Access policies.\n');
      process.exit(1);
    }
    if (how === 'cancel') {
      process.stderr.write('ERROR: User canceled the authentication.\n');
      process.exit(1);
    }
    writeFileSync(signedIn, option('--tenant') ?? 'default');
    process.exit(0);
  }, Number(process.env.FAKE_AZ_DELAY_MS ?? 0));
} else {
  process.stderr.write(`ERROR: the stand-in does not know "${args.join(' ')}".\n`);
  process.exit(2);
}
