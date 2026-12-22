import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { z } from 'zod';

import type { ProfileHighlights } from '@/src/activity';
import { restoreCatalogPages } from '@/src/catalog-cache';
import { accountKey, keyName, readCredential, sessionKey } from '@/src/credentials';
import { librarySchema, preferencesSchema, savedCollectionsSchema } from '@/src/model';
import { cleanReplica, emptyReplica, replicaSchema, type Replica } from '@/src/journal';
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

export const accountSchema = z.object({ id: z.uuid(), email: z.string().min(1) });
export type Account = z.infer<typeof accountSchema>;

/**
 * Reads the selected account without contacting the server. Takes no inputs.
 * @returns The owner of the offline journal or null for guest mode.
 */
export async function currentAccount() {
   const stored = await readCredential(accountKey);
   return stored ? accountSchema.parse(JSON.parse(stored)) : null;
}

/**
 * Separates account settings while retaining the original guest keys.
 * @param name Base storage key.
 * @param account Selected owner.
 * @returns The device key for this owner.
 */
export function scoped(name: string, account: Account | null) {
   return account ? name + '.' + account.id : name;
}

/**
 * Restores optional search history.
 * @param account Selected owner.
 * @returns Saved terms or an empty history if unavailable.
 */
async function loadRecentLibrarySearches(account: Account | null): Promise<string[]> {
   try {
      const saved = await AsyncStorage.getItem(scoped(recentLibrarySearchesKey, account));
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
 * @returns The ordered title keys.
 */
function restoreTier(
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
   return [legacy.data];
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

const journalKey = 'peliss.journal.v1';
const partLength = 500_000;

/**
 * Reads a complete snapshot without exceeding the Android SQLite cursor window.
 * @param key Owner-specific journal key.
 * @returns Serialized journal or null on first use.
 */
async function readJournal(key: string) {
   const stored = await AsyncStorage.getItem(key);
   if (stored === null || Platform.OS !== 'android') return stored;
   const count = z.number().int().positive().max(1024).parse(Number(stored));
   const rows = await AsyncStorage.multiGet(
      Array.from({ length: count }, (_, index) => key + ':' + index)
   );
   if (rows.length !== count || rows.some(([, value]) => value === null))
      throw new Error('Incomplete journal');
   return rows.map(([, value]) => value).join('');
}

/**
 * Opens one journal, migrating guest records from earlier versions on first use.
 * @param account Selected owner.
 * @returns Durable data and its sync cursor.
 */
export async function loadReplica(account: Account | null): Promise<Replica> {
   const stored = await readJournal(scoped(journalKey, account));
   if (stored) {
      const current = replicaSchema.parse(JSON.parse(stored));
      const next = cleanReplica(current, !!account);
      if (next !== current) await saveReplica(account, next);
      return next;
   }
   const replica = emptyReplica();
   if (account) return replica;
   const [saved, film, series, tier, seriesTier, savedCollections, keys] = await Promise.all([
      AsyncStorage.getItem('library'),
      AsyncStorage.getItem('profileFavoriteFilm'),
      AsyncStorage.getItem('profileFavoriteSeries'),
      AsyncStorage.getItem(movieTierKey),
      AsyncStorage.getItem(seriesTierKey),
      loadSavedCollections(),
      AsyncStorage.getAllKeys(),
   ]);
   const highlights = await AsyncStorage.multiGet(
      keys.filter((key) => /^collectionHighlight:\d+$/.test(key))
   );
   const picks: Record<string, string> = {};
   for (const [key, value] of highlights)
      if (value && movieKey.safeParse(value).success)
         picks[key.slice('collectionHighlight:'.length)] = value;
   replica.data = {
      library: saved ? librarySchema.parse(JSON.parse(saved)) : {},
      movieTier: restoreTier(movieTierKey, tier, film),
      seriesTier: restoreTier(seriesTierKey, seriesTier, series),
      savedCollections,
      picks,
   };
   const next = cleanReplica(replica, false);
   if (next !== replica) await saveReplica(account, next);
   return next;
}

/**
 * Persists content and pending changes together.
 * @param account Owner of the journal.
 * @param replica Next durable snapshot.
 * @returns The storage operation.
 */
export async function saveReplica(account: Account | null, replica: Replica) {
   const key = scoped(journalKey, account);
   const body = JSON.stringify(replica);
   if (Platform.OS !== 'android') return AsyncStorage.setItem(key, body);
   const rows: [string, string][] = [];
   let start = 0;
   while (start < body.length) {
      let end = Math.min(start + partLength, body.length);
      if (/[\uD800-\uDBFF]/.test(body.charAt(end - 1))) end--;
      rows.push([key + ':' + rows.length, body.slice(start, end)]);
      start = end;
   }
   const previous = Number(await AsyncStorage.getItem(key));
   const count = rows.length;
   for (let index = count; index < previous && index < 1024; index++)
      rows.push([key + ':' + index, '']);
   rows.push([key, String(count)]);
   await AsyncStorage.multiSet(rows);
}

/**
 * Opens the journal and rotates the cover. Takes no inputs.
 * @returns The journal, local preferences and account sync status.
 */
export async function load() {
   const account = await currentAccount();
   const [replica, options, key, session, paused, automatic, recentSearches, appearance] =
      await Promise.all([
         loadReplica(account),
         AsyncStorage.getItem('preferences'),
         readCredential(keyName),
         readCredential(scoped(sessionKey, account)),
         AsyncStorage.getItem(scoped('tmdbSyncPaused', account)),
         AsyncStorage.getItem(scoped('tmdbAutoRatings', account)),
         loadRecentLibrarySearches(account),
         AsyncStorage.getItem(appearanceKey),
         restoreCatalogPages(),
      ]);
   const cover = restoreCover(options);
   await AsyncStorage.setItem('preferences', JSON.stringify({ cover: 1 - (cover % 2) }));
   const tmdbSync: TmdbSync =
      !key || !session ? 'unlinked' : paused === 'true' ? 'paused' : 'active';
   return {
      appearance: appearanceSchema.safeParse(appearance).data ?? 'Sistema',
      cover,
      account,
      replica,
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
 * @param account Selected owner.
 * @param searches Latest search terms in recency order.
 * @returns A promise for the history write.
 */
export function saveRecentLibrarySearches(account: Account | null, searches: string[]) {
   return AsyncStorage.setItem(scoped(recentLibrarySearchesKey, account), JSON.stringify(searches));
}

/**
 * Remembers consent for automatic rating uploads.
 * @param account Selected owner.
 * @param enabled Whether saved ratings should be published.
 * @returns A promise for the preference write.
 */
export function saveAutoRatings(account: Account | null, enabled: boolean) {
   return AsyncStorage.setItem(scoped('tmdbAutoRatings', account), String(enabled));
}

/**
 * Saves the sync preference independently of catalog access and account credentials.
 * @param account Selected owner.
 * @param enabled Whether Peliss may exchange data with the linked account.
 * @returns A promise for the preference write.
 */
export function saveTmdbSync(account: Account | null, enabled: boolean) {
   return AsyncStorage.setItem(scoped('tmdbSyncPaused', account), String(!enabled));
}
