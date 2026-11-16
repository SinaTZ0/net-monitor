import type { NotificationChannelKind, NotificationStatus } from "#/lib/network-constants";
import { m } from "#/paraglide/messages";

/*===== Notification Labels =====*/
// The words for channel kinds and delivery outcomes on `/settings/notifications`. Message functions, read in render.

export const CHANNEL_KIND_LABEL: Record<NotificationChannelKind, () => string> = {
  bale: m.notify_kind_bale,
  telegram: m.notify_kind_telegram,
  email: m.notify_kind_email,
  webhook: m.notify_kind_webhook,
};

export const DELIVERY_STATUS_LABEL: Record<NotificationStatus, () => string> = {
  pending: m.notify_status_pending,
  sent: m.notify_status_sent,
  failed: m.notify_status_failed,
  throttled: m.notify_status_throttled,
};
