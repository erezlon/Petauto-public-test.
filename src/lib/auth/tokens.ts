import { createHash, randomBytes } from 'node:crypto';

/** Opaque, URL-safe random token (256 bits). Only its hash is stored. */
export const generateOpaqueToken = (): string => randomBytes(32).toString('base64url');

export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');
