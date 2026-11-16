import { EVENT_TYPE_LABEL } from "#/lib/device-labels";
import { eventActor, eventCommands, eventDetails } from "#/lib/event-text";
import { APP_TIME_ZONE } from "#/lib/locale";
import type { EventRow } from "#/orpc/event/contract";
import { m } from "#/paraglide/messages";

/*===== CSV Export =====*/
// The audit log as a spreadsheet: one row per event, headers and words in the page's language, times both as ISO
// (sortable, exact) and as Tehran wall-clock time with Latin digits, which spreadsheets read as a date.

/** Quotes a field when it holds a comma, quote or line break, as RFC 4180 says. */
function field(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

const tehranTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: APP_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

export function eventsCsv(events: EventRow[]): string {
  const header = [
    m.events_col_time(),
    m.events_col_time_utc(),
    m.events_col_device(),
    m.events_col_type(),
    m.events_col_actor(),
    m.events_col_details(),
    m.events_col_commands(),
  ];
  const rows = events.map((row) => [
    tehranTime.format(row.at),
    row.at.toISOString(),
    row.device?.name ?? m.events_unknown_sender({ ip: row.sourceIp ?? "?" }),
    EVENT_TYPE_LABEL[row.type](),
    eventActor(row) ?? (row.isSystem ? m.events_system() : ""),
    eventDetails(row),
    eventCommands(row).join("\n"),
  ]);
  // The byte-order mark makes Excel read the file as UTF-8, so Persian isn't garbled.
  return `﻿${[header, ...rows].map((row) => row.map(field).join(",")).join("\r\n")}\r\n`;
}

/** Saves `text` as a file through a temporary link: the browser's own download, no server round trip. */
export function downloadText({ text, filename, type }: { text: string; filename: string; type: string }): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
