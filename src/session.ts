import { createContext, useContext } from 'react';

import type { ProfileHighlights } from '@/src/activity';
import type { Catalog, Entry, Film, Library, SavedCollection } from '@/src/model';
import type { AppearancePreference } from '@/src/theme';

export const lists = ['Todo', 'Vistas', 'Por ver', 'Favoritas', 'Me gusta'] as const;
export type List = (typeof lists)[number];
export type Tab = 'Explorar' | 'Biblioteca' | 'Perfil';
export type TmdbSync = 'unlinked' | 'active' | 'paused';
export type Route =
   | {
        name:
           'Ajustes' | 'TMDB' | 'Vincular' | 'Drive' | 'Copias' | 'Favoritos' | 'Series favoritas';
     }
   | { name: 'Ruleta'; catalog: Catalog | 'Explorar'; movies: Film[] }
   | { name: 'Colecciones favoritas' }
   | { name: 'Colección'; collection: SavedCollection }
   | { name: 'Ficha'; movie: Film; random?: boolean; editProgress?: boolean }
   | { name: 'Diario'; movie: Film; initialRating?: number };
export interface Session {
   library: Library;
   savedCollections: SavedCollection[];
   setCollectionLiked: (collection: SavedCollection, liked: boolean) => Promise<void>;
   profileHighlights: ProfileHighlights;
   setProfileHighlights: (highlights: ProfileHighlights) => void;
   appearance: AppearancePreference;
   setAppearance: (appearance: AppearancePreference) => void;
   cover: number;
   credential: string;
   tmdbSync: TmdbSync;
   autoRatings: boolean;
   setAutoRatings: (enabled: boolean) => void;
   setTmdbSync: (status: TmdbSync) => void;
   connected: boolean;
   motionEnabled: boolean;
   list: List;
   selectList: (list: List) => void;
   selectTab: (tab: Tab) => void;
   open: (route: Route) => void;
   back: () => void;
   registerBackGuard: (guard: () => boolean) => () => void;
   commit: (update: (current: Library) => Library) => Promise<void>;
   update: (
      movie: Film,
      change: Partial<Pick<Entry, 'favorite' | 'liked' | 'pending' | 'viewing' | 'progress'>>
   ) => Promise<boolean>;
   setCredential: (key: string) => void;
}
export const Context = createContext<Session | null>(null);
/**
 * Accesses the active journal. Takes no inputs.
 * @returns The current application session.
 */
export function useSession() {
   const session = useContext(Context);
   if (!session) throw new Error('Missing session');
   return session;
}
