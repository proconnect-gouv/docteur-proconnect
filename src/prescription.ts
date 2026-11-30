import { z } from "zod";
import { error_page_schema } from "./views/error";

const optional_text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((text) => text || undefined)
    .optional();

export const patient_schema = z.object({
  description: optional_text(2000),
  email: z.string().trim().max(254).pipe(z.email()),
  first_name: z.string().trim().min(1).max(100),
  identity_provider: optional_text(200),
  last_name: z.string().trim().min(1).max(100),
  organization: optional_text(200),
});

export const prescription_schema = z.object({
  authorization_url: z.string().optional(),
  diagnosis: error_page_schema,
  issued_at: z.number(),
  patient: patient_schema,
});

export type Prescription = z.infer<typeof prescription_schema>;

export const prescription_lifetime_ms = 30 * 24 * 60 * 60 * 1000;

export function create_sealer(
  secret: string,
  purpose: "diagnostic" | "ordonnance",
) {
  const key_promise = crypto.subtle
    .importKey("raw", new TextEncoder().encode(secret), "HKDF", false, [
      "deriveKey",
    ])
    .then((secret_key) =>
      crypto.subtle.deriveKey(
        {
          hash: "SHA-256",
          info: new TextEncoder().encode(`docteur-proconnect/${purpose}`),
          name: "HKDF",
          salt: new Uint8Array(),
        },
        secret_key,
        { length: 256, name: "AES-GCM" },
        false,
        ["encrypt", "decrypt"],
      ),
    );

  return {
    seal: async (value: unknown): Promise<string> => {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ciphertext = await crypto.subtle.encrypt(
        { iv, name: "AES-GCM" },
        await key_promise,
        Bun.deflateSync(JSON.stringify(value)),
      );
      return Buffer.concat([iv, new Uint8Array(ciphertext)]).toString(
        "base64url",
      );
    },

    unseal: async <T>(
      token: string,
      schema: z.ZodType<T>,
    ): Promise<T | undefined> => {
      const bytes = Buffer.from(token, "base64url");
      const plaintext = await crypto.subtle
        .decrypt(
          { iv: bytes.subarray(0, 12), name: "AES-GCM" },
          await key_promise,
          bytes.subarray(12),
        )
        .catch(() => undefined);
      if (!plaintext) return undefined;
      const parsed = schema.safeParse(
        JSON.parse(
          new TextDecoder().decode(Bun.inflateSync(new Uint8Array(plaintext))),
        ),
      );
      return parsed.success ? parsed.data : undefined;
    },
  };
}
