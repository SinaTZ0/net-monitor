import { Skeleton } from "#/components/primitive/skeleton/skeleton";
import { m } from "#/paraglide/messages";

/*===== Page Pending =====*/
// What a page shows while its data is still on the way (the router's `defaultPendingComponent`), after a second, so a
// quick page never flashes it. The shape of every page in the app: a header (kicker, title, intro) over a panel of
// rows. It sits inside the layout like the page will, so the sidebar and top bar stay put and only the page breathes.

const ROW_WIDTHS = ["w-2/3", "w-1/2", "w-3/4", "w-2/5", "w-3/5", "w-1/2"];

export function PagePending() {
  return (
    // An `output` is a live region (`role="status"`): the hidden line tells a screen reader the page is on its way.
    <output className="mx-auto flex max-w-site flex-col gap-6 px-4 py-10 sm:px-6">
      <span className="sr-only">{m.page_loading()}</span>

      {/*------ Header ------*/}
      <div className="flex flex-col gap-3">
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-10 w-56" />
        <Skeleton className="h-4 w-full max-w-xl" />
        <Skeleton className="h-4 w-2/3 max-w-md" />
      </div>

      {/*------ A Panel of Rows ------*/}
      <div className="flex flex-col divide-y rounded-lg bg-card shadow-sm ring-1 ring-border">
        {ROW_WIDTHS.map((width, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- fixed placeholders, never reordered
          <div key={index} className="flex items-center gap-4 px-4 py-3">
            <Skeleton className="size-8 shrink-0" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className={`h-4 ${width}`} />
              <Skeleton className="h-3 w-1/4" />
            </div>
          </div>
        ))}
      </div>
    </output>
  );
}
