import { ORPCError } from "@orpc/client";
import { useQueryErrorResetBoundary } from "@tanstack/react-query";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { Link, useRouter } from "@tanstack/react-router";
import { RotateCwIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "#/components/primitive/button/button";
import { buttonVariants } from "#/components/primitive/button/button.styles";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { PageMessage } from "#/components/shared/page-message/page-message";
import { m } from "#/paraglide/messages";

/*===== Page Error =====*/
// What a page shows when it breaks (the router's `defaultErrorComponent`): drawn where the page would be, so the
// sidebar and top bar stay and every other page is one click away. The root's own error screen (`__root.tsx`) is left
// for a failure above the layout. It says which kind of failure it was, since each asks something different of the
// reader: the server can't be reached (check the connection), the account may not see this page, or the server broke
// (try again, and quote the reference to an admin).

type Failure = { title: string; details: string };

function describe(error: unknown): Failure {
  if (!(error instanceof ORPCError)) {
    // A fetch that never reached the server throws a plain `TypeError`; a render error is plain too, and the same words
    // fit neither badly, so only a failed request gets the connection advice.
    return error instanceof TypeError && /fetch|network|load failed/i.test(error.message)
      ? { title: m.page_error_offline_title(), details: m.common_error_network() }
      : { title: m.page_error_title(), details: m.page_error_details() };
  }
  if (error.code === "FORBIDDEN") return { title: m.page_error_forbidden_title(), details: m.common_error_forbidden() };
  const errorId = typeof error.data?.errorId === "string" ? error.data.errorId : null;
  return {
    title: m.page_error_title(),
    details: errorId ? m.page_error_details_reference({ errorId }) : m.page_error_details(),
  };
}

export function PageError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  const queryReset = useQueryErrorResetBoundary();
  const [retrying, setRetrying] = useState(false);
  const { title, details } = describe(error);

  // A query that failed under `useSuspenseQuery` stays failed until its boundary is reset; this lets the retry read it
  // again rather than show the cached error.
  useEffect(() => {
    queryReset.reset();
  }, [queryReset]);

  async function retry() {
    setRetrying(true);
    try {
      // Runs the page's loaders again; `reset` then draws the page in place of this message.
      await router.invalidate();
      reset();
    } finally {
      setRetrying(false);
    }
  }

  return (
    <>
      <PageMessage title={title} details={details}>
        <Button variant="highlight" size="lg" disabled={retrying} onClick={() => void retry()}>
          {retrying ? <Spinner data-icon="inline-start" /> : <RotateCwIcon data-icon="inline-start" />}
          {m.root_error_retry()}
        </Button>
        <Link to="/" className={buttonVariants({ variant: "outline", size: "lg" })}>
          {m.root_go_home()}
        </Link>
      </PageMessage>
      {/* Development only: production errors can carry internals the reader shouldn't see. */}
      {import.meta.env.DEV && error instanceof Error && (
        <pre dir="ltr" className="mx-auto max-w-site overflow-x-auto px-4 pb-20 text-start text-caption sm:px-6">
          <code>{error.stack ?? error.message}</code>
        </pre>
      )}
    </>
  );
}
