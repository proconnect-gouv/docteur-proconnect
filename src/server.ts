import * as client from "openid-client";
import { create_app, type Middleware } from "./bun_middleware";
import type { AppConfig } from "./config";
import { create_dev_oidc_handler } from "./dev/oidc_provider";
import {
  current_request_id,
  exception_attributes,
  log,
  with_request_id,
} from "./log";
import {
  create_sealer,
  patient_schema,
  prescription_lifetime_ms,
  prescription_schema,
} from "./prescription";
import type { SessionStore } from "./session";
import {
  callback_session_missing,
  csrf_invalid,
  explain_error,
  login_session_missing,
  not_found,
  prescription_incomplete,
  prescription_expired,
  prescription_unreadable,
} from "./error_pages";
import { error_page_schema, render_error, type ErrorPage } from "./views/error";
import { render_home } from "./views/home";
import {
  render_prescription,
  render_prescription_form,
} from "./views/prescription";

const root = import.meta.dir + "/..";

const is_dev = process.env.NODE_ENV !== "production";
const dev_oidc = is_dev ? create_dev_oidc_handler() : null;

const obj_to_url_params = (obj: Record<string, unknown>): URLSearchParams => {
  const entries: [string, string][] = [];
  for (const [k, v] of Object.entries(obj)) {
    if (v == null) continue;
    entries.push([k, typeof v === "string" ? v : JSON.stringify(v)]);
  }
  return new URLSearchParams(entries);
};

const get_provider_config = async (config: AppConfig) => {
  const config_options =
    config.IS_HTTP_PROTOCOL_FORBIDDEN === "True"
      ? undefined
      : { execute: [client.allowInsecureRequests] };
  const provider_config = await client.discovery(
    new URL(config.PC_PROVIDER),
    config.PC_CLIENT_ID,
    {
      id_token_signed_response_alg: config.PC_ID_TOKEN_SIGNED_RESPONSE_ALG,
      userinfo_signed_response_alg: config.PC_USERINFO_SIGNED_RESPONSE_ALG,
    },
    client.ClientSecretPost(config.PC_CLIENT_SECRET),
    config_options,
  );
  log.debug("oidc.discovery.completed", {
    issuer: provider_config.serverMetadata().issuer,
  });
  return provider_config;
};

const prescription_reference = (token: string) =>
  new Bun.CryptoHasher("sha256")
    .update(token)
    .digest("hex")
    .slice(0, 8)
    .toUpperCase();

const html_response = (html: string, status: number): Response =>
  new Response(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });

const add_request_id = (page: ErrorPage): ErrorPage => {
  const request_id = current_request_id();
  return request_id
    ? {
        ...page,
        details: [
          ...(page.details ?? []),
          ["Identifiant de la requête", request_id],
        ],
      }
    : page;
};

const error_response = async (
  diagnosis: ErrorPage,
  config: Pick<AppConfig, "SESSION_SECRET">,
): Promise<Response> => {
  const page = add_request_id(diagnosis);
  return html_response(
    render_error(
      page,
      render_prescription_form(
        await create_sealer(config.SESSION_SECRET, "diagnostic").seal(page),
      ),
    ),
    page.status,
  );
};

const plain_error_response = (diagnosis: ErrorPage): Response => {
  const page = add_request_id(diagnosis);
  return html_response(render_error(page, ""), page.status);
};

// sessionId binding is not yet implemented in Bun 1.3.14 — encode session_id
// into the secret directly so tokens are not reusable across sessions.
const csrf_secret = (secret: string, session_id: string) =>
  `${secret}:${session_id}`;

const verify_csrf = async (
  req: Request,
  secret: string,
  session_id: string,
): Promise<boolean> => {
  const form_data = await req.formData();
  const token = form_data.get("_csrf");
  return (
    typeof token === "string" &&
    Bun.CSRF.verify(token, { secret: csrf_secret(secret, session_id) })
  );
};

