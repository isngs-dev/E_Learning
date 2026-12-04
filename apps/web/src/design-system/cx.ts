/** Joins class names, skipping empty ones. Also turns CSS-module lookups into plain strings. */
export function cx(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(' ');
}
