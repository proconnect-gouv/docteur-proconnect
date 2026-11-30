import { prescription_lifetime_ms, type Prescription } from "../prescription";
import { render_diagnosis } from "./error";
import { escape_html, render_document } from "./layout";

const partner_support_email = "support.partenaires@mail.proconnect.gouv.fr";
const user_help_center = "https://proconnect.crisp.help/fr/";

const patient_fields = [
  { autocomplete: "given-name", label: "Prénom", max: 100, name: "first_name" },
  { autocomplete: "family-name", label: "Nom", max: 100, name: "last_name" },
  { autocomplete: "email", label: "Adresse email", max: 254, name: "email" },
] as const;

const optional_fields = [
  {
    hint: "Par exemple ProConnect Identité, ou le compte de votre ministère",
    label: "Fournisseur d'identité utilisé",
    name: "identity_provider",
  },
  {
    hint: "Nom ou SIRET",
    label: "Organisation",
    name: "organization",
  },
] as const;

export function render_prescription_form(sealed_diagnosis: string): string {
  return `
        <section class="fr-accordion fr-mb-5w">
          <h2 class="fr-accordion__title">
            <button type="button" class="fr-accordion__btn" aria-expanded="false" aria-controls="ordonnance">
              Obtenir une ordonnance pour le support
            </button>
          </h2>
          <div class="fr-collapse" id="ordonnance">
            <p class="fr-text--sm">
              Le Docteur rédige une ordonnance avec ce diagnostic et vos informations.
              Vous obtenez un lien à transmettre au support ProConnect.
            </p>
            <form action="/ordonnance" method="post">
              <input type="hidden" name="diagnosis" value="${escape_html(sealed_diagnosis)}" />
              ${patient_fields
                .map(
                  ({ autocomplete, label, max, name }) => `
              <div class="fr-input-group">
                <label class="fr-label" for="ordonnance-${name}">${label} (obligatoire)</label>
                <input class="fr-input" id="ordonnance-${name}" name="${name}" type="${name === "email" ? "email" : "text"}" autocomplete="${autocomplete}" maxlength="${max}" required />
              </div>`,
                )
                .join("")}
              ${optional_fields
                .map(
                  ({ hint, label, name }) => `
              <div class="fr-input-group">
                <label class="fr-label" for="ordonnance-${name}">${label}
                  <span class="fr-hint-text">${hint}</span>
                </label>
                <input class="fr-input" id="ordonnance-${name}" name="${name}" type="text" maxlength="200" />
              </div>`,
                )
                .join("")}
              <div class="fr-input-group">
                <label class="fr-label" for="ordonnance-description">Que faisiez-vous ?
                  <span class="fr-hint-text">Le service visité, le bouton cliqué, ce qui s'est affiché</span>
                </label>
                <textarea class="fr-input" id="ordonnance-description" name="description" maxlength="2000" rows="4"></textarea>
              </div>
              <button class="fr-btn" type="submit">Rédiger l'ordonnance</button>
            </form>
          </div>
        </section>`;
}

