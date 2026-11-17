import type { VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

import { cn } from "#/lib/utils";
import {
  emptyContentClasses,
  emptyDescriptionClasses,
  emptyHeaderClasses,
  emptyMediaClasses,
  emptyTitleClasses,
  emptyVariants,
} from "./empty.styles";

/*===== Empty =====*/

/** What a list or page shows when it has nothing to show: what's missing, and the way on in `EmptyContent`. */
function Empty({ className, size, tone, ...props }: ComponentProps<"div"> & VariantProps<typeof emptyVariants>) {
  return <div data-slot="empty" className={cn(emptyVariants({ size, tone }), className)} {...props} />;
}

function EmptyHeader({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="empty-header" className={cn(emptyHeaderClasses, className)} {...props} />;
}

/** The icon tile. Decorative: the title says it all. */
function EmptyMedia({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="empty-icon" aria-hidden className={cn(emptyMediaClasses, className)} {...props} />;
}

/** A heading, `h2` under the page's `h1` by default; `as="h3"` inside a section with its own `h2`. */
function EmptyTitle({ className, as: Tag = "h2", ...props }: ComponentProps<"h2"> & { as?: "h2" | "h3" | "p" }) {
  return <Tag data-slot="empty-title" className={cn(emptyTitleClasses, className)} {...props} />;
}

function EmptyDescription({ className, ...props }: ComponentProps<"p">) {
  return <p data-slot="empty-description" className={cn(emptyDescriptionClasses, className)} {...props} />;
}

/** The ways on: links or buttons, centred under the text. */
function EmptyContent({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="empty-content" className={cn(emptyContentClasses, className)} {...props} />;
}

export { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription, EmptyContent };
