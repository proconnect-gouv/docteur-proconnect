import { z } from "zod";
import { escape_html, render_layout } from "./layout";

export const oidc_flow_steps = [
  "Redirection vers l'authorization_endpoint",
  "Authentification sur ProConnect",
  "Retour sur la redirect_uri",
  "Échange du code au token_endpoint",
  "Réception de l'id_token et de l'access_token",
  "Appel au userinfo_endpoint",
  "Réception des informations de l'usager",
] as const;

const doc_link_schema = z.object({ href: z.string(), title: z.string() });

export type DocLink = z.infer<typeof doc_link_schema>;

export const error_page_schema = z.object({
  causes: z.array(z.string()).readonly().optional(),
  details: z
    .array(z.tuple([z.string(), z.string()]).readonly())
    .readonly()
    .optional(),
  docs: z.array(doc_link_schema).readonly().optional(),
  message: z.string(),
  pictogram: z.string().optional(),
  remedies: z.array(z.string()).readonly().optional(),
  status: z.number(),
  step: z.enum(oidc_flow_steps).optional(),
  title: z.string(),
});

export type ErrorPage = z.infer<typeof error_page_schema>;

export function render_diagnosis({
  causes = [],
  details = [],
  docs = [],
  remedies = [],
  step,
}: ErrorPage): string {
  return `
        ${
          step
            ? `<div class="fr-stepper">
          <h2 class="fr-stepper__title">
            ${escape_html(step)}
            <span class="fr-stepper__state">Étape ${oidc_flow_steps.indexOf(step) + 1} sur ${oidc_flow_steps.length} du flux OpenID Connect</span>
          </h2>
          <div class="fr-stepper__steps" data-fr-current-step="${oidc_flow_steps.indexOf(step) + 1}" data-fr-steps="${oidc_flow_steps.length}"></div>
        </div>`
            : ""
        }
        ${
          causes.length > 0
            ? `<h2 class="fr-h6 fr-mb-1w">Pourquoi ?</h2>
        <ul class="fr-mb-3w">
          ${causes.map((cause) => `<li>${escape_html(cause)}</li>`).join("")}
        </ul>`
            : ""
        }
        ${
          remedies.length > 0
            ? `<h2 class="fr-h6 fr-mb-1w">Que faire ?</h2>
        <ol class="fr-mb-3w">
          ${remedies.map((remedy) => `<li>${escape_html(remedy)}</li>`).join("")}
        </ol>`
            : ""
        }
        ${
          details.length > 0
            ? `<h2 class="fr-h6 fr-mb-1w">Détails techniques</h2>
        <dl class="fr-mb-3w">
          ${details
            .map(
              ([label, value]) =>
                `<dt class="fr-text--bold">${escape_html(label)}</dt><dd class="fr-mb-1w"><code>${escape_html(value)}</code></dd>`,
            )
            .join("")}
        </dl>`
            : ""
        }
        ${
          docs.length > 0
            ? `<h2 class="fr-h6 fr-mb-1w">Documentation ProConnect</h2>
        <ul class="fr-mb-3w">
          ${docs
            .map(
              ({ href, title }) =>
                `<li><a class="fr-link" href="${escape_html(href)}" target="_blank" rel="noopener" title="${escape_html(title)} - nouvelle fenêtre">${escape_html(title)}</a></li>`,
            )
            .join("")}
        </ul>`
            : ""
        }`;
}

// DSFR "Page d'erreur" template:
// https://www.systeme-de-design.gouv.fr/composants-et-modeles/modeles/pages-d-erreurs
export function render_error(
  page: ErrorPage,
  prescription_form: string,
): string {
  const {
    message,
    pictogram = "/dsfr/artwork/pictograms/system/error.svg",
    status,
    title,
  } = page;
  const content = `
  <div class="fr-container">
    <div class="fr-my-7w fr-mt-md-12w fr-mb-md-10w fr-grid-row fr-grid-row--gutters fr-grid-row--middle fr-grid-row--center">
      <div class="fr-py-0 fr-col-12 fr-col-md-6">
        <h1>${escape_html(title)}</h1>
        <p class="fr-text--sm fr-mb-3w">Erreur ${status}</p>
        <p class="fr-text--lead fr-mb-3w">${escape_html(message)}</p>
        ${render_diagnosis(page)}
        ${prescription_form}
        <p class="fr-text--sm fr-mb-5w">
          Si le problème persiste, vous pouvez recommencer depuis la page d'accueil.
        </p>
        <ul class="fr-btns-group fr-btns-group--inline-md">
          <li>
            <a class="fr-btn" href="/">Retour à l'accueil</a>
          </li>
        </ul>
      </div>
      <div class="fr-col-12 fr-col-md-3 fr-col-offset-md-1 fr-px-6w fr-px-md-0 fr-py-0">
        <img src="${pictogram}" alt="" width="160" height="160" />
      </div>
    </div>
  </div>
`;
  return render_layout(`${title} - Docteur ProConnect`, content);
}
