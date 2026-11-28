const formatter = new Intl.DateTimeFormat("ja-JP", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Asia/Tokyo"
});

export function formatPostDate(isoString: string): string {
  const parts = Object.fromEntries(formatter.formatToParts(new Date(isoString)).map((part) => [part.type, part.value]));
  return `${parts.year}.${parts.month}.${parts.day}`;
}

export function formatPostYear(isoString: string): string {
  return formatter.formatToParts(new Date(isoString)).find((part) => part.type === "year")!.value;
}
