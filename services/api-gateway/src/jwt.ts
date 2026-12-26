import { createRemoteJWKSet, jwtVerify } from 'jose';
import { env } from './platform/config';
import { upstreams } from './routes';

const jwks = createRemoteJWKSet(new URL(env('AUTH_JWKS_URL', `${upstreams.auth.url}/.well-known/jwks.json`)), {
  cooldownDuration: 30_000,
  cacheMaxAge: 10 * 60_000,
});

const issuer = process.env.JWT_ISSUER ?? 'railflow-auth';
const audience = process.env.JWT_AUDIENCE ?? 'railflow';

export interface VerifiedUser {
  id: string;
  role: string;
  email: string;
  name: string;
}

export async function verifyAccessToken(token: string): Promise<VerifiedUser> {
  const { payload } = await jwtVerify(token, jwks, { issuer, audience, algorithms: ['RS256'] });
  return {
    id: String(payload.sub),
    role: String(payload.role),
    email: String(payload.email ?? ''),
    name: String(payload.name ?? ''),
  };
}
