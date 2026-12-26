import { KeyObject, createHash, createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto';
import { isProduction } from './platform/config';
import { logger } from './platform/logger';

/**
 * RS256 signing key. In production JWT_PRIVATE_KEY (PKCS#8 PEM) must be set and shared by all replicas.
 * In development an ephemeral key is generated so the service just works.
 */
function loadPrivateKey(): KeyObject {
  const pem = process.env.JWT_PRIVATE_KEY?.replace(/\\n/g, '\n');
  if (pem) return createPrivateKey(pem);
  if (isProduction) throw new Error('JWT_PRIVATE_KEY must be set in production');
  logger.warn('JWT_PRIVATE_KEY not set, generating an ephemeral key (tokens will not survive restarts)');
  return generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
}

export const privateKey = loadPrivateKey();
const publicKey = createPublicKey(privateKey);
const publicJwk = publicKey.export({ format: 'jwk' });
export const keyId = createHash('sha256').update(JSON.stringify(publicJwk)).digest('base64url').slice(0, 16);

export const jwks = {
  keys: [{ ...publicJwk, kid: keyId, alg: 'RS256', use: 'sig' }],
};
