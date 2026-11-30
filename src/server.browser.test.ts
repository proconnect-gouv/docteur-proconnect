import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { parse_config } from "./config";
import { set_log_level } from "./log";
import { create_sealer } from "./prescription";
import { create_server } from "./server";
import { create_session_store } from "./session";

const config = parse_config();
set_log_level(config.LOG_LEVEL);

let server: ReturnType<typeof create_server>;

// Each test needs a fresh Chrome profile — without this, Chrome reuses cookies
// between WebView instances in CI and the previous test's session leaks in.
const make_web_view_options = (): ConstructorParameters<
  typeof Bun.WebView
>[0] =>
  process.platform === "linux"
    ? {
        backend: {
          type: "chrome",
          argv: [
            "--no-sandbox",
            `--user-data-dir=/tmp/bun-webview-${crypto.randomUUID()}`,
          ],
        },
      }
    : {};

// Waits by default: polls until the page text contains `text`, then returns
// the full text. evaluate can fail mid-navigation — treat as "not yet".
const page_text = async (view: Bun.WebView, text: string) => {
  const deadline = Date.now() + 10_000;
  while (true) {
    const body = (await view
      .evaluate(`document.body.textContent`)
      .catch(() => "")) as string;
    if (body.includes(text)) return body;
    if (Date.now() > deadline) {
      throw new Error(
        `Timed out waiting for ${JSON.stringify(text)}\nLast page text: ${body}`,
      );
    }
    await Bun.sleep(50);
  }
};

const click_text = async (view: Bun.WebView, text: string) =>
  view.evaluate(
    `[...document.querySelectorAll('button,a,input[type=submit]')]
      .find(el => el.textContent.includes(${JSON.stringify(text)}))?.click()`,
  );

// Click the ProConnect button inside the section whose heading contains section_text.
// Used when multiple "S'identifier avec ProConnect" buttons appear on the same page.
const click_proconnect_near = async (view: Bun.WebView, section_text: string) =>
  view.evaluate(
    `[...document.querySelectorAll('#table-connexion tbody tr')]
      .find(tr => tr.textContent.includes(${JSON.stringify(section_text)}))
      ?.querySelector('button')
      ?.click()`,
  );

// Fresh store + server per test: in CI, Chrome can reuse a still-running
// instance and leak cookies across WebViews despite the fresh profile above.
// A new store does not know the leaked session ID, so the test starts
// logged out no matter what the browser sends.
beforeEach(() => {
  const session_store = create_session_store(config.SESSION_SECRET);
  server = create_server(config.PORT, session_store, config);
});

afterEach(async () => {
  await server.stop(true);
});

const base_url = `http://localhost:${config.PORT}`;

describe("Page d'accueil", () => {
  it("accueille l'utilisateur", async () => {
    await using view = new Bun.WebView(make_web_view_options());
    await view.navigate(base_url);

    await page_text(view, "Bienvenue chez le Dr. ProConnect");
  }, 30_000);

  it("propose une connexion standard", async () => {
    await using view = new Bun.WebView(make_web_view_options());
    await view.navigate(base_url);

    await page_text(view, "Connexion standard");
  }, 30_000);

  it("propose une connexion double authentification (2FA)", async () => {
    await using view = new Bun.WebView(make_web_view_options());
    await view.navigate(base_url);

    await page_text(view, "Connexion double authentification (2FA)");
  }, 30_000);

  it("propose une connexion avec certification dirigeant", async () => {
    await using view = new Bun.WebView(make_web_view_options());
    await view.navigate(base_url);

    await page_text(view, "Connexion avec certification dirigeant");
  }, 30_000);

  it("propose une connexion pour tester une implémentation de Fournisseur d'Identité", async () => {
    await using view = new Bun.WebView(make_web_view_options());
    await view.navigate(base_url);

    await page_text(view, "Connexion - Implémentation Fournisseur d’Identité");
  }, 30_000);

  it("affiche le bouton S'identifier avec ProConnect", async () => {
    await using view = new Bun.WebView(make_web_view_options());
    await view.navigate(base_url);

    await page_text(view, "S'identifier avec ProConnect");
  }, 30_000);

  it("affiche une page d'erreur 404 sur les pages inconnues", async () => {
    await using view = new Bun.WebView(make_web_view_options());
    await view.navigate(`${base_url}/nulle-part`);

    const body = await page_text(view, "Page non trouvée");
    expect(body).toContain("Erreur 404");
    expect(body).toContain("Retour à l'accueil");
  }, 30_000);
});

