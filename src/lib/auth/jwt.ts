import {
  exportPKCS8,
  exportSPKI,
  generateKeyPair,
  importPKCS8,
  importSPKI,
  jwtVerify,
  SignJWT,
  type CryptoKey,
} from 'jose';
import type { PlatformRole } from '../../generated/prisma/enums.js';

const ALG = 'RS256';

export interface AccessTokenClaims {
  sub: string;
  role: PlatformRole;
}

export interface JwtService {
  sign(claims: AccessTokenClaims): Promise<{ token: string; expiresIn: number }>;
  verify(token: string): Promise<AccessTokenClaims>;
}

export interface JwtOptions {
  privateKeyPem: string;
  publicKeyPem: string;
  issuer: string;
  audience: string;
  ttlSec: number;
}

export async function createJwtService(opts: JwtOptions): Promise<JwtService> {
  const privateKey: CryptoKey = await importPKCS8(opts.privateKeyPem, ALG);
  const publicKey: CryptoKey = await importSPKI(opts.publicKeyPem, ALG);
  return {
    async sign(claims) {
      const token = await new SignJWT({ role: claims.role })
        .setProtectedHeader({ alg: ALG, typ: 'JWT' })
        .setSubject(claims.sub)
        .setIssuer(opts.issuer)
        .setAudience(opts.audience)
        .setIssuedAt()
        .setExpirationTime(`${opts.ttlSec}s`)
        .sign(privateKey);
      return { token, expiresIn: opts.ttlSec };
    },
    async verify(token) {
      const { payload } = await jwtVerify(token, publicKey, {
        issuer: opts.issuer,
        audience: opts.audience,
        algorithms: [ALG],
      });
      if (typeof payload.sub !== 'string' || typeof payload.role !== 'string') throw new Error('malformed claims');
      return { sub: payload.sub, role: payload.role as PlatformRole };
    },
  };
}

/** Dev/test only: an ephemeral key pair, so local runs need no key setup. */
export async function generateDevKeyPair(): Promise<{
  privateKeyPem: string;
  publicKeyPem: string;
}> {
  const { privateKey, publicKey } = await generateKeyPair(ALG, {
    extractable: true,
  });
  return {
    privateKeyPem: await exportPKCS8(privateKey),
    publicKeyPem: await exportSPKI(publicKey),
  };
}
