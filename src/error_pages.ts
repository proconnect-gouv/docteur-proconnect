import { z } from "zod";
import * as client from "openid-client";
import type { DocLink, ErrorPage } from "./views/error";

const docs_url = "https://partenaires.proconnect.gouv.fr/docs";

const docs = {
  aide_support: {
    href: `${docs_url}/fournisseur-service/aide_support`,
    title: "Aide et support partenaires",
  },
  flux_oidc: {
    href: `${docs_url}/ressources/flux_oidc`,
    title: "Flux OpenID Connect",
  },
  implementation_technique: {
    href: `${docs_url}/fournisseur-service/implementation_technique`,
    title: "Implémentation technique (Authorization Code Flow)",
  },
  invalid_client: {
    href: `${docs_url}/fournisseur-service/invalid_client`,
    title: "Erreur invalid_client",
  },
  referentiel_ip: {
    href: `${docs_url}/fournisseur-service/referentiel-IP`,
    title: "Référentiel IP",
  },
  scope_claims: {
    href: `${docs_url}/fournisseur-service/scope-claims`,
    title: "Scopes et claims",
  },
  sso: {
    href: `${docs_url}/fournisseur-service/sso`,
    title: "SSO et connexion silencieuse (prompt=none)",
  },
  troubleshooting: {
    href: `${docs_url}/fournisseur-service/troubleshooting-fs`,
    title: "Messages d'erreur",
  },
  valeur_ac_domain: {
    href: `${docs_url}/ressources/valeur_ac_domain`,
    title: "Valeur de PROCONNECT_DOMAIN",
  },
} as const satisfies Record<string, DocLink>;

const connection_lost_pictogram =
  "/dsfr/artwork/pictograms/system/connection-lost.svg";

const relaunch = "Relancez la connexion depuis la page d'accueil.";
const report_if_it_persists =
  "Si l'erreur revient, transmettez une ordonnance au support.";
const docteur_configuration =
  "Rien à corriger de votre côté : l'erreur vient de la configuration de Docteur ProConnect. Transmettez une ordonnance au service partenaires.";
const one_tab_only =
  "Fermez les autres onglets ouverts sur Docteur ProConnect.";

export const not_found: ErrorPage = {
  message: "La page que vous cherchez est introuvable.",
  remedies: ["Vérifiez l'adresse, ou repartez de la page d'accueil."],
  status: 404,
  title: "Page non trouvée",
};

export const prescription_incomplete: ErrorPage = {
  causes: [
    "Le prénom, le nom et une adresse email valide sont obligatoires.",
    "Le diagnostic joint au formulaire est illisible : la page d'erreur d'origine a été modifiée.",
  ],
  message: "L'ordonnance n'a pas pu être rédigée.",
  remedies: [
    "Revenez à la page d'erreur, remplissez le prénom, le nom et l'adresse email, puis renvoyez le formulaire.",
  ],
  status: 400,
  title: "Ordonnance incomplète",
};

export const prescription_unreadable: ErrorPage = {
  causes: [
    "Le lien a été tronqué ou modifié lors du copier-coller.",
    "Le lien a été émis par une autre instance du Docteur, ou avant un changement de sa clé secrète.",
  ],
  message: "Ce lien ne correspond à aucune ordonnance lisible.",
  remedies: [
    "Copiez à nouveau le lien complet depuis la page de l'ordonnance.",
  ],
  status: 400,
  title: "Ordonnance illisible",
};

export const prescription_expired: ErrorPage = {
  causes: [
    "Une ordonnance reste lisible 30 jours, pour que les informations de l'usager ne circulent pas indéfiniment.",
  ],
  message: "Cette ordonnance a plus de 30 jours.",
  remedies: [
    "Recommencez la connexion depuis la page d'accueil pour obtenir un nouveau diagnostic et une nouvelle ordonnance.",
  ],
  status: 410,
  title: "Ordonnance expirée",
};

export const login_session_missing: ErrorPage = {
  causes: [
    "Docteur ProConnect ouvre une session (cookie) dès la page d'accueil pour y conserver le state et le nonce exigés par ProConnect.",
    "Le formulaire est arrivé sans ce cookie : il a expiré, le navigateur l'a bloqué, ou la page a été ouverte sur une autre adresse que celle du service.",
  ],
  docs: [docs.implementation_technique],
  message: "Votre session a expiré ou votre navigateur bloque les cookies.",
  remedies: [
    "Autorisez les cookies pour ce site.",
    "Rechargez la page d'accueil, puis cliquez à nouveau sur le bouton ProConnect.",
  ],
  status: 403,
  step: "Redirection vers l'authorization_endpoint",
  title: "Session manquante",
};