describe("Connexion avec ProConnect", () => {
  it("affiche les informations du compte après connexion standard", async () => {
    await using view = new Bun.WebView(make_web_view_options());
    await view.navigate(base_url);

    await click_text(view, "S'identifier avec ProConnect");
    await page_text(view, "Se connecter avec ProConnect");
    await click_text(view, "Se connecter avec ProConnect");

    const body = await page_text(view, "Votre compte");
    expect(body).toContain("DUBOIS Angela");
    expect(body).toContain("hyyypertool@yopmail.com");
    expect(body).toContain("13002526500013");
    expect(body).toContain("agent_public");
    expect(body).toContain("Direction interministerielle du numerique (DINUM)");
    expect(body).toContain(
      "https://proconnect.gouv.fr/assurance/consistency-checked-2fa",
    );
  }, 30_000);

  it("affiche les informations du compte après connexion double authentification (2FA)", async () => {
    await using view = new Bun.WebView(make_web_view_options());
    await view.navigate(base_url);

    await click_proconnect_near(view, "double authentification");
    await page_text(view, "Se connecter avec ProConnect");
    await click_text(view, "Se connecter avec ProConnect");

    const body = await page_text(view, "Votre compte");
    expect(body).toContain("DUBOIS Angela");
    expect(body).toContain("hyyypertool@yopmail.com");
    expect(body).toContain("13002526500013");
    expect(body).toContain("agent_public");
    expect(body).toContain("Direction interministerielle du numerique (DINUM)");
    expect(body).toContain(
      "https://proconnect.gouv.fr/assurance/self-asserted-2fa",
    );
  }, 30_000);

  it("affiche les informations du compte après connexion avec certification dirigeant", async () => {
    await using view = new Bun.WebView(make_web_view_options());
    await view.navigate(base_url);

    await click_proconnect_near(view, "certification dirigeant");
    await page_text(view, "Se connecter avec ProConnect");
    await click_text(view, "Se connecter avec ProConnect");

    const body = await page_text(view, "Votre compte");
    expect(body).toContain("DUBOIS Angela");
    expect(body).toContain("hyyypertool@yopmail.com");
    expect(body).toContain("83832482000011");
    expect(body).not.toContain("agent_public");
    expect(body).toContain("Societe de test du dirigeant (SASU)");
    expect(body).toContain(
      "https://proconnect.gouv.fr/assurance/certification-dirigeant",
    );
  }, 30_000);

  it("affiche les informations du compte après connexion avec implémentation FI", async () => {
    await using view = new Bun.WebView(make_web_view_options());
    await view.navigate(base_url);

    await click_proconnect_near(view, "Implémentation Fournisseur d’Identité");
    await page_text(view, "Se connecter avec ProConnect");
    await click_text(view, "Se connecter avec ProConnect");

    const body = await page_text(view, "Votre compte");
    expect(body).toContain("DUBOIS Angela");
    expect(body).toContain("hyyypertool@yopmail.com");
    expect(body).toContain("13002526500013");
    expect(body).toContain("agent_public");
    expect(body).toContain("Direction interministerielle du numerique (DINUM)");
    expect(body).toContain("eidas1-mfa");
  }, 30_000);

  it("permet de se déconnecter", async () => {
    await using view = new Bun.WebView(make_web_view_options());
    await view.navigate(base_url);

    await click_text(view, "S'identifier avec ProConnect");
    await page_text(view, "Se connecter avec ProConnect");
    await click_text(view, "Se connecter avec ProConnect");
    await page_text(view, "Votre compte");

    await click_text(view, "Se déconnecter");

    const body = await page_text(view, "Bienvenue chez le Dr. ProConnect");
    expect(body).not.toContain("Votre compte");
  }, 30_000);
});

