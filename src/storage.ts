import AsyncStorage from '@react-native-async-storage/async-storage';
import { z } from 'zod';

import type { ProfileHighlights } from '@/src/activity';
import { restoreCatalogPages } from '@/src/catalog-cache';
import { keyName, readCredential, sessionKey } from '@/src/credentials';
import {
   type Library,
   librarySchema,
   preferencesSchema,
   type SavedCollection,
   savedCollectionsSchema,
} from '@/src/model';
import type { TmdbSync } from '@/src/session';
import { type AppearancePreference, appearances } from '@/src/theme';

const appearanceKey = 'appearance';
const appearanceSchema = z.enum(appearances);
const recentLibrarySearchesKey = 'recentLibrarySearches';
const recentLibrarySearchesSchema = z.array(z.string());
const movieTierKey = 'movieTier';
const savedCollectionsKey = 'savedCollections';
const seriesTierKey = 'seriesTier';
const movieKey = z.string().regex(/^\d+$/);
const seriesKey = z.string().regex(/^tv:\d+$/);

/**
 * Restores saved collections from local storage. Takes no inputs.
 * @returns A promise for the available saved collections.
 */
async function loadSavedCollections() {
   const saved = await AsyncStorage.getItem(savedCollectionsKey);
   if (!saved) return [];
   try {
      return savedCollectionsSchema.safeParse(JSON.parse(saved)).data ?? [];
   } catch (error) {
      if (error instanceof SyntaxError) return [];
      throw error;
   }
}

/**
 * Persists collection references and their last loaded installments.
 * @param collections Saved collections in display order.
 * @returns A promise for the storage write.
 */
export function saveCollections(collections: SavedCollection[]) {
   return AsyncStorage.setItem(savedCollectionsKey, JSON.stringify(collections));
}

/**
 * Reads the movie highlighted in one collection.
 * @param collectionId The TMDB collection identifier.
 * @returns A promise for the saved movie key, or null.
 */
export function readCollectionHighlight(collectionId: number) {
   return AsyncStorage.getItem(`collectionHighlight:${collectionId}`);
}

/**
 * Stores the collection's highlighted movie.
 * @param collectionId The TMDB collection identifier.
 * @param movieKey Highlighted movie key, or null to clear the highlight.
 * @returns A promise for the storage write.
 */
export function saveCollectionHighlight(collectionId: number, movieKey: string | null) {
   const key = `collectionHighlight:${collectionId}`;
   return movieKey === null ? AsyncStorage.removeItem(key) : AsyncStorage.setItem(key, movieKey);
}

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
 * Restores ranked keys, seeding a missing list from a previous favorite.
 * @param key Storage key for the requested ranking.
 * @param saved The persisted ordered array, if present.
 * @param previousFavorite The legacy profile selection, if present.
 * @returns A promise for the ordered movie keys.
 */
async function restoreTier(
   key: keyof ProfileHighlights,
   saved: string | null,
   previousFavorite: string | null
) {
   const schema = key === seriesTierKey ? seriesKey : movieKey;
   if (saved !== null) {
      try {
         return [...new Set(z.array(schema).safeParse(JSON.parse(saved)).data ?? [])];
      } catch (error) {
         if (error instanceof SyntaxError) return [];
         throw error;
      }
   }
   const legacy = schema.safeParse(previousFavorite);
   if (!legacy.success) return [];
   const tier = [legacy.data];
   await saveTier(key, tier);
   return tier;
}

/**
 * Persists the order of one personal ranking.
 * @param key Ranking to update.
 * @param ids Library keys in preference order.
 * @returns A promise for the storage write.
 */
export function saveTier(key: keyof ProfileHighlights, ids: readonly string[]) {
   return AsyncStorage.setItem(key, JSON.stringify(ids));
}

/**
 * Restores the optional cover rotation, restarting it when the preference is invalid.
 * @param saved Serialized preferences from local storage.
 * @returns The initial cover index.
 */
function restoreCover(saved: string | null) {
   if (!saved) return 0;
   try {
      return preferencesSchema.safeParse(JSON.parse(saved)).data?.cover ?? 0;
   } catch (error) {
      if (error instanceof SyntaxError) return 0;
      throw error;
   }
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
      recentSearches,
      appearance,
      film,
      series,
      tier,
      seriesTier,
      savedCollections,
   ] = await Promise.all([
      AsyncStorage.getItem('library'),
      AsyncStorage.getItem('preferences'),
      readCredential(keyName),
      readCredential(sessionKey),
      AsyncStorage.getItem('tmdbSyncPaused'),
      AsyncStorage.getItem('tmdbAutoRatings'),
      loadRecentLibrarySearches(),
      AsyncStorage.getItem(appearanceKey),
      AsyncStorage.getItem('profileFavoriteFilm'),
      AsyncStorage.getItem('profileFavoriteSeries'),
      AsyncStorage.getItem(movieTierKey),
      AsyncStorage.getItem(seriesTierKey),
      loadSavedCollections(),
      restoreCatalogPages(),
   ]);
   const library: Library = saved ? librarySchema.parse(JSON.parse(saved)) : {};
   const cover = restoreCover(options);
   const [movieTier, rankedSeries] = await Promise.all([
      restoreTier(movieTierKey, tier, film),
      restoreTier(seriesTierKey, seriesTier, series),
      AsyncStorage.setItem('preferences', JSON.stringify({ cover: 1 - (cover % 2) })),
   ]);
   const tmdbSync: TmdbSync =
      !key || !session ? 'unlinked' : paused === 'true' ? 'paused' : 'active';
   return {
      appearance: appearanceSchema.safeParse(appearance).data ?? 'Sistema',
      cover,
      profileHighlights: { movieTier, seriesTier: rankedSeries },
      library,
      savedCollections,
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