export const csrf_invalid: ErrorPage = {
  causes: [
    "Chaque bouton embarque un jeton anti-CSRF lié à votre session.",
    "Ce jeton ne correspond plus : la page a été ouverte avant l'expiration de la session, ou dans un autre onglet qui en a créé une nouvelle.",
  ],
  message: "Le formulaire n'est plus valide, veuillez réessayer.",
  remedies: [
    one_tab_only,
    "Rechargez la page d'accueil pour obtenir un formulaire à jour, puis réessayez.",
  ],
  status: 403,
  title: "Session expirée",
};

export const callback_session_missing: ErrorPage = {
  causes: [
    "ProConnect vous a renvoyé vers la redirect_uri, mais la session qui contenait le state et le nonce générés au clic sur le bouton est introuvable.",
    "Sans eux, impossible de vérifier que cette réponse correspond bien à votre demande de connexion.",
    "La session a expiré pendant la connexion, le cookie a été bloqué, le serveur a redémarré, ou l'adresse de retour diffère de celle de départ (par exemple localhost et 127.0.0.1).",
  ],
  docs: [docs.implementation_technique, docs.flux_oidc],
  message: "Votre session a expiré pendant la connexion, veuillez réessayer.",
  remedies: [
    one_tab_only,
    "Relancez la connexion depuis la page d'accueil, sans changer d'adresse en cours de route.",
  ],
  status: 400,
  step: "Retour sur la redirect_uri",
  title: "Session introuvable",
};

const authorization_errors: Record<
  string,
  Pick<ErrorPage, "causes" | "docs" | "remedies">
> = {
  access_denied: {
    causes: [
      "L'usager a annulé la connexion, ou le Fournisseur d'Identité a refusé l'accès à ce compte.",
    ],
    docs: [docs.troubleshooting, docs.aide_support],
    remedies: [
      "Relancez la connexion et allez jusqu'au bout de l'authentification.",
      "Si votre Fournisseur d'Identité refuse l'accès, contactez le support de votre organisation.",
    ],
  },
  invalid_request: {
    causes: [
      "Un paramètre de la requête /authorize est manquant, invalide ou en trop : ProConnect refuse tout paramètre non documenté.",
      "Le state et le nonce doivent faire au moins 32 caractères.",
    ],
    docs: [docs.implementation_technique, docs.troubleshooting],
    remedies: [docteur_configuration],
  },
  invalid_scope: {
    causes: [
      "Un scope demandé dans la requête /authorize n'existe pas ou n'est pas autorisé pour ce Fournisseur de Service.",
    ],
    docs: [docs.scope_claims],
    remedies: [docteur_configuration],
  },
  login_required: {
    causes: [
      "La requête /authorize demandait une connexion silencieuse (prompt=none) alors qu'aucune session ProConnect n'était active.",
      "Le Fournisseur de Service doit alors renvoyer l'usager vers sa page de connexion avec le bouton ProConnect.",
    ],
    docs: [docs.sso],
    remedies: [
      "Relancez la connexion depuis la page d'accueil : la mire ProConnect s'affichera.",
    ],
  },
};

const token_errors: Record<
  string,
  Pick<ErrorPage, "causes" | "docs" | "remedies" | "step">
> = {
  invalid_client: {
    causes: [
      "ProConnect ne reconnaît pas le couple client_id / client_secret envoyé.",
      "Le plus souvent, ces identifiants appartiennent à un autre environnement : intégration et production, Internet et RIE ont des configurations distinctes.",
    ],
    docs: [docs.invalid_client, docs.valeur_ac_domain],
    remedies: [docteur_configuration],
    step: "Échange du code au token_endpoint",
  },
  invalid_grant: {
    causes: [
      "Le code d'autorisation a expiré : il n'est valable que 60 secondes.",
      "Le code a déjà été échangé : il ne sert qu'une fois.",
      "La redirect_uri envoyée au token_endpoint diffère de celle envoyée à /authorize.",
    ],
    docs: [docs.implementation_technique],
    remedies: [
      "Relancez la connexion depuis la page d'accueil et terminez-la sans attendre.",
      "N'actualisez pas la page de retour et n'utilisez pas le bouton Précédent : le code ne sert qu'une fois.",
    ],
    step: "Échange du code au token_endpoint",
  },
};

