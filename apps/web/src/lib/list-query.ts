import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { z } from 'zod';

/**
 * A list page's filters, sorting and page, kept in the URL. Invalid or tampered
 * parameters fall back to the schema's defaults. Search applies 300 ms after typing stops.
 */
export function useListQuery<S extends z.ZodType<{ search?: string | undefined }>>(schema: S) {
  const [searchParams, setSearchParams] = useSearchParams();
  const parsed = schema.safeParse(Object.fromEntries(searchParams));
  const query: z.infer<S> = parsed.success ? parsed.data : schema.parse({});
  const [searchText, setSearchText] = useState(query.search ?? '');

  function updateQuery(changes: Record<string, string | undefined>, resetPage = true) {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      for (const [key, value] of Object.entries(changes)) {
        if (value === undefined || value === '' || value === 'all') next.delete(key);
        else next.set(key, value);
      }
      if (resetPage) next.delete('page');
      return next;
    });
  }

  useEffect(() => {
    if (searchText.trim() === (query.search ?? '')) return;
    const timer = setTimeout(() => {
      updateQuery({ search: searchText.trim() });
    }, 300);
    return () => {
      clearTimeout(timer);
    };
  });

  return { query, updateQuery, searchText, setSearchText };
}
