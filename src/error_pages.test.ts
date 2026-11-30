import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
  setSystemTime,
} from "bun:test";
import * as client from "openid-client";
import { explain_error } from "./error_pages";

const issuer = "https://proconnect.test/api/v2";
const client_id = "docteur-proconnect-test";
const redirect_uri = "https://docteur.test/login-callback";
const nonce = "nonce-de-la-session-nonce-de-la-session";
const state = "state-de-la-session-state-de-la-session";
const now = Date.parse("2026-11-30T09:00:00Z") / 1000;

const rsa_keys = await crypto.subtle.generateKey(
  {
    hash: "SHA-256",
    modulusLength: 2048,
    name: "RSASSA-PKCS1-v1_5",
    publicExponent: new Uint8Array([1, 0, 1]),
  },
  true,
  ["sign", "verify"],
);
const ec_keys = await crypto.subtle.generateKey(
  { name: "ECDSA", namedCurve: "P-256" },
  true,
  ["sign", "verify"],
);

const base64url = (bytes: Uint8Array | string) =>
  Buffer.from(bytes).toString("base64url");

const sign_id_token = async ({
  alg,
  claims,
}: {
  alg: "ES256" | "RS256";
  claims: Record<string, unknown>;
}) => {
  const input = `${base64url(JSON.stringify({ alg, kid: alg }))}.${base64url(JSON.stringify(claims))}`;
  const signature = await crypto.subtle.sign(
    alg === "RS256" ? "RSASSA-PKCS1-v1_5" : { hash: "SHA-256", name: "ECDSA" },
    alg === "RS256" ? rsa_keys.privateKey : ec_keys.privateKey,
    new TextEncoder().encode(input),
  );
  return `${input}.${base64url(new Uint8Array(signature))}`;
};

const jwks = {
  keys: [
    {
      ...(await crypto.subtle.exportKey("jwk", rsa_keys.publicKey)),
      alg: "RS256",
      kid: "RS256",
    },
    {
      ...(await crypto.subtle.exportKey("jwk", ec_keys.publicKey)),
      alg: "ES256",
      kid: "ES256",
    },
  ],
};

const grant_outcome = async ({
  alg = "RS256",
  callback = {},
  claims = {},
}: {
  alg?: "ES256" | "RS256";
  callback?: Record<string, string | undefined>;
  claims?: Record<string, unknown>;
}): Promise<unknown> => {
  const id_token = await sign_id_token({
    alg,
    claims: {
      aud: client_id,
      exp: now + 60,
      iat: now,
      iss: issuer,
      nonce,
      sub: "angela-dubois",
      ...claims,
    },
  });
  const configuration = new client.Configuration(
    {
      authorization_response_iss_parameter_supported: true,
      id_token_signing_alg_values_supported: ["RS256"],
      issuer,
      jwks_uri: `${issuer}/jwks`,
      token_endpoint: `${issuer}/token`,
    },
    client_id,
    undefined,
    client.ClientSecretPost("secret-de-test"),
  );
  configuration[client.customFetch] = async (url) =>
    Response.json(
      url.endsWith("/jwks")
        ? jwks
        : { access_token: "access-token", id_token, token_type: "Bearer" },
    );
  const callback_url = new URL(
    `${redirect_uri}?${new URLSearchParams(
      Object.entries({
        code: "code-valide",
        iss: issuer,
        state,
        ...callback,
      }).filter(([, value]) => value !== undefined),
    ).toString()}`,
  );
  return client
    .authorizationCodeGrant(configuration, callback_url, {
      expectedNonce: nonce,
      expectedState: state,
    })
    .then(
      () => "connexion réussie",
      (error: unknown) => error,
    );
};

describe("explain_error face aux vérifications réelles d'openid-client", () => {
  beforeAll(() => setSystemTime(now * 1000));
  afterAll(() => setSystemTime());

  it("laisse passer une réponse conforme", async () => {
    expect(await grant_outcome({})).toBe("connexion réussie");
  });

  it.each<{
    evidence: ReadonlyArray<readonly [string, string]>;
    failed_check: string;
    tamper: Parameters<typeof grant_outcome>[0];
    title: string;
  }>([
    {
      evidence: [],
      failed_check: "un state d'un autre onglet",
      tamper: {
        callback: { state: "state-d-un-autre-onglet-state-d-un-autre" },
      },
      title: "Réponse d'une autre demande de connexion",
    },
    {
      evidence: [],
      failed_check: "une redirect_uri sans state",
      tamper: { callback: { state: undefined } },
      title: "Réponse d'une autre demande de connexion",
    },
    {
      evidence: [
        ["iss attendu", '"https://proconnect.test/api/v2"'],
        ["iss reçu", '"https://autre-proconnect.test/api/v2"'],
      ],
      failed_check: "un paramètre iss d'un autre environnement",
      tamper: { callback: { iss: "https://autre-proconnect.test/api/v2" } },
      title: "Réponse d'un autre environnement ProConnect",
    },
    {
      evidence: [],
      failed_check: "un nonce rejoué",
      tamper: { claims: { nonce: "nonce-rejoue-nonce-rejoue-nonce-rejoue" } },
      title: "Jeton d'une autre demande de connexion",
    },
    {
      evidence: [
        ["iss attendu", '"https://proconnect.test/api/v2"'],
        ["iss reçu", '"https://autre-proconnect.test/api/v2"'],
      ],
      failed_check: "un id_token d'un autre environnement",
      tamper: { claims: { iss: "https://autre-proconnect.test/api/v2" } },
      title: "Réponse d'un autre environnement ProConnect",
    },
    {
      evidence: [
        ["aud attendu", '"docteur-proconnect-test"'],
        ["aud reçu", '"client-du-voisin"'],
      ],
      failed_check: "un id_token destiné à un autre client",
      tamper: { claims: { aud: "client-du-voisin" } },
      title: "Jeton destiné à un autre client",
    },
    {
      evidence: [
        ["alg attendu", '["RS256"]'],
        ["alg reçu", '"ES256"'],
      ],
      failed_check: "un id_token signé en ES256 au lieu de RS256",
      tamper: { alg: "ES256" },
      title: "Algorithme de signature inattendu",
    },
    {
      evidence: [
        ["exp du jeton", "2026-11-30T08:00:00.000Z"],
        ["Heure du serveur", "2026-11-30T09:00:00.000Z"],
        ["Écart", "3600 s"],
        ["Tolérance", "30 s"],
      ],
      failed_check: "un id_token expiré depuis une heure",
      tamper: { claims: { exp: now - 3600 } },
      title: "Jeton expiré",
    },
    {
      evidence: [
        ["nbf du jeton", "2026-12-01T09:00:00.000Z"],
        ["Heure du serveur", "2026-11-30T09:00:00.000Z"],
        ["Écart", "86400 s"],
        ["Tolérance", "30 s"],
      ],
      failed_check: "un id_token valable seulement demain",
      tamper: { claims: { nbf: now + 86_400 } },
      title: "Jeton pas encore valide",
    },
  ])("explique $failed_check", async ({ evidence, tamper, title }) => {
    expect(explain_error(await grant_outcome(tamper))).toMatchObject({
      details: expect.arrayContaining(evidence),
      title,
    });
  });
});