describe("Erreurs de connexion", () => {
  it("explique une connexion silencieuse refusée faute de session ProConnect", async () => {
    await using view = new Bun.WebView(make_web_view_options());
    await view.navigate(base_url);
    await click_text(view, "S'identifier avec ProConnect");
    await page_text(view, "Se connecter avec ProConnect");

    await view.navigate(
      `${base_url}/login-callback?error=login_required&error_description=end-user+not+logged+in`,
    );

    const body = await page_text(view, "Connexion refusée par ProConnect");
    expect(body).toContain("Erreur 400");
    expect(body).toContain("Étape 2 sur 7 du flux OpenID Connect");
    expect(body).toContain("prompt=none");
    expect(body).toContain("end-user not logged in");
    expect(
      await view.evaluate(
        `[...document.querySelectorAll('main a[target=_blank]')].map(a => a.href)`,
      ),
    ).toEqual([
      "https://partenaires.proconnect.gouv.fr/docs/fournisseur-service/sso",
    ]);
  }, 30_000);

  it("explique un code d'autorisation refusé par le token_endpoint", async () => {
    await using view = new Bun.WebView(make_web_view_options());
    await view.navigate(base_url);
    await click_text(view, "S'identifier avec ProConnect");
    await page_text(view, "Se connecter avec ProConnect");
    const state = await view.evaluate(
      `new URL(location.href).searchParams.get("state")`,
    );

    await view.navigate(
      `${base_url}/login-callback?${new URLSearchParams({
        code: "code-deja-croque",
        iss: config.PC_PROVIDER,
        state: String(state),
      }).toString()}`,
    );

    const body = await page_text(view, "Requête refusée par ProConnect");
    expect(body).toContain("Erreur 502");
    expect(body).toContain("Étape 4 sur 7 du flux OpenID Connect");
    expect(body).toContain("invalid_grant");
    expect(body).toContain("il n'est valable que 60 secondes");
    expect(body).toContain("N'actualisez pas la page de retour");
    expect(
      await view.evaluate(
        `[...document.querySelectorAll('main a[target=_blank]')].map(a => a.href)`,
      ),
    ).toEqual([
      "https://partenaires.proconnect.gouv.fr/docs/fournisseur-service/implementation_technique",
    ]);
  }, 30_000);

  it("explique un state qui ne correspond pas à celui de la session", async () => {
    await using view = new Bun.WebView(make_web_view_options());
    await view.navigate(base_url);
    await click_text(view, "S'identifier avec ProConnect");
    await page_text(view, "Se connecter avec ProConnect");

    await view.navigate(
      `${base_url}/login-callback?${new URLSearchParams({
        code: "code-de-l-onglet-voisin",
        iss: config.PC_PROVIDER,
        state: "state-de-l-onglet-voisin",
      }).toString()}`,
    );

    const body = await page_text(
      view,
      "Réponse d'une autre demande de connexion",
    );
    expect(body).toContain("Étape 3 sur 7 du flux OpenID Connect");
    expect(body).toContain(
      "Le state reçu sur la redirect_uri diffère de celui conservé en session",
    );
    expect(body).not.toContain("alg");
  }, 30_000);
});

