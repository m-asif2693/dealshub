import '../config/load-env';
import { parseArgs } from 'node:util';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { systemActor } from '../modules/audit/actor';
import { emailSchema } from '../modules/auth/auth.validation';
import { userService } from '../modules/users/user.service';
import { describeError, print, printError, readNewPassword } from './cli-utils';

const USAGE = `Sets a new password for an existing account, unlocks it and signs it out everywhere.
(Email-based password reset arrives with public accounts in Phase 7.)

Usage:
  npm run admin:set-password -- --email <email>

The password is read from ADMIN_PASSWORD when set, otherwise you are prompted for it twice.`;

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { email: { type: 'string' }, help: { type: 'boolean', default: false } },
    strict: true,
  });
  if (values.help) {
    print(USAGE);
    return;
  }
  const email = emailSchema.safeParse(values.email);
  if (!email.success) {
    printError('--email must be a valid email address');
    print(`\n${USAGE}`);
    process.exitCode = 1;
    return;
  }
  const password = await readNewPassword();

  await connectDatabase(undefined, { appName: 'dealshub-cli' });
  try {
    const user = await userService.setPassword(email.data, password, systemActor('cli:admin:set-password'));
    print(`Password updated for ${user.email}. All of its sessions were signed out.`);
  } finally {
    await disconnectDatabase();
  }
}

main().catch((error: unknown) => {
  printError(describeError(error));
  process.exitCode = 1;
});