const client_error_pages: Record<
  string,
  Pick<ErrorPage, "causes" | "docs" | "message" | "remedies" | "title">
> = {
  OAUTH_INVALID_RESPONSE: {
    causes: [
      "Un paramètre de la réponse, cité dans le détail ci-dessous, n'a pas la valeur attendue par Docteur ProConnect.",
    ],
    docs: [docs.implementation_technique],
    message: "La réponse de ProConnect ne respecte pas le format attendu.",
    remedies: [docteur_configuration],
    title: "Réponse de ProConnect invalide",
  },
  OAUTH_JWT_CLAIM_COMPARISON_FAILED: {
    causes: [
      "Un claim de l'id_token, cité dans le détail ci-dessous, n'a pas la valeur attendue par Docteur ProConnect.",
    ],
    docs: [docs.implementation_technique, docs.valeur_ac_domain],
    message:
      "L'id_token renvoyé par ProConnect ne correspond pas à cette demande de connexion.",
    remedies: [docteur_configuration],
    title: "Jeton d'identité rejeté",
  },
  OAUTH_JWT_TIMESTAMP_CHECK_FAILED: {
    causes: [
      "Les dates du jeton (exp, iat, nbf) ne concordent pas avec l'heure du serveur : son horloge est probablement décalée.",
    ],
    docs: [docs.implementation_technique],
    message: "Le jeton renvoyé par ProConnect est expiré ou pas encore valide.",
    remedies: [docteur_configuration],
    title: "Jeton hors de sa période de validité",
  },
  OAUTH_RESPONSE_IS_NOT_CONFORM: {
    causes: [
      "Un endpoint a répondu avec un statut HTTP inattendu : l'URL du fournisseur (PROCONNECT_DOMAIN) est probablement erronée.",
    ],
    docs: [docs.valeur_ac_domain, docs.implementation_technique],
    message: "ProConnect a répondu de façon inattendue.",
    remedies: [docteur_configuration],
    title: "Réponse inattendue de ProConnect",
  },
  OAUTH_RESPONSE_IS_NOT_JSON: {
    causes: [
      "Un endpoint a répondu autre chose que du JSON : l'URL du fournisseur (PROCONNECT_DOMAIN) pointe probablement vers une page web plutôt que vers l'API.",
    ],
    docs: [docs.valeur_ac_domain, docs.implementation_technique],
    message: "ProConnect a répondu de façon inattendue.",
    remedies: [docteur_configuration],
    title: "Réponse inattendue de ProConnect",
  },
};

type FailedCheck = Pick<
  ErrorPage,
  "causes" | "docs" | "message" | "remedies" | "step" | "title"
> & {
  readonly evidence?: (
    cause: unknown,
  ) => ReadonlyArray<readonly [label: string, value: string]>;
};

const expected_claim_evidence =
  (claim: "aud" | "iss") =>
  (cause: unknown): ReadonlyArray<readonly [string, string]> => {
    const parsed = z
      .object({
        claims: z.record(z.string(), z.unknown()),
        expected: z.string(),
      })
      .safeParse(cause);
    return parsed.success
      ? [
          [`${claim} attendu`, JSON.stringify(parsed.data.expected)],
          [`${claim} reçu`, JSON.stringify(parsed.data.claims[claim])],
        ]
      : [];
  };

const timestamp_evidence =
  (claim: "exp" | "nbf") =>
  (cause: unknown): ReadonlyArray<readonly [string, string]> => {
    const parsed = z
      .object({
        claims: z.record(z.string(), z.unknown()),
        now: z.number(),
        tolerance: z.number(),
      })
      .safeParse(cause);
    const timestamp = parsed.data?.claims[claim];
    if (!parsed.success || typeof timestamp !== "number") return [];
    const { now, tolerance } = parsed.data;
    return [
      [`${claim} du jeton`, new Date(timestamp * 1000).toISOString()],
      ["Heure du serveur", new Date(now * 1000).toISOString()],
      ["Écart", `${Math.abs(now - timestamp)} s`],
      ["Tolérance", `${tolerance} s`],
    ];
  };

const issuer_mismatch = {
  causes: [
    "L'émetteur (iss) n'est pas le fournisseur configuré : la réponse vient d'un autre environnement ProConnect (intégration ou production, Internet ou RIE).",
  ],
  docs: [docs.valeur_ac_domain],
  message: "L'émetteur (iss) de la réponse n'est pas le fournisseur configuré.",
  remedies: [docteur_configuration],
  title: "Réponse d'un autre environnement ProConnect",
} as const satisfies FailedCheck;