export function render_prescription({
  prescription: { authorization_url, diagnosis, issued_at, patient },
  reference,
  share_url,
}: {
  prescription: Prescription;
  reference: string;
  share_url: string;
}): string {
  const full_name = `${patient.first_name} ${patient.last_name}`;
  const format_day = new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "long",
    timeZone: "Europe/Paris",
  });
  const mailto = `mailto:${partner_support_email}?${new URLSearchParams({
    body: `Bonjour,\n\nVoici mon ordonnance Docteur ProConnect n° ${reference} :\n${share_url}\n\n${full_name}`,
    subject: `Ordonnance Docteur ProConnect n° ${reference} : ${diagnosis.title}`,
  })
    .toString()
    .replaceAll("+", "%20")}`;
  const lab_results = [
    ...(diagnosis.details ?? []),
    ...(authorization_url
      ? [["Dernière requête /authorize", authorization_url] as const]
      : []),
  ];

  const content = `
  <main class="fr-container fr-py-5w">
    <div class="fr-grid-row fr-grid-row--center">
      <div class="fr-col-12 fr-col-lg-9">
        <article class="pc-ordonnance" aria-labelledby="ordonnance-titre">
          <div class="fr-grid-row fr-grid-row--gutters">
            <div class="fr-col-12 fr-col-md-7 pc-ordonnance__prescripteur">
              <img src="/dsfr/artwork/pictograms/health/doctor.svg" alt="" width="64" height="64" />
              <div>
                <p class="fr-h5 fr-mb-0">Docteur ProConnect</p>
                <p class="fr-text--sm fr-mb-0">Médecine générale des connexions</p>
                <p class="fr-text--sm fr-mb-0">Spécialiste OpenID Connect</p>
                <p class="fr-text--xs fr-mb-0">Consultations en ligne : ${escape_html(new URL(share_url).host)}</p>
              </div>
            </div>
            <div class="fr-col-12 fr-col-md-5 pc-ordonnance__date">
              <p class="fr-mb-0">Le ${format_day.format(issued_at)}</p>
              <p class="fr-text--xs fr-mb-0">Ordonnance n° ${reference}</p>
            </div>
          </div>

          <div class="pc-ordonnance__patient">
            <p class="fr-text--bold fr-mb-0">${escape_html(full_name)}</p>
            ${[patient.email, patient.organization, patient.identity_provider]
              .filter((line) => line)
              .map(
                (line) =>
                  `<p class="fr-text--sm fr-mb-0">${escape_html(line ?? "")}</p>`,
              )
              .join("")}
            <p class="fr-text--xs fr-mb-0 pc-ordonnance__mention">Coordonnées déclarées par le patient</p>
          </div>

          <h1 id="ordonnance-titre" class="pc-ordonnance__titre">Ordonnance</h1>

          ${
            patient.description
              ? `<h2 class="fr-h6 fr-mb-1w">Motif de consultation</h2>
          <p class="fr-mb-3w pc-ordonnance__motif">${escape_html(patient.description)}</p>`
              : ""
          }

          <h2 class="fr-h6 fr-mb-1w">Diagnostic</h2>
          <p class="fr-text--bold fr-mb-0">${escape_html(diagnosis.title)} (erreur ${diagnosis.status})</p>
          <p class="fr-mb-2w">${escape_html(diagnosis.message)}</p>
          ${render_diagnosis({ ...diagnosis, details: [], docs: [], remedies: [] })}

          <h2 class="fr-h6 fr-mb-1w">Traitement</h2>
          <ol class="fr-mb-2w">
            ${(diagnosis.remedies ?? [])
              .map((remedy) => `<li>${escape_html(remedy)}</li>`)
              .join("")}
          </ol>
          ${
            (diagnosis.docs ?? []).length > 0
              ? `<p class="fr-text--sm fr-mb-1w"><em>À lire, pour comprendre :</em></p>
          <ul class="fr-mb-3w">
            ${(diagnosis.docs ?? [])
              .map(
                ({ href, title }) =>
                  `<li><a class="fr-link" href="${escape_html(href)}" target="_blank" rel="noopener" title="${escape_html(title)} - nouvelle fenêtre">${escape_html(title)}</a></li>`,
              )
              .join("")}
          </ul>`
              : ""
          }

          ${
            lab_results.length > 0
              ? `<h2 class="fr-h6 fr-mb-1w">Résultats d'analyses</h2>
          <dl class="fr-mb-3w pc-ordonnance__analyses">
            ${lab_results
              .map(
                ([label, value]) =>
                  `<dt class="fr-text--bold fr-text--sm fr-mb-0">${escape_html(label)}</dt><dd class="fr-text--sm fr-mb-1w"><code>${escape_html(value)}</code></dd>`,
              )
              .join("")}
          </dl>`
              : ""
          }

          <div class="pc-ordonnance__signature">
            <p class="pc-ordonnance__paraphe fr-mb-0" aria-hidden="true">Dr ProConnect</p>
            <p class="fr-text--xs fr-mb-0">Signée électroniquement : ce lien est chiffré et ne peut pas être modifié.</p>
          </div>

          <p class="fr-text--xs fr-mb-0 pc-ordonnance__mention">
            Ordonnance valable jusqu'au ${format_day.format(issued_at + prescription_lifetime_ms)}.
            Elle contient des informations personnelles : ne la transmettez qu'au support ProConnect.
          </p>
        </article>

        <section class="fr-mt-5w pc-ordonnance-actions" aria-labelledby="transmettre">
          <h2 id="transmettre">Transmettre au support</h2>
          <div class="fr-input-group">
            <label class="fr-label" for="lien-ordonnance">Lien de cette ordonnance
              <span class="fr-hint-text">Il contient vos informations : ne le partagez qu'avec le support ProConnect.</span>
            </label>
            <input class="fr-input" id="lien-ordonnance" type="url" readonly value="${escape_html(share_url)}" />
          </div>
          <div class="fr-grid-row fr-grid-row--gutters">
            <div class="fr-col-12 fr-col-md-6">
              <h3 class="fr-h6">Vous n'arrivez pas à vous connecter à un service ?</h3>
              <p class="fr-text--sm">Le centre d'aide ProConnect accompagne les usagers : joignez-y le lien de cette ordonnance.</p>
              <a class="fr-btn" href="${user_help_center}" target="_blank" rel="noopener" title="Centre d'aide ProConnect - nouvelle fenêtre">Contacter le centre d'aide ProConnect</a>
            </div>
            <div class="fr-col-12 fr-col-md-6">
              <h3 class="fr-h6">Vous intégrez ProConnect dans votre service ?</h3>
              <p class="fr-text--sm">Le service partenaires accompagne les équipes techniques des Fournisseurs de Service et d'Identité.</p>
              <a class="fr-btn fr-btn--secondary" href="${escape_html(mailto)}">Écrire au service partenaires</a>
            </div>
          </div>
          <ul class="fr-btns-group fr-btns-group--inline-md fr-mt-3w">
            <li><a class="fr-btn fr-btn--tertiary" href="/">Retour à l'accueil</a></li>
          </ul>
        </section>
      </div>
    </div>
  </main>
`;
  return render_document({
    body: content,
    body_class: "pc-bureau",
    title: `Ordonnance n° ${reference} - Docteur ProConnect`,
  });
}
