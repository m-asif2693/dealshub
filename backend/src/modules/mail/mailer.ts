import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { SendEmailCommand, SESv2Client } from '@aws-sdk/client-sesv2';
import { env, type Env } from '../../config/env';
import { logger } from '../../config/logger';

/** One outgoing email. Plain text is always sent; HTML is optional. */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string | undefined;
  /** Short label for logs (never the content), e.g. "password_reset". */
  kind: string;
}

export interface Mailer {
  readonly name: 'ses' | 'file' | 'log' | 'none';
  /** False when email is switched off: features that need it say so instead of pretending. */
  readonly enabled: boolean;
  send(message: MailMessage): Promise<void>;
}

/** Amazon SES (v2). Credentials come from the standard AWS provider chain (e.g. the ECS task role). */
export class SesMailer implements Mailer {
  readonly name = 'ses' as const;
  readonly enabled = true;
  constructor(
    private readonly client: Pick<SESv2Client, 'send'>,
    private readonly from: string,
  ) {}

  async send(message: MailMessage): Promise<void> {
    await this.client.send(
      new SendEmailCommand({
        FromEmailAddress: this.from,
        Destination: { ToAddresses: [message.to] },
        Content: {
          Simple: {
            Subject: { Data: message.subject, Charset: 'UTF-8' },
            Body: {
              Text: { Data: message.text, Charset: 'UTF-8' },
              ...(message.html ? { Html: { Data: message.html, Charset: 'UTF-8' } } : {}),
            },
          },
        },
      }),
    );
    logger.info({ kind: message.kind }, 'Email sent');
  }
}

/**
 * Development and tests: each message is written as a JSON file to a local "outbox" folder, so
 * links (e.g. password reset) can be opened without a mail server. Refused in production.
 */
export class FileMailer implements Mailer {
  readonly name = 'file' as const;
  readonly enabled = true;
  private readonly dir: string;
  constructor(dir: string, private readonly from: string) {
    this.dir = path.resolve(dir);
  }

  async send(message: MailMessage): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const file = path.join(this.dir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}.json`);
    await writeFile(file, JSON.stringify({ from: this.from, ...message, sentAt: new Date().toISOString() }, null, 2), { flag: 'wx' });
    logger.info({ kind: message.kind, file }, 'Email written to the local outbox');
  }
}

/** Development: records that a message would be sent, never its content (links can be secrets). */
export class LogMailer implements Mailer {
  readonly name = 'log' as const;
  readonly enabled = true;
  async send(message: MailMessage): Promise<void> {
    logger.info({ kind: message.kind }, 'Email not delivered (MAIL_DRIVER=log)');
  }
}

export class DisabledMailer implements Mailer {
  readonly name = 'none' as const;
  readonly enabled = false;
  async send(): Promise<void> {
    throw new Error('Email is not configured (MAIL_DRIVER=none)');
  }
}

export function createMailer(config: Env): Mailer {
  const productionLike = config.NODE_ENV === 'production' || config.NODE_ENV === 'staging';
  const driver = config.MAIL_DRIVER ?? (productionLike ? 'none' : 'file');
  switch (driver) {
    case 'ses':
      return new SesMailer(new SESv2Client({ region: config.SES_REGION }), config.MAIL_FROM);
    case 'file':
      return new FileMailer(config.MAIL_FILE_DIR, config.MAIL_FROM);
    case 'log':
      return new LogMailer();
    case 'none':
      return new DisabledMailer();
  }
}

let mailer: Mailer | null = null;

export function getMailer(): Mailer {
  mailer ??= createMailer(env);
  return mailer;
}

/** Test hook: replace the mailer (pass null to restore the configured one). */
export function setMailer(replacement: Mailer | null): void {
  mailer = replacement;
}

/** Keeps sent messages in memory (tests). */
export class MemoryMailer implements Mailer {
  readonly name = 'file' as const;
  readonly enabled = true;
  readonly sent: MailMessage[] = [];
  async send(message: MailMessage): Promise<void> {
    this.sent.push(message);
  }
}
