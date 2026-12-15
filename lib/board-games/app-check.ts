import { type JWTVerifyGetKey, createRemoteJWKSet, jwtVerify } from "jose";

const appCheckKeys = createRemoteJWKSet(
  new URL("https://firebaseappcheck.googleapis.com/v1/jwks"),
  { cacheMaxAge: 60 * 60 * 1000, timeoutDuration: 2500 },
);

export interface AppCheckConfig {
  project: string;
  app: string;
}

export const verifiedApp = async (
  token: string,
  config: AppCheckConfig,
  key: JWTVerifyGetKey = appCheckKeys,
): Promise<boolean> => {
  try {
    await jwtVerify(token, key, {
      algorithms: ["RS256"],
      audience: `projects/${config.project}`,
      issuer: `https://firebaseappcheck.googleapis.com/${config.project}`,
      requiredClaims: ["exp"],
      subject: config.app,
      typ: "JWT",
    });
    return true;
  } catch {
    return false;
  }
};