const make_login_handler = (
  config: AppConfig,
  session_store: SessionStore,
  extra_params: Record<string, unknown>,
) => {
  return async (req: Request): Promise<Response> => {
    // Session is created at GET / so the CSRF token is already bound to it.
    const session = await session_store.get(req);
    if (!session) {
      log.warn("login.session.missing");
      return error_response(login_session_missing, config);
    }

    if (!(await verify_csrf(req, config.SESSION_SECRET, session.session_id))) {
      log.warn("login.csrf.rejected");
      return error_response(csrf_invalid, config);
    }

    const provider_config = await get_provider_config(config);
    const nonce = client.randomNonce();
    const state = client.randomState();

    const redirect_url = client.buildAuthorizationUrl(
      provider_config,
      obj_to_url_params({
        nonce,
        state,
        redirect_uri: `${config.HOST}${config.CALLBACK_URL}`,
        scope: config.PC_SCOPES,
        ...extra_params,
      }),
    );

    // Reuse the existing session — no new cookie needed.
    session_store.set(session.session_id, {
      authorization_url: redirect_url.href,
      nonce,
      state,
    });
    log.debug("login.redirected", {
      authorization_endpoint:
        provider_config.serverMetadata().authorization_endpoint,
      extra_params,
      scope: config.PC_SCOPES,
    });

    return new Response(null, {
      status: 302,
      headers: { Location: redirect_url.toString() },
    });
  };
};

const handle_callback = async (
  req: Request,
  config: AppConfig,
  session_store: SessionStore,
): Promise<Response> => {
  const session = await session_store.get(req);
  if (!session) {
    log.warn("login_callback.session.missing");
    return error_response(callback_session_missing, config);
  }

  // Replayed callback (refresh/back button): the state was already consumed
  // by a previous pass — send the user home instead of failing the grant.
  if (!session.data.state) {
    log.info("login_callback.replayed");
    return new Response(null, { status: 302, headers: { Location: "/" } });
  }

  const current_url = new URL(req.url);
  if (current_url.searchParams.get("error")) {
    throw new client.AuthorizationResponseError(
      `${current_url.searchParams.get("error")} - ${current_url.searchParams.get("error_description")}`,
      { cause: current_url.searchParams },
    );
  }

  const provider_config = await get_provider_config(config);

  // Behind Scalingo's TLS-terminating proxy req.url is http:// — rebuild the
  // callback URL on the public HOST so the redirect_uri sent to the token
  // endpoint matches the one sent to the authorization endpoint.
  const callback_url = new URL(
    `${config.HOST}${config.CALLBACK_URL}${current_url.search}`,
  );

  const tokens = await client.authorizationCodeGrant(
    provider_config,
    callback_url,
    {
      expectedNonce: session.data.nonce,
      expectedState: session.data.state,
    },
  );

  const claims = tokens.claims();
  log.debug("token.exchanged", {
    acr: claims?.acr,
    amr: claims?.amr,
    expires_in: tokens.expires_in,
    scope: tokens.scope,
    token_type: tokens.token_type,
  });
  const userinfo = await client.fetchUserInfo(
    provider_config,
    tokens.access_token,
    claims?.sub ?? "",
  );
  log.debug("userinfo.fetched", { claim_names: Object.keys(userinfo) });

  session_store.set(session.session_id, {
    userinfo: userinfo as Record<string, unknown>,
    idtoken: claims as Record<string, unknown>,
    id_token_hint: tokens.id_token,
    oauth2token: tokens,
  });

  return new Response(null, { status: 302, headers: { Location: "/" } });
};

