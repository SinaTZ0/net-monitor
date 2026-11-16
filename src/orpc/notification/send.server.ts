import type { ChannelConfig } from "#/orpc/notification/channel-config";

/*===== Sending =====*/
// One message to one channel. Bale's bot API is Telegram's (PLAN.md 2), so both go through `sendMessage`. Errors name
// what went wrong but never the URL: a bot's URL holds its token.

const BOT_API: Record<"bale" | "telegram", string> = {
  bale: "https://tapi.bale.ai",
  telegram: "https://api.telegram.org",
};

/** A send that hangs (a blocked host that drops packets) fails here, and the job's retry tries again later. */
const SEND_TIMEOUT_MS = 15_000;

/** Bot API messages are cut at 4096 characters; a long command list is shortened before that. */
export const MAX_MESSAGE_LENGTH = 4000;

export class SendError extends Error {}

/** What a webhook receives beside the text, so a script can act on the event without parsing Persian. */
export type WebhookEvent = { id: number; type: string; at: string; device: string | null };

/**
 * Sends `text` to the channel.
 *
 * @throws SendError with a reason that is safe to store and show (no token, no URL).
 */
export async function sendToChannel({
  config,
  text,
  event,
}: {
  config: ChannelConfig;
  text: string;
  event: WebhookEvent | null;
}): Promise<void> {
  const body = text.length > MAX_MESSAGE_LENGTH ? `${text.slice(0, MAX_MESSAGE_LENGTH - 1)}…` : text;
  let response: Response;
  try {
    if (config.kind === "webhook") {
      response = await fetch(config.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: body, event }),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
    } else {
      const base = (config.apiUrl || BOT_API[config.kind]).replace(/\/+$/, "");
      response = await fetch(`${base}/bot${config.token}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: config.chatId, text: body, disable_web_page_preview: true }),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
    }
  } catch (error) {
    const reason = error instanceof Error && error.name === "TimeoutError" ? "no answer in 15 s" : "could not connect";
    throw new SendError(reason, { cause: error });
  }
  if (response.ok) return;
  // The Bot API explains itself in `description` ("Bad Request: chat not found", "Unauthorized").
  const description = await response
    .json()
    .then((json: unknown) => (json as { description?: unknown } | null)?.description)
    .catch(() => undefined);
  throw new SendError(
    `HTTP ${response.status}${typeof description === "string" ? `: ${description.slice(0, 200)}` : ""}`,
  );
}
