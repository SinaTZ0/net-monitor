import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useRouterState } from "@tanstack/react-router";
import { CircleHelpIcon, SearchIcon, SearchXIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";

import { Alert, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import { Button } from "#/components/primitive/button/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "#/components/primitive/empty/empty";
import { Field, FieldDescription, FieldLabel } from "#/components/primitive/field/field";
import { Input } from "#/components/primitive/input/input";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { Kicker, PageHeader } from "#/components/shared/page-header/page-header";
import { formatDuration } from "#/lib/locale";
import { pageMeta } from "#/lib/seo";
import {
  HOST_ARP_EVERY_MINUTES,
  HOST_PARTIAL_LIMIT,
  HOST_QUERY_MAX_LENGTH,
  HOST_WINDOW_DAYS,
} from "#/orpc/host/contract";
import type { HostResult } from "#/orpc/host/contract";
import { HOST_PARTIAL_MIN_DIGITS } from "#/orpc/host/host-query";
import { HUB_READ_EVERY_MINUTES } from "#/orpc/hub/contract";
import { m } from "#/paraglide/messages";
import { HostCard } from "#/routes/tools_find_host/components/host-card";
import { ReadButton } from "#/routes/tools_find_host/components/read-button";
import { findQuery } from "#/routes/tools_find_host/queries";
import { hostSearchSchema } from "#/routes/tools_find_host/search-params";

/*===== Route =====*/
// `/tools/find-host` (PLAN.md 3.12, item 3): a MAC or an IP → the switch and access port the machine is plugged into,
// its wall jack and place, and where it was seen before. The query is in the address (`?q=`), so a reload or a shared
// link gives the same answer.

export const Route = createFileRoute("/_site-layout/_app-layout/tools/find-host")({
  validateSearch: hostSearchSchema,
  loaderDeps: ({ search }) => ({ q: search.q ?? "" }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(findQuery(deps.q)),
  head: (args) => pageMeta({ args, title: m.host_title(), description: m.host_description(), index: false }),
  component: FindHostPage,
});

/*===== Page =====*/
function FindHostPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const q = search.q ?? "";
  const { data } = useSuspenseQuery(findQuery(q));
  // The loader fetches a new query's answer before the page shows it; meanwhile the old one stays, marked as busy.
  const searching = useRouterState({ select: (state) => state.isLoading });

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10">
      <PageHeader
        kicker={m.section_tools()}
        title={m.host_title()}
        intro={m.host_intro()}
        hint={m.host_hint({
          minutes: HUB_READ_EVERY_MINUTES,
          arpMinutes: HOST_ARP_EVERY_MINUTES,
          days: HOST_WINDOW_DAYS,
        })}
      />

      {!data.accountSet && (
        <Alert variant="warning">
          <AlertTitle>{m.host_no_account_title()}</AlertTitle>
          <AlertDescription>{m.host_no_account_details()}</AlertDescription>
        </Alert>
      )}

      <SearchForm
        q={q}
        searching={searching}
        onSearch={(text) => void navigate({ search: text === "" ? {} : { q: text } })}
      />
      <ReadStatus data={data} />

      {/*===== Answer =====*/}
      <section aria-labelledby="host-results" aria-live="polite" aria-busy={searching} className="flex flex-col gap-3">
        <h2 id="host-results" className="sr-only">
          {m.host_results()}
        </h2>
        {q !== "" && <Answer data={data} />}
      </section>
    </section>
  );
}

/*===== Search Form =====*/

function SearchForm({ q, searching, onSearch }: { q: string; searching: boolean; onSearch: (text: string) => void }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(q);
  // Back and forward change the query without typing: the field follows the address.
  const [shown, setShown] = useState(q);
  if (shown !== q) {
    setShown(q);
    setValue(q);
  }
  // A fresh page is for typing, so the field takes focus; one opened with an answer (a reload, a shared link) doesn't,
  // since a phone's keyboard would cover the answer.
  const opened = useRef(q);
  useEffect(() => {
    if (opened.current === "") input.current?.focus();
  }, []);

  return (
    <search>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          // Closes a phone's keyboard, so the answer is in view.
          input.current?.blur();
          onSearch(value.trim());
        }}
      >
        <Field>
          <FieldLabel htmlFor={`${id}-q`}>{m.host_field()}</FieldLabel>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id={`${id}-q`}
              ref={input}
              type="search"
              dir="ltr"
              inputMode="text"
              enterKeyHint="search"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              maxLength={HOST_QUERY_MAX_LENGTH}
              value={value}
              onChange={(event) => setValue(event.target.value)}
              aria-describedby={`${id}-hint`}
            />
            <Button type="submit" className="w-full sm:w-fit" disabled={searching}>
              {searching ? <Spinner data-icon="inline-start" /> : <SearchIcon data-icon="inline-start" />}
              {searching ? m.host_searching() : m.host_search()}
            </Button>
          </div>
          <FieldDescription id={`${id}-hint`}>{m.host_field_hint()}</FieldDescription>
        </Field>
      </form>
    </search>
  );
}