const handle_logout = async (
  req: Request,
  config: AppConfig,
  session_store: SessionStore,
): Promise<Response> => {
  const session = await session_store.get(req);
  if (!session)
    return new Response(null, { status: 302, headers: { Location: "/" } });

  if (!(await verify_csrf(req, config.SESSION_SECRET, session.session_id))) {
    log.warn("logout.csrf.rejected");
    return error_response(csrf_invalid, config);
  }

  const id_token_hint = session.data.id_token_hint;
  session_store.delete(session.session_id);
  log.debug("session.deleted", {
    has_id_token_hint: id_token_hint !== undefined,
  });

  if (!id_token_hint) {
    return new Response(null, { status: 302, headers: { Location: "/" } });
  }

  const provider_config = await get_provider_config(config);

  const redirect_url = client.buildEndSessionUrl(
    provider_config,
    obj_to_url_params({
      post_logout_redirect_uri: `${config.HOST}/`,
      id_token_hint,
    }),
  );

  return new Response(null, {
    status: 302,
    headers: { Location: redirect_url.toString() },
  });
};

const access_log: Middleware = (req, route, next) => {
  const incoming_id = req.headers.get("x-request-id");
  const request_id =
    incoming_id && /^[\w.-]{1,128}$/.test(incoming_id)
      ? incoming_id
      : crypto.randomUUID();
  return with_request_id(request_id, async () => {
    const started_at = performance.now();
    const response = await next();
    log.info("http.server.request.completed", {
      duration_ms: Math.round(performance.now() - started_at),
      "http.request.method": req.method,
      "http.response.status_code": response.status,
      ...(route
        ? { "http.route": route }
        : {
            "url.path": new URL(req.url).pathname.replace(
              /^\/ordonnance\/[^/]+/,
              "/ordonnance/:token",
            ),
          }),
    });
    return response;
  });
};

