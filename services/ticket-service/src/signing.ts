import { KeyObject, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import { isProduction } from './platform/config';
import { logger } from './platform/logger';

/**
 * Ed25519 key used to sign QR codes so a scanner can tell a real ticket from a forged one.
 * Set TICKET_SIGNING_KEY (PKCS#8 PEM) in production and share it across replicas.
 */
function loadKey(): KeyObject {
  const pem = process.env.TICKET_SIGNING_KEY?.replace(/\\n/g, '\n');
  if (pem) return createPrivateKey(pem);
  if (isProduction) throw new Error('TICKET_SIGNING_KEY must be set in production');
  logger.warn('TICKET_SIGNING_KEY not set, generating an ephemeral key (QR codes will not verify after restart)');
  return generateKeyPairSync('ed25519').privateKey;
}

const privateKey = loadKey();
const publicKey = createPublicKey(privateKey);
export const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();

const PREFIX = 'RF1';

export interface QrClaims {
  t: string; // ticket id
  c: string; // short code
  tr: string; // trip id
  s: string; // seat label
  n: string; // passenger name
  d: string; // departure ISO
}

export function signQr(claims: QrClaims): string {
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const sig = sign(null, Buffer.from(`${PREFIX}.${body}`), privateKey).toString('base64url');
  return `${PREFIX}.${body}.${sig}`;
}

/** Returns the claims if the signature is valid, otherwise undefined. */
export function verifyQr(payload: string): QrClaims | undefined {
  const [prefix, body, sig] = payload.split('.');
  if (prefix !== PREFIX || !body || !sig) return undefined;
  const ok = verify(null, Buffer.from(`${prefix}.${body}`), publicKey, Buffer.from(sig, 'base64url'));
  if (!ok) return undefined;
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString());
  } catch {
    return undefined;
  }
}

export const isQrPayload = (s: string) => s.startsWith(`${PREFIX}.`);