/*===== Read Status =====*/
// How fresh any answer can be: when the switches' MAC tables and the cores' ARP tables were last read.

function ReadStatus({ data }: { data: HostResult }) {
  const ago = (at: Date) => formatDuration(data.now.getTime() - at.getTime());
  return (
    <p className="flex flex-col text-body-sm text-muted-foreground">
      <span>{data.macReadAt ? m.host_status_mac({ ago: ago(data.macReadAt) }) : m.host_status_mac_never()}</span>
      <span>
        {data.arp.cores === 0
          ? m.host_status_arp_none()
          : data.arp.readAt
            ? m.host_status_arp({ ago: ago(data.arp.readAt) })
            : m.host_status_arp_never()}
      </span>
    </p>
  );
}

/*===== Answer =====*/

function Answer({ data }: { data: HostResult }) {
  const { query, matches } = data;
  const isIp = query.kind === "ip";

  if (query.kind === "invalid") {
    return (
      <Nothing
        icon={<CircleHelpIcon />}
        title={m.host_invalid_title()}
        details={m.host_invalid_details({ digits: HOST_PARTIAL_MIN_DIGITS })}
      />
    );
  }

  if (matches.length === 0) {
    /*------ Why Nothing Was Found ------*/
    if (isIp && data.arp.cores === 0) {
      return <Nothing title={m.host_ip_no_core_title()} details={m.host_ip_no_core_details()} />;
    }
    if (isIp && data.arp.readAt === null) {
      return (
        <Nothing title={m.host_ip_not_read_title()} details={m.host_ip_not_read_details()}>
          <ReadButton arp reading={data.arp.reading} disabled={!data.accountSet} label={m.host_read_arp()} />
        </Nothing>
      );
    }
    if (!isIp && data.macReadAt === null) {
      return <Nothing title={m.host_never_read_title()} details={m.host_never_read_details()} />;
    }
    return isIp ? (
      <Nothing title={m.host_none_ip_title({ days: HOST_WINDOW_DAYS })} details={m.host_none_ip_details()}>
        <ReadButton arp reading={data.arp.reading} disabled={!data.accountSet} label={m.host_read_arp()} />
      </Nothing>
    ) : (
      <Nothing title={m.host_none_title({ days: HOST_WINDOW_DAYS })} details={m.host_none_details()} />
    );
  }

  /*------ Matches ------*/
  return (
    <>
      <Kicker>{m.host_matches({ count: matches.length })}</Kicker>
      {data.truncated && <p className="text-body-sm">{m.host_truncated({ count: HOST_PARTIAL_LIMIT })}</p>}
      {isIp && matches.filter((match) => !match.own).length > 1 && (
        <p className="text-body-sm">{m.host_ip_several()}</p>
      )}
      <ul className="flex flex-col gap-3">
        {matches.map((match) => (
          <li key={match.mac}>
            <HostCard
              match={match}
              now={data.now}
              isIpQuery={isIp}
              canRead={data.accountSet}
              arpReading={data.arp.reading}
              arpReadAt={data.arp.readAt}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

/** An answer with nothing found, saying why, with a way on when there is one. */
function Nothing({
  icon = <SearchXIcon />,
  title,
  details,
  children,
}: {
  icon?: ReactNode;
  title: string;
  details: string;
  children?: ReactNode;
}) {
  return (
    <Empty size="inline">
      <EmptyHeader>
        <EmptyMedia>{icon}</EmptyMedia>
        <EmptyTitle as="h3">{title}</EmptyTitle>
        <EmptyDescription>{details}</EmptyDescription>
      </EmptyHeader>
      {children}
    </Empty>
  );
}
