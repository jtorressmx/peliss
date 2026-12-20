import AsyncStorage from '@react-native-async-storage/async-storage';
import { z } from 'zod';

import { keyName, readCredential, sessionKey } from '@/src/credentials';
import {
   type Display,
   displaySchema,
   type Library,
   librarySchema,
   preferencesSchema,
} from '@/src/model';
import type { TmdbSync } from '@/src/session';
import { type AppearancePreference, appearances } from '@/src/theme';

const appearanceKey = 'appearance';
const appearanceSchema = z.enum(appearances);
const recentLibrarySearchesKey = 'recentLibrarySearches';
const recentLibrarySearchesSchema = z.array(z.string());
const movieTierKey = 'movieTier';
const movieKey = z.string().regex(/^\d+$/);
const movieTierSchema = z.array(movieKey);

/**
 * Restores optional search history. Takes no inputs.
 * @returns A promise for the saved terms or an empty history if unavailable.
 */
async function loadRecentLibrarySearches(): Promise<string[]> {
   try {
      const saved = await AsyncStorage.getItem(recentLibrarySearchesKey);
      if (!saved) return [];
      const value: unknown = JSON.parse(saved);
      return recentLibrarySearchesSchema.safeParse(value).data ?? [];
   } catch {
      return [];
   }
}

/**
 * Restores the ranked movie keys, seeding the tier from a previously chosen favorite.
 * @param saved The persisted ordered array, if present.
 * @param previousFavorite The legacy profile selection, if present.
 * @returns A promise for the ordered movie keys.
 */
async function restoreMovieTier(saved: string | null, previousFavorite: string | null) {
   if (saved !== null) {
      try {
         return movieTierSchema.safeParse(JSON.parse(saved)).data ?? [];
      } catch (error) {
         if (error instanceof SyntaxError) return [];
         throw error;
      }
   }
   const legacy = movieKey.safeParse(previousFavorite);
   if (!legacy.success) return [];
   const tier = [legacy.data];
   await AsyncStorage.setItem(movieTierKey, JSON.stringify(tier));
   return tier;
}

/**
 * Opens the journal and rotates the cover. Takes no inputs.
 * @returns A promise for the journal, local preferences and account sync status.
 */
export async function load() {
   const [
      saved,
      options,
      key,
      session,
      paused,
      automatic,
      display,
      recentSearches,
      appearance,
      film,
      series,
      tier,
   ] = await Promise.all([
      AsyncStorage.getItem('library'),
      AsyncStorage.getItem('preferences'),
      readCredential(keyName),
      readCredential(sessionKey),
      AsyncStorage.getItem('tmdbSyncPaused'),
      AsyncStorage.getItem('tmdbAutoRatings'),
      AsyncStorage.getItem('display'),
      loadRecentLibrarySearches(),
      AsyncStorage.getItem(appearanceKey),
      AsyncStorage.getItem('profileFavoriteFilm'),
      AsyncStorage.getItem('profileFavoriteSeries'),
      AsyncStorage.getItem(movieTierKey),
   ]);
   const library: Library = saved ? librarySchema.parse(JSON.parse(saved)) : {};
   const { cover } = options ? preferencesSchema.parse(JSON.parse(options)) : { cover: 0 };
   const [movieTier] = await Promise.all([
      restoreMovieTier(tier, film),
      AsyncStorage.setItem('preferences', JSON.stringify({ cover: 1 - (cover % 2) })),
   ]);
   const tmdbSync: TmdbSync =
      !key || !session ? 'unlinked' : paused === 'true' ? 'paused' : 'active';
   return {
      appearance: appearanceSchema.safeParse(appearance).data ?? 'Sistema',
      display: displaySchema.parse(display ? JSON.parse(display) : {}),
      cover,
      profileHighlights: { movieTier, favoriteSeries: series ?? undefined },
      library,
      recentSearches,
      key: key ?? '',
      tmdbSync,
      autoRatings: tmdbSync !== 'unlinked' && automatic === 'true',
   };
}

/**
 * Stores the local color scheme preference.
 * @param appearance Selected appearance option.
 * @returns A promise for the preference write.
 */
export function saveAppearance(appearance: AppearancePreference) {
   return AsyncStorage.setItem(appearanceKey, appearance);
}

/**
 * Persists the local library search history.
 * @param searches Latest search terms in recency order.
 * @returns A promise for the history write.
 */
export function saveRecentLibrarySearches(searches: string[]) {
   return AsyncStorage.setItem(recentLibrarySearchesKey, JSON.stringify(searches));
}

/**
 * Stores the local title layout preference.
 * @param display Selected layout.
 * @returns A promise for the preference write.
 */
export function saveDisplay(display: Display) {
   return AsyncStorage.setItem('display', JSON.stringify(display));
}

/**
 * Remembers consent for automatic rating uploads.
 * @param enabled Whether saved ratings should be published.
 * @returns A promise for the preference write.
 */
export function saveAutoRatings(enabled: boolean) {
   return AsyncStorage.setItem('tmdbAutoRatings', String(enabled));
}

/**
 * Saves the sync preference independently of catalog access and account credentials.
 * @param enabled Whether Peliss may exchange data with the linked account.
 * @returns A promise for the preference write.
 */
export function saveTmdbSync(enabled: boolean) {
   return AsyncStorage.setItem('tmdbSyncPaused', String(!enabled));
}

/**
 * Persists a journal snapshot.
 * @param library Updated entries.
 * @returns A promise for the write.
 */
export function saveLibrary(library: Library) {
   return AsyncStorage.setItem('library', JSON.stringify(library));
}