const state_mismatch = {
  causes: [
    "Le state reçu sur la redirect_uri diffère de celui conservé en session au clic sur le bouton.",
    "Le state protège la redirect_uri contre les attaques CSRF : la connexion a été rejouée, ou lancée depuis un autre onglet qui a remplacé la session.",
  ],
  docs: [docs.implementation_technique],
  message:
    "Le state renvoyé par ProConnect ne correspond pas à celui de votre session.",
  remedies: [one_tab_only, relaunch],
  step: "Retour sur la redirect_uri",
  title: "Réponse d'une autre demande de connexion",
} as const satisfies FailedCheck;

const failed_checks_by_library_message: Record<string, FailedCheck> = {
  'unexpected "iss" (issuer) response parameter value': {
    ...issuer_mismatch,
    evidence: (cause) => {
      const parsed = z
        .object({
          expected: z.string(),
          parameters: z.instanceof(URLSearchParams),
        })
        .safeParse(cause);
      return parsed.success
        ? [
            ["iss attendu", JSON.stringify(parsed.data.expected)],
            ["iss reçu", JSON.stringify(parsed.data.parameters.get("iss"))],
          ]
        : [];
    },
    step: "Retour sur la redirect_uri",
  },
  'response parameter "state" missing': state_mismatch,
  'unexpected "state" response parameter value': state_mismatch,
  'unexpected ID Token "nonce" claim value': {
    causes: [
      "Le nonce de l'id_token diffère de celui conservé en session au clic sur le bouton.",
      "Le nonce empêche de rejouer un id_token : la connexion a été rejouée, ou lancée depuis un autre onglet qui a remplacé la session.",
    ],
    docs: [docs.implementation_technique],
    message:
      "Le nonce de l'id_token ne correspond pas à celui de votre session.",
    remedies: [one_tab_only, relaunch],
    step: "Réception de l'id_token et de l'access_token",
    title: "Jeton d'une autre demande de connexion",
  },
  'unexpected JWT "alg" header parameter': {
    causes: [
      "Le jeton est signé avec un autre algorithme (alg) que celui déclaré à ProConnect lors de l'inscription du Fournisseur de Service (RS256, ES256 ou HS256).",
    ],
    docs: [docs.implementation_technique],
    evidence: (cause) => {
      const parsed = z
        .object({
          expected: z.union([z.string(), z.array(z.string())]),
          header: z.object({ alg: z.string() }),
        })
        .safeParse(cause);
      return parsed.success
        ? [
            ["alg attendu", JSON.stringify(parsed.data.expected)],
            ["alg reçu", JSON.stringify(parsed.data.header.alg)],
          ]
        : [];
    },
    message: "Le jeton n'est pas signé avec l'algorithme attendu.",
    remedies: [docteur_configuration],
    title: "Algorithme de signature inattendu",
  },
  'unexpected JWT "aud" (audience) claim value': {
    causes: [
      "Le jeton est destiné à un autre client (aud) : le client_id configuré n'est pas celui de cet environnement ProConnect.",
    ],
    docs: [docs.invalid_client, docs.valeur_ac_domain],
    evidence: expected_claim_evidence("aud"),
    message:
      "Le destinataire (aud) de l'id_token n'est pas le client_id configuré.",
    remedies: [docteur_configuration],
    title: "Jeton destiné à un autre client",
  },
  'unexpected JWT "exp" (expiration time) claim value, expiration is past current timestamp':
    {
      causes: [
        "Le jeton a expiré (exp) avant d'être vérifié : l'horloge du serveur est en avance sur celle de ProConnect, ou le jeton a été vérifié trop tard.",
      ],
      docs: [docs.implementation_technique],
      evidence: timestamp_evidence("exp"),
      message:
        "L'id_token avait déjà expiré quand Docteur ProConnect l'a vérifié.",
      remedies: [docteur_configuration],
      title: "Jeton expiré",
    },
  'unexpected JWT "iss" (issuer) claim value': {
    ...issuer_mismatch,
    evidence: expected_claim_evidence("iss"),
  },
  'unexpected JWT "nbf" (not before) claim value': {
    causes: [
      "Le jeton n'est pas encore valide (nbf) : l'horloge du serveur est en retard sur celle de ProConnect.",
    ],
    docs: [docs.implementation_technique],
    evidence: timestamp_evidence("nbf"),
    message: "L'id_token n'est valable qu'à partir d'une date future.",
    remedies: [docteur_configuration],
    title: "Jeton pas encore valide",
  },
};

