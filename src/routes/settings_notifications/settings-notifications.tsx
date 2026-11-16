import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { BellOffIcon, PencilIcon, SendIcon, Trash2Icon, TriangleAlertIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "#/components/primitive/button/button";
import { Card, CardContent, CardHeader, CardTitle } from "#/components/primitive/card/card";
import { Switch } from "#/components/primitive/switch/switch";
import { toast } from "#/components/primitive/toast/toast";
import { EventTypeLabel } from "#/components/shared/event-type/event-type";
import { PageHeader } from "#/components/shared/page-header/page-header";
import { describeApiFailure } from "#/lib/api-error";
import { formatDate, formatNumber } from "#/lib/locale";
import { pageMeta } from "#/lib/seo";
import { orpc } from "#/orpc/client";
import type { ChannelFormKind } from "#/orpc/notification/channel-config";
import type { NotificationChannel } from "#/orpc/notification/contract";
import { m } from "#/paraglide/messages";
import { ChannelForm } from "#/routes/settings_notifications/components/channel-form";
import type { ChannelFormValues } from "#/routes/settings_notifications/components/channel-form";
import { RulesTable } from "#/routes/settings_notifications/components/rules-table";
import { CHANNEL_KIND_LABEL, DELIVERY_STATUS_LABEL } from "#/routes/settings_notifications/labels";

/*===== Route =====*/
// Where alerts go (PLAN.md 3.6): the channels (a Bale or Telegram bot in a group, a webhook), which event types each
// gets, and the latest deliveries with their errors. Admins only.

/** Deliveries change as events arrive: read again while the page is open. */
const overviewQuery = () => orpc.notification.overview.queryOptions({ refetchInterval: 15_000 });

export const Route = createFileRoute("/_site-layout/_app-layout/_admin-layout/settings/notifications")({
  loader: ({ context }) => context.queryClient.ensureQueryData(overviewQuery()),
  head: (args) => pageMeta({ args, title: m.notify_title(), index: false }),
  component: NotificationsPage,
});

const dateTime = { dateStyle: "short", timeStyle: "medium" } as const;

const failureMessage = (error: unknown) =>
  describeApiFailure({ error, fallback: m.notify_failed() }).message ?? m.notify_failed();

const failed = (error: unknown) => toast.add({ title: failureMessage(error), type: "error" });

/** Runs a form's mutation; a failure comes back as the form's message instead of a toast. */
const asForm = (run: () => Promise<unknown>) => run().then(() => null, failureMessage);

/*===== Page =====*/
function NotificationsPage() {
  const { data } = useSuspenseQuery(overviewQuery());
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: orpc.notification.key() });

  const create = useMutation(orpc.notification.createChannel.mutationOptions({ onSuccess: refresh }));
  const setRule = useMutation(orpc.notification.setRule.mutationOptions({ onSuccess: refresh, onError: failed }));
  const setThrottle = useMutation(
    orpc.notification.setThrottle.mutationOptions({ onSuccess: refresh, onError: failed }),
  );
  const names = new Map(data.channels.map((channel) => [channel.id, channel.name]));

  return (
    <section className="mx-auto flex max-w-site flex-col gap-10 px-4 py-10 sm:px-6">
      <PageHeader kicker={m.section_admin()} title={m.notify_title()} intro={m.notify_intro()} />

      {/*===== Channels =====*/}
      <section className="flex flex-col gap-4" aria-labelledby="channels-title">
        <h2 id="channels-title" className="text-h3">
          {m.notify_channels_title()}
        </h2>
        {data.channels.length === 0 ? (
          <p className="flex items-center gap-3 rounded-lg border border-dashed bg-grid p-6 text-body text-muted-foreground">
            <BellOffIcon aria-hidden className="size-5 shrink-0" />
            {m.notify_no_channels()}
          </p>
        ) : (
          <ul className="grid gap-4 lg:grid-cols-2">
            {data.channels.map((channel) => (
              <li key={channel.id}>
                <ChannelCard channel={channel} onChanged={refresh} onError={failed} />
              </li>
            ))}
          </ul>
        )}
        <Card>
          <CardHeader>
            <CardTitle>
              <h3 className="text-h4">{m.notify_add_title()}</h3>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ChannelForm
              // A new key after each save empties the form.
              key={data.channels.length}
              idPrefix="new-channel"
              submitLabel={m.notify_add()}
              onSubmit={(values) => asForm(() => create.mutateAsync(values))}
            />
          </CardContent>
        </Card>
      </section>

      {/*===== Rules =====*/}
      {data.channels.length > 0 && (
        <section className="flex flex-col gap-4" aria-labelledby="rules-title">
          <div className="flex flex-col gap-1">
            <h2 id="rules-title" className="text-h3">
              {m.notify_rules_title()}
            </h2>
            <p className="max-w-prose text-body-sm text-muted-foreground">{m.notify_rules_intro()}</p>
          </div>
          <RulesTable
            overview={data}
            busy={setRule.isPending || setThrottle.isPending}
            onToggle={(input) => setRule.mutate(input)}
            onThrottle={(input) => setThrottle.mutate(input)}
          />
        </section>
      )}

      {/*===== Deliveries =====*/}
      <section className="flex flex-col gap-4" aria-labelledby="deliveries-title">
        <h2 id="deliveries-title" className="text-h3">
          {m.notify_deliveries_title()}
        </h2>
        {data.deliveries.length === 0 ? (
          <p className="text-body-sm text-muted-foreground">{m.notify_no_deliveries()}</p>
        ) : (
          <ol className="flex flex-col overflow-hidden rounded-lg bg-card shadow-sm ring-1 ring-border">
            {data.deliveries.map((delivery) => (
              <li
                key={delivery.id}
                className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b px-4 py-2 text-body-sm last:border-b-0"
              >
                <time dateTime={delivery.createdAt.toISOString()} className="text-caption text-muted-foreground">
                  {formatDate(delivery.createdAt, dateTime)}
                </time>
                <EventTypeLabel type={delivery.eventType} />
                {delivery.deviceName && <span>{delivery.deviceName}</span>}
                <span className="text-muted-foreground">→ {names.get(delivery.channelId) ?? "?"}</span>
                <span
                  className={
                    delivery.status === "failed"
                      ? "ms-auto text-destructive"
                      : delivery.status === "sent"
                        ? "ms-auto text-success"
                        : "ms-auto text-muted-foreground"
                  }
                >
                  {DELIVERY_STATUS_LABEL[delivery.status]()}
                  {delivery.attempts > 1 && ` · ${m.notify_attempts_count({ count: formatNumber(delivery.attempts) })}`}
                </span>
                {delivery.error && (
                  <p dir="ltr" className="w-full text-start text-caption text-destructive">
                    {delivery.error}
                  </p>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>
    </section>
  );
}

/*===== Channel =====*/
function ChannelCard({
  channel,
  onChanged,
  onError,
}: {
  channel: NotificationChannel;
  onChanged: () => Promise<void>;
  onError: (error: unknown) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const update = useMutation(orpc.notification.updateChannel.mutationOptions({ onSuccess: onChanged }));
  const remove = useMutation(orpc.notification.deleteChannel.mutationOptions({ onSuccess: onChanged, onError }));
  const test = useMutation(
    orpc.notification.test.mutationOptions({
      onSuccess: () => toast.add({ title: m.notify_test_sent({ name: channel.name }), type: "success" }),
      onError: (error) =>
        toast.add({
          title: m.notify_test_failed({
            reason: describeApiFailure({ error, fallback: m.notify_failed() }).message ?? m.notify_failed(),
          }),
          type: "error",
        }),
    }),
  );
  const busy = update.isPending || remove.isPending || test.isPending;

  async function replace(values: ChannelFormValues): Promise<string | null> {
    try {
      await update.mutateAsync({ id: channel.id, name: values.name, config: values.config });
      setEditing(false);
      return null;
    } catch (error) {
      return describeApiFailure({ error, fallback: m.notify_failed() }).message ?? m.notify_failed();
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h3 className="text-h4">{channel.name}</h3>
        </CardTitle>
        <p className="text-body-sm text-muted-foreground">
          {CHANNEL_KIND_LABEL[channel.kind]()}
          {channel.hint && (
            <>
              {" · "}
              <bdi dir="ltr">{channel.hint}</bdi>
            </>
          )}
        </p>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-4">
          {channel.unreadable && (
            <p className="flex items-start gap-2 text-body-sm text-warning">
              <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
              {m.notify_unreadable()}
            </p>
          )}
          <div className="flex items-center gap-3">
            <Switch
              id={`channel-${channel.id}-enabled`}
              checked={channel.enabled}
              disabled={busy}
              onCheckedChange={(enabled) => update.mutate({ id: channel.id, enabled }, { onError })}
            />
            <label htmlFor={`channel-${channel.id}-enabled`} className="text-body-sm">
              {channel.enabled ? m.notify_enabled() : m.notify_disabled()}
            </label>
          </div>
          {editing ? (
            <ChannelForm
              idPrefix={`channel-${channel.id}`}
              initial={{
                name: channel.name,
                kind: channel.kind === "email" ? "bale" : (channel.kind satisfies ChannelFormKind),
              }}
              submitLabel={m.notify_save()}
              onSubmit={replace}
              onCancel={() => setEditing(false)}
            />
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy} onClick={() => test.mutate({ channelId: channel.id })}>
                <SendIcon data-icon="inline-start" />
                {m.notify_test()}
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditing(true)}>
                <PencilIcon data-icon="inline-start" />
                {m.notify_edit()}
              </Button>
              {confirming ? (
                <>
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={busy}
                    onClick={() => remove.mutate({ id: channel.id })}
                  >
                    <Trash2Icon data-icon="inline-start" />
                    {m.notify_delete_confirm()}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
                    {m.notify_cancel()}
                  </Button>
                </>
              ) : (
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirming(true)}>
                  <Trash2Icon data-icon="inline-start" />
                  {m.notify_delete()}
                </Button>
              )}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
