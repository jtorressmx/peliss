import { z } from 'zod';

import { type JournalData, journalSchema } from '@/src/journal';
import { cleanRewatches, completedSeries, type Library, librarySchema } from '@/src/model';

const backupSchema = z.union([
   journalSchema.extend({ version: z.literal(2) }),
   z.object({ version: z.literal(1), library: librarySchema }),
   librarySchema.transform((library) => ({ library })),
]);
export type BackupData = JournalData | { library: Library };

/**
 * Applies the import's rating permission to the records supplied by the backup.
 * @param library Validated backup records.
 * @param syncRatings Whether imported ratings may be sent to TMDB.
 * @returns The imported records with their local rating permissions.
 */
function applyImportedRatingPermission(library: Library, syncRatings: boolean): Library {
   const imported: Library = {};
   const ratingLocalOnly = syncRatings ? undefined : true;
   for (const [id, entry] of Object.entries(library)) {
      const { viewing, progress } = entry;
      imported[id] = {
         ...entry,
         viewing: viewing && {
            ...viewing,
            ratingLocalOnly: viewing.rating === null ? undefined : ratingLocalOnly,
         },
         progress: progress && {
            ...progress,
            ratingLocalOnly: progress.rating === null ? undefined : ratingLocalOnly,
         },
      };
   }
   return imported;
}

/**
 * Adds a backup's titles, list memberships and missing records to the library.
 * @param current The current library.
 * @param incoming The validated backup.
 * @returns Merged records with completed viewings taking precedence over pending flags.
 */
function addToLibrary(current: Library, incoming: Library): Library {
   const combined = { ...current };
   for (const [id, entry] of Object.entries(incoming)) {
      const existing = current[id];
      const viewing = existing?.viewing ?? entry.viewing;
      const progress = existing?.progress ?? entry.progress;
      combined[id] = {
         ...(existing ?? entry),
         updated: Math.max(existing?.updated ?? entry.updated, entry.updated),
         tmdbRating: existing?.tmdbRating ?? entry.tmdbRating,
         viewing,
         progress,
         pending: !viewing && !completedSeries(progress) && (existing?.pending || entry.pending),
         favorite: existing?.favorite || entry.favorite,
         liked: existing?.liked || entry.liked,
         watching: existing?.watching ?? entry.watching,
      };
   }
   return combined;
}

/**
 * Checks for exportable records, including standalone preferences.
 * @param data Current journal.
 * @returns Whether a backup has any content.
 */
export function hasData(data: JournalData) {
   return !!(
      Object.keys(data.library).length ||
      data.savedCollections.length ||
      data.movieTier.length ||
      data.seriesTier.length ||
      Object.keys(data.picks).length
   );
}

/**
 * Serializes journal content without credentials or replication state.
 * @param data Journal to export.
 * @param date Export time.
 * @returns A versioned JSON file.
 */
export function backupContents(data: JournalData, date: Date) {
   return JSON.stringify(
      { version: 2, exportedAt: date.toISOString(), ...journalSchema.parse(data) },
      null,
      2
   );
}

/**
 * Accepts full backups and earlier library-only formats.
 * @param contents Selected file text.
 * @returns Validated data or null for an invalid file.
 */
export function parseBackup(contents: string): BackupData | null {
   try {
      const result = backupSchema.safeParse(JSON.parse(contents.replace(/^\uFEFF/, '')));
      return result.success ? result.data : null;
   } catch (error) {
      if (error instanceof SyntaxError) return null;
      throw error;
   }
}

/**
 * Merges or replaces only fields supplied by the backup format.
 * @param current Destination journal.
 * @param backup Parsed file or device library.
 * @param replace Whether to replace existing content.
 * @param ratings Whether imported ratings may be sent to TMDB.
 * @returns A single journal edit for storage and replication.
 */
export function importData(
   current: JournalData,
   backup: BackupData,
   replace: boolean,
   ratings: boolean
): JournalData {
   const incoming = applyImportedRatingPermission(cleanRewatches(backup.library), ratings);
   const library = replace ? incoming : addToLibrary(current.library, incoming);
   if (!('savedCollections' in backup)) return { ...current, library };
   const { movieTier, seriesTier, picks, savedCollections } = backup;
   if (replace) return { library, movieTier, seriesTier, picks, savedCollections };
   const existing = new Set(current.savedCollections.map((group) => group.id));
   return {
      library,
      movieTier: [...new Set([...current.movieTier, ...movieTier])],
      seriesTier: [...new Set([...current.seriesTier, ...seriesTier])],
      picks: { ...picks, ...current.picks },
      savedCollections: [
         ...current.savedCollections,
         ...savedCollections.filter((group) => !existing.has(group.id)),
      ],
   };
}