const unexpected_error: ErrorPage = {
  causes: [
    "Cette erreur n'est pas répertoriée : son détail complet figure dans les journaux du serveur.",
  ],
  docs: [docs.troubleshooting, docs.aide_support],
  message: "Essayez de rafraîchir la page ou bien réessayez plus tard.",
  pictogram: connection_lost_pictogram,
  remedies: [relaunch, report_if_it_persists],
  status: 500,
  title: "Erreur inattendue",
};

export function explain_error(error: unknown): ErrorPage {
  if (error instanceof client.AuthorizationResponseError) {
    return {
      causes: [
        "ProConnect ou le Fournisseur d'Identité a renvoyé un code d'erreur vers la redirect_uri au lieu d'un code d'autorisation.",
      ],
      docs: [docs.troubleshooting, docs.aide_support],
      remedies: [relaunch, report_if_it_persists],
      ...authorization_errors[error.error],
      details: [
        ["error", error.error],
        ...(error.error_description
          ? [["error_description", error.error_description] as const]
          : []),
      ],
      message: "ProConnect a interrompu la connexion et renvoyé une erreur.",
      status: 400,
      step: "Authentification sur ProConnect",
      title: "Connexion refusée par ProConnect",
    };
  }

  if (error instanceof client.ResponseBodyError) {
    return {
      causes: [
        "ProConnect a rejeté la requête : le code error ci-dessous en indique la raison.",
      ],
      docs: [docs.troubleshooting, docs.aide_support],
      remedies: [report_if_it_persists],
      ...token_errors[error.error],
      details: [
        ["Endpoint", error.response.url],
        ["Statut HTTP", String(error.status)],
        ["error", error.error],
        ...(error.error_description
          ? [["error_description", error.error_description] as const]
          : []),
      ],
      message:
        "ProConnect a refusé un appel de serveur à serveur fait par Docteur ProConnect.",
      status: 502,
      title: "Requête refusée par ProConnect",
    };
  }

  if (error instanceof client.WWWAuthenticateChallengeError) {
    return {
      causes: [
        "L'access_token a expiré (il est valable une heure) ou n'a pas été émis pour ce client.",
      ],
      details: error.cause.map(
        ({ parameters, scheme }) =>
          [
            "WWW-Authenticate",
            `${scheme} ${JSON.stringify(parameters)}`,
          ] as const,
      ),
      docs: [docs.implementation_technique],
      message: "Le userinfo_endpoint de ProConnect a refusé l'access_token.",
      remedies: [relaunch, report_if_it_persists],
      status: 502,
      step: "Appel au userinfo_endpoint",
      title: "Jeton d'accès refusé par ProConnect",
    };
  }

  if (
    error instanceof TypeError &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    return {
      causes: [
        "L'URL du fournisseur (PROCONNECT_DOMAIN) est erronée ou désigne un autre réseau (Internet ou RIE).",
        "Un pare-feu bloque les appels sortants vers les adresses IP de ProConnect.",
        "ProConnect est momentanément indisponible.",
      ],
      details: [
        ["Code", error.code],
        ["Message", error.message],
      ],
      docs: [docs.valeur_ac_domain, docs.referentiel_ip],
      message: "Docteur ProConnect n'a pas pu joindre le serveur ProConnect.",
      remedies: ["Réessayez dans quelques minutes.", report_if_it_persists],
      pictogram: connection_lost_pictogram,
      status: 502,
      title: "ProConnect injoignable",
    };
  }

  if (error instanceof client.ClientError) {
    const reason = error.cause instanceof Error ? error.cause : undefined;
    const { evidence, ...failed_check } =
      (reason && failed_checks_by_library_message[reason.message]) ?? {};
    return {
      ...unexpected_error,
      ...client_error_pages[error.code ?? ""],
      ...failed_check,
      details: [
        ...(error.code ? [["Code", error.code] as const] : []),
        ["Message", error.message],
        ...(reason ? [["Détail", reason.message] as const] : []),
        ...(evidence && reason ? evidence(reason.cause) : []),
        ...(error.cause instanceof Response
          ? [
              ["Endpoint", error.cause.url] as const,
              ["Statut HTTP", String(error.cause.status)] as const,
            ]
          : []),
      ],
    };
  }

  return unexpected_error;
}
