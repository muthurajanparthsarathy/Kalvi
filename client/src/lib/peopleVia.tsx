'use client';

/**
 * A module's People page (Hall booking → People, Placement → People) wraps the person forms and dialogs it shares with
 * Institution → People in <PeopleVia value="hall">: their People calls then carry `via=hall`, so the module's own People
 * permissions apply (Hall booking → People → Edit …), reaching only the people in that module.
 */
import { createContext, useContext } from 'react';

const Via = createContext<string | null>(null);
export const PeopleVia = Via.Provider;
export const usePeopleVia = () => useContext(Via);
/** The path with `?via=` added — for POST / PATCH; a GET passes `{ via }` with its query instead. */
export const viaPath = (path: string, via: string | null) => (via ? `${path}${path.includes('?') ? '&' : '?'}via=${encodeURIComponent(via)}` : path);
