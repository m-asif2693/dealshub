import { createInterface } from 'node:readline';
import { AppError } from '../utils/app-error';

export function print(message: string): void {
  process.stdout.write(`${message}\n`);
}

export function printError(message: string): void {
  process.stderr.write(`Error: ${message}\n`);
}

/** Human-readable message for errors thrown by services (validation details included). */
export function describeError(error: unknown): string {
  if (error instanceof AppError) {
    const details = (error.details ?? [])
      .filter((detail) => detail.message !== error.message)
      .map((detail) => `  - ${detail.message}`)
      .join('\n');
    return details ? `${error.message}\n${details}` : error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

async function readAllStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  return Buffer.concat(chunks).toString('utf8');
}

/** Asks a question without echoing the answer (interactive terminals only). */
function askHidden(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    // Readline has no public "mute" option; silence what it echoes while the user types.
    const internals = rl as unknown as { _writeToOutput: (text: string) => void };
    const write = internals._writeToOutput.bind(rl);
    let muted = false;
    internals._writeToOutput = (text: string) => {
      if (!muted) write(text);
    };
    rl.on('SIGINT', () => {
      rl.close();
      reject(new Error('Cancelled'));
    });
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
    muted = true;
  });
}

/**
 * Gets a new password without ever putting it on the command line (where shells and process
 * lists would record it): from ADMIN_PASSWORD (automation), a hidden prompt asked twice
 * (interactive), or the first line of piped standard input.
 */
export async function readNewPassword(): Promise<string> {
  const fromEnv = process.env.ADMIN_PASSWORD;
  if (fromEnv) return fromEnv;

  if (!process.stdin.isTTY) {
    const firstLine = (await readAllStdin()).split(/\r?\n/)[0] ?? '';
    if (!firstLine) throw new Error('No password provided. Set ADMIN_PASSWORD or pipe the password on standard input.');
    return firstLine;
  }

  const password = await askHidden('New password (at least 12 characters): ');
  const confirmation = await askHidden('Repeat the password: ');
  if (password !== confirmation) throw new Error('The passwords do not match');
  return password;
}
