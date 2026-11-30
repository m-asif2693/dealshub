import '../config/load-env';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { systemActor } from '../modules/audit/actor';
import { emailSchema } from '../modules/auth/auth.validation';
import { STAFF_ROLES } from '../modules/users/user.model';
import { userRepository } from '../modules/users/user.repository';
import { userService } from '../modules/users/user.service';
import { describeError, print, printError, readNewPassword } from './cli-utils';

const USAGE = `Creates a DealsHub staff account (there is no public sign-up for staff).

Usage:
  npm run admin:create -- --email <email> --name "<full name>" [--role super_admin|admin|data_reviewer] [--update-existing]

The password is never passed as an argument. It is read from ADMIN_PASSWORD when set
(automation), otherwise you are prompted for it twice.

  --role             defaults to super_admin
  --update-existing  if the account exists, update its name, role and password and sign it out everywhere`;

const argsSchema = z.object({
  email: emailSchema,
  name: z.string({ error: '--name is required' }).trim().min(1, '--name is required').max(100),
  role: z.enum(STAFF_ROLES, { error: `--role must be one of: ${STAFF_ROLES.join(', ')}` }),
  updateExisting: z.boolean(),
});

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      email: { type: 'string' },
      name: { type: 'string' },
      role: { type: 'string', default: 'super_admin' },
      'update-existing': { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
    strict: true,
  });
  if (values.help) {
    print(USAGE);
    return;
  }

  const parsed = argsSchema.safeParse({
    email: values.email,
    name: values.name,
    role: values.role,
    updateExisting: values['update-existing'],
  });
  if (!parsed.success) {
    printError(parsed.error.issues.map((issue) => issue.message).join('; '));
    print(`\n${USAGE}`);
    process.exitCode = 1;
    return;
  }
  const args = parsed.data;
  const password = await readNewPassword();

  await connectDatabase(undefined, { appName: 'dealshub-cli' });
  try {
    const actor = systemActor('cli:admin:create');
    const input = { name: args.name, email: args.email, role: args.role, password };
    const exists = (await userRepository.findByEmail(args.email)) !== null;
    const user =
      args.updateExisting && exists
        ? await userService.updateStaffUser(input, actor)
        : await userService.createStaffUser(input, actor);
    print(`Staff account ready: ${user.email} (${user.role}).`);
  } finally {
    await disconnectDatabase();
  }
}

main().catch((error: unknown) => {
  printError(describeError(error));
  process.exitCode = 1;
});
