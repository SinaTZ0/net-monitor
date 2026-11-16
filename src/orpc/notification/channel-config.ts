import { z } from "zod";

import { m } from "#/paraglide/messages";

/*===== Channel Settings =====*/
// Browser-safe: what each kind of channel needs, checked by the form and again by the API (PLAN.md 3.6). Stored
// encrypted (`secret.server.ts`) and never sent back to the browser whole: the list shows a hint instead.

/** The kinds a channel can be made with now. Email is planned (`NOTIFICATION_CHANNEL_KINDS`). */
export const CHANNEL_FORM_KINDS = ["bale", "telegram", "webhook"] as const;
export type ChannelFormKind = (typeof CHANNEL_FORM_KINDS)[number];

const botConfigSchema = z.object({
  // `123456789:AAH...` as BotFather and Bale's bot father give it.
  token: z
    .string()
    .trim()
    .regex(/^\d+:[\w-]{20,}$/, { error: () => m.notify_error_token() }),
  // A numeric chat or group ID (groups are negative), or a public channel's `@name`.
  chatId: z
    .string()
    .trim()
    .regex(/^(-?\d+|@\w{4,})$/, { error: () => m.notify_error_chat() }),
  /**
   * A Bot API server other than the public one: a mirror for Telegram where it's blocked, a self-hosted server. Empty
   * uses the kind's own (`https://tapi.bale.ai`, `https://api.telegram.org`).
   */
  apiUrl: z.union([z.literal(""), z.url({ protocol: /^https?$/, error: () => m.notify_error_url() })]).default(""),
});

const webhookConfigSchema = z.object({
  /** Gets a POST with `{ text, event }` as JSON. */
  url: z.url({ protocol: /^https?$/, error: () => m.notify_error_url() }),
});

export const channelConfigSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("bale"), ...botConfigSchema.shape }),
  z.object({ kind: z.literal("telegram"), ...botConfigSchema.shape }),
  z.object({ kind: z.literal("webhook"), ...webhookConfigSchema.shape }),
]);

export type ChannelConfig = z.infer<typeof channelConfigSchema>;

/** What the settings page shows of a saved channel's settings: enough to recognise it, nothing that signs in. */
export function channelHint(config: ChannelConfig): string {
  if (config.kind === "webhook") {
    try {
      return new URL(config.url).host;
    } catch {
      return "";
    }
  }
  return `${config.chatId} · …${config.token.slice(-4)}`;
}