export function create_server(
  port: number | string,
  session_store: SessionStore,
  config: AppConfig,
) {
  const diagnoses = create_sealer(config.SESSION_SECRET, "diagnostic");
  const prescriptions = create_sealer(config.SESSION_SECRET, "ordonnance");

  const { fallback, route } = create_app({
    middleware: access_log,
    on_error: (error) => {
      const page = explain_error(error);
      log[page.status < 500 ? "warn" : "error"](
        "http.server.request.exception",
        {
          ...exception_attributes(error),
          diagnosis_details: page.details,
          diagnosis_title: page.title,
          "http.response.status_code": page.status,
        },
      );
      return error_response(page, config);
    },
  });

  return Bun.serve({
    port,
    routes: Object.fromEntries([
      route("/", async (req) => {
        let session = await session_store.get(req);
        let new_cookie: string | null = null;

        if (!session) {
          const created = await session_store.create(config.NODE_ENV);
          session = { session_id: created.session_id, data: {} };
          new_cookie = created.cookie;
        }

        const csrf_token = Bun.CSRF.generate(
          csrf_secret(config.SESSION_SECRET, session.session_id),
        );

        const html = render_home(
          session.data.userinfo,
          session.data.idtoken,
          csrf_token,
        );

        const headers = new Headers({
          "Content-Type": "text/html; charset=utf-8",
        });
        if (new_cookie) headers.set("Set-Cookie", new_cookie);

        return new Response(html, { headers });
      }),
      ["/common.css", new Response(Bun.file(`${root}/public/common.css`))],
      ["/welcome.svg", new Response(Bun.file(`${root}/public/welcome.svg`))],
      route("/login", {
        POST: make_login_handler(config, session_store, {
          claims: { id_token: { acr: null, amr: null, auth_time: null } },
        }),
      }),
      route("/force-2fa", {
        POST: make_login_handler(config, session_store, {
          login_type: "force_2fa",
          claims: {
            id_token: {
              acr: {
                essential: true,
                values: [
                  config.ACR_VALUE_FOR_EIDAS2,
                  config.ACR_VALUE_FOR_EIDAS3,
                  config.ACR_VALUE_FOR_SELF_ASSERTED_2FA,
                  config.ACR_VALUE_FOR_CONSISTENCY_CHECKED_2FA,
                  config.ACR_VALUE_FOR_EIDAS0_MFA,
                  config.ACR_VALUE_FOR_EIDAS1_MFA,
                ],
              },
              amr: null,
              auth_time: null,
            },
          },
        }),
      }),
      route("/force-certification-dirigeant", {
        POST: make_login_handler(config, session_store, {
          login_type: "certification_dirigeant",
          claims: {
            id_token: {
              acr: {
                essential: true,
                values: [
                  config.ACR_VALUE_FOR_CERTIFICATION_DIRIGEANT,
                  config.ACR_VALUE_FOR_CERTIFICATION_DIRIGEANT_2FA,
                ],
              },
              amr: null,
              auth_time: null,
            },
          },
        }),
      }),
      route("/login-full-acr", {
        POST: make_login_handler(config, session_store, {
          login_type: "login_full_acr",
          claims: {
            id_token: {
              amr: { essential: true },
              acr: {
                essential: true,
                values: [
                  config.ACR_VALUE_FOR_EIDAS0,
                  config.ACR_VALUE_FOR_EIDAS0_MFA,
                  config.ACR_VALUE_FOR_EIDAS1,
                  config.ACR_VALUE_FOR_EIDAS1_MFA,
                  config.ACR_VALUE_FOR_EIDAS2,
                  config.ACR_VALUE_FOR_EIDAS3,
                ],
              },
            },
          },
        }),
      }),
      route("/login-callback", {
        GET: (req) => handle_callback(req, config, session_store),
      }),
      route("/logout", {
        POST: (req) => handle_logout(req, config, session_store),
      }),
      route("/ordonnance", {
        POST: async (req) => {
          const form = Object.fromEntries(await req.formData());
          const patient = patient_schema.safeParse(form);
          const diagnosis =
            typeof form.diagnosis === "string"
              ? await diagnoses.unseal(form.diagnosis, error_page_schema)
              : undefined;
          if (!patient.success || !diagnosis) {
            log.info("prescription.incomplete", {
              diagnosis_readable: diagnosis !== undefined,
              invalid_fields: patient.success
                ? []
                : patient.error.issues.map(({ path }) => path.join(".")),
            });
            return plain_error_response(prescription_incomplete);
          }

          const session = await session_store.get(req);
          const token = await prescriptions.seal({
            authorization_url: session?.data.authorization_url,
            diagnosis,
            issued_at: Date.now(),
            patient: patient.data,
          });
          log.debug("prescription.issued", {
            diagnosis_title: diagnosis.title,
            reference: prescription_reference(token),
          });
          return new Response(null, {
            status: 303,
            headers: { Location: `/ordonnance/${token}` },
          });
        },
      }),
      route("/ordonnance/:token", {
        GET: async (req) => {
          const reference = prescription_reference(req.params.token);
          const prescription = await prescriptions.unseal(
            req.params.token,
            prescription_schema,
          );
          if (!prescription) {
            log.info("prescription.unreadable", { reference });
            return plain_error_response(prescription_unreadable);
          }
          if (Date.now() > prescription.issued_at + prescription_lifetime_ms) {
            log.info("prescription.expired", {
              issued_at: new Date(prescription.issued_at).toISOString(),
              reference,
            });
            return plain_error_response(prescription_expired);
          }
          log.debug("prescription.viewed", { reference });
          return new Response(
            render_prescription({
              prescription,
              reference,
              share_url: `${config.HOST}/ordonnance/${req.params.token}`,
            }),
            {
              headers: {
                "Cache-Control": "private, no-store",
                "Content-Type": "text/html; charset=utf-8",
              },
            },
          );
        },
      }),
      ["/dsfr/*", { dir: `${root}/node_modules/@gouvfr/dsfr/dist` }],
    ]),
    fetch: fallback(async (req) => {
      if (dev_oidc) {
        const dev_response = await dev_oidc(req);
        if (dev_response) return dev_response;
      }
      return plain_error_response(not_found);
    }),
  });
}