describe("Ordonnance", () => {
  it("remet à l'usager un lien d'ordonnance que le support ouvre sans sa session", async () => {
    await using view = new Bun.WebView(make_web_view_options());
    await view.navigate(base_url);
    await click_text(view, "S'identifier avec ProConnect");
    await page_text(view, "Se connecter avec ProConnect");
    await view.navigate(
      `${base_url}/login-callback?error=access_denied&error_description=user+cancelled`,
    );
    await page_text(view, "Connexion refusée par ProConnect");

    await click_text(view, "Obtenir une ordonnance pour le support");
    await view.evaluate(
      `Object.entries(${JSON.stringify({
        description: "J'ai cliqué sur S'identifier depuis Tchap",
        email: "angela.dubois+patiente@yopmail.com",
        first_name: "Angela",
        identity_provider: "ProConnect Identité",
        last_name: "Dubois",
        organization: "DINUM",
      })}).forEach(([name, value]) => { document.querySelector('[name=' + name + ']').value = value })`,
    );
    await click_text(view, "Rédiger l'ordonnance");
    await page_text(view, "Ordonnance n°");
    const share_url = String(
      await view.evaluate(`document.querySelector('#lien-ordonnance').value`),
    );

    await using support_view = new Bun.WebView(make_web_view_options());
    await support_view.navigate(share_url);
    const body = await page_text(support_view, "Ordonnance n°");
    expect(body).toContain("Angela Dubois");
    expect(body).toContain("angela.dubois+patiente@yopmail.com");
    expect(body).toContain("DINUM");
    expect(body).toContain("ProConnect Identité");
    expect(body).toContain("J'ai cliqué sur S'identifier depuis Tchap");
    expect(body).toContain("allez jusqu'au bout de l'authentification");
    expect(body).toContain("Connexion refusée par ProConnect");
    expect(body).toContain("user cancelled");
    expect(body).toContain(`client_id=${config.PC_CLIENT_ID}`);
    expect(share_url).not.toContain("angela");
    expect(
      await support_view.evaluate(
        `[...document.querySelectorAll('main a.fr-btn')].map(a => a.href.split('?')[0])`,
      ),
    ).toEqual([
      "https://proconnect.crisp.help/fr/",
      "mailto:support.partenaires@mail.proconnect.gouv.fr",
      `${base_url}/`,
    ]);
  }, 30_000);

  it("refuse un lien d'ordonnance modifié", async () => {
    await using view = new Bun.WebView(make_web_view_options());
    await view.navigate(`${base_url}/ordonnance/ordonnance-de-complaisance`);

    const body = await page_text(view, "Ordonnance illisible");
    expect(body).toContain("Erreur 400");
    expect(body).not.toContain("Obtenir une ordonnance");
  }, 30_000);

  it("refuse de rédiger une ordonnance sur un diagnostic forgé", async () => {
    const response = await fetch(`${base_url}/ordonnance`, {
      body: new URLSearchParams({
        diagnosis: JSON.stringify({
          docs: [{ href: "javascript:alert(document.cookie)", title: "Lire" }],
          message: "Diagnostic de complaisance",
          status: 500,
          title: "Faux diagnostic",
        }),
        email: "faussaire+forge@yopmail.com",
        first_name: "Frank",
        last_name: "Abagnale",
      }),
      method: "POST",
      redirect: "manual",
    });

    expect(response.status).toBe(400);
    expect(await response.text()).toContain("Ordonnance incomplète");
  });

  it("refuse une ordonnance de plus de 30 jours", async () => {
    const token = await create_sealer(config.SESSION_SECRET, "ordonnance").seal(
      {
        diagnosis: {
          message: "La page que vous cherchez est introuvable.",
          status: 404,
          title: "Page non trouvée",
        },
        issued_at: Date.now() - 31 * 24 * 60 * 60 * 1000,
        patient: {
          email: "angela.dubois+perimee@yopmail.com",
          first_name: "Angela",
          last_name: "Dubois",
        },
      },
    );
    await using view = new Bun.WebView(make_web_view_options());
    await view.navigate(`${base_url}/ordonnance/${token}`);

    const body = await page_text(view, "Ordonnance expirée");
    expect(body).toContain("Erreur 410");
    expect(body).not.toContain("angela.dubois+perimee@yopmail.com");
  }, 30_000);
});
