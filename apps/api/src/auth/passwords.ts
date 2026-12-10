import { hash, verify } from '@node-rs/argon2';
import { requireThat } from '../domain/errors.js';

/** OWASP-recommended Argon2id parameters (19 MiB, t=2, p=1). Algorithm 2 = Argon2id. */
const OPTIONS = { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export function checkPasswordPolicy(password: unknown): string {
  requireThat(typeof password === 'string' && password.length >= 12 && password.length <= 256,
    'Password must be 12–256 characters');
  return password as string;
}

export const hashPassword = (password: string) => hash(password, OPTIONS);

/** A fixed hash used to spend equal time when the user does not exist (no user enumeration). */
let dummy: Promise<string> | undefined;
export async function verifyPassword(stored: string | null, password: string): Promise<boolean> {
  if (!stored) {
    dummy ??= hashPassword('dummy-password-for-timing');
    await verify(await dummy, password).catch(() => false);
    return false;
  }
  return verify(stored, password).catch(() => false);
}
