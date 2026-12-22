import { z } from 'zod';

const path = z
   .string()
   .regex(/^\/[\w.-]+$/)
   .optional();
export const referenceSchema = z.object({ id: z.number().int().positive(), name: z.string() });
export const personSchema = referenceSchema.extend({
   profile_path: path.nullable(),
   character: z.string().optional(),
});
export type Person = z.infer<typeof personSchema>;
export const filmSchema = z.object({
   catalogPending: z.literal(true).optional(),
   id: z.number().int().positive(),
   media: z.literal('tv').optional(),
   seasons: z
      .array(
         z.object({
            number: z.number().int().positive(),
            episodes: z.number().int().nonnegative(),
         })
      )
      .optional(),
   title: z.string(),
   originalTitle: z.string().optional(),
   year: z.string(),
   releaseDate: z.iso.date().optional(),
   genre: z.string(),
   genres: z.array(z.string()).optional(),
   language: z.string().optional(),
   score: z.number(),
   poster: path,
   backdrop: path,
   collection: referenceSchema.optional(),
   directors: z.array(personSchema).optional(),
   writers: z.array(personSchema).optional(),
   actors: z.array(personSchema).optional(),
   director: z.string(),
   cast: z.string(),
   minutes: z.number(),
   synopsis: z.string(),
});
export type Film = z.infer<typeof filmSchema>;
export const savedCollectionsSchema = z.array(
   referenceSchema.extend({
      movies: z.array(filmSchema),
      catalogPending: z.literal(true).optional(),
   })
);
export type SavedCollection = z.infer<typeof savedCollectionsSchema>[number];
export const documentaryGenre = 'Documental';

/**
 * Checks whether a title has enough information to display in a list.
 * @param movie Stored or catalog title.
 * @returns Whether it has a poster, a name, a year, and descriptive information.
 */
export function hasTitlePreview(movie: Film) {
   return (
      !!movie.poster &&
      !!movie.title.trim() &&
      /^[1-9]\d{3}$/.test(movie.year) &&
      (!!movie.synopsis.trim() ||
         [movie.genre, ...(movie.genres ?? [])]
            .map((genre) => genre.trim())
            .some((genre) => !!genre && genre !== 'Cine' && genre !== 'Serie'))
   );
}

/**
 * Checks whether a title belongs in public catalog results.
 * @param movie Title with saved catalog genres.
 * @returns Whether the title can be shown in the public catalog.
 */
export function isCatalogTitle(movie: Film) {
   return (
      hasTitlePreview(movie) &&
      movie.genre !== documentaryGenre &&
      !movie.genres?.includes(documentaryGenre)
   );
}

export const catalogs = ['Películas', 'Series'] as const;
export type Catalog = (typeof catalogs)[number];

/**
 * Identifies a title within the shared library.
 * @param movie Catalog title.
 * @returns A legacy movie key or a namespaced series key.
 */
export function libraryKey(movie: Film) {
   return movie.media === 'tv' ? `tv:${movie.id}` : String(movie.id);
}

export const ratingSchema = z.number().min(0).max(10).multipleOf(0.1);
const viewingFields = z.object({
   date: z.iso.date().nullable(),
   undatedRewatches: z.number().int().nonnegative().optional(),
   rewatches: z
      .array(z.iso.date())
      .default([])
      .transform((days) => days.sort()),
   categories: z.array(z.string()),
   review: z.string(),
   saved: z.number(),
   ratingLocalOnly: z.literal(true).optional(),
});
const viewingSchema = z.union([
   viewingFields.extend({ rating: ratingSchema.nullable() }),
   viewingFields
      .extend({ ratings: z.array(z.number().int().min(0).max(5)).length(5).nullable() })
      .transform(({ ratings, ...viewing }) => ({
         ...viewing,
         rating: ratings
            ? (ratings.reduce((sum, value) => sum + value, 0) * 2) / ratings.length
            : null,
      })),
]);
const episodePosition = {
   season: z.number().int().positive(),
   episode: z.number().int().positive(),
};
const watchTotal = z.number().int().nonnegative().optional();
const progressPoint = z.union([
   z.object({ ...episodePosition, completed: z.literal(true).optional(), watches: watchTotal }),
   z.object({
      season: z.undefined().optional(),
      episode: z.undefined().optional(),
      completed: z.literal(true),
      watches: watchTotal,
   }),
]);
const progressEvent = progressPoint.and(z.object({ date: z.iso.date().nullable() }));
const progressSchema = progressPoint.and(
   z.object({
      rating: ratingSchema.nullable(),
      saved: z.number(),
      ratingLocalOnly: z.literal(true).optional(),
      history: z.array(progressEvent).optional(),
   })
);
export const interactionSchema = z.object({
   favorite: z.boolean(),
   pending: z.boolean(),
   liked: z.boolean().optional(),
   watching: z.boolean().optional(),
   updated: z.number(),
   tmdbRating: ratingSchema.optional(),
   tmdbRatingSync: z
      .object({ accountId: z.number().int().positive(), score: ratingSchema })
      .optional(),
   viewing: viewingSchema.optional(),
   progress: progressSchema.optional(),
});
const entrySchema = interactionSchema.extend({ movie: filmSchema });
export type Entry = z.infer<typeof entrySchema>;
export type Viewing = NonNullable<Entry['viewing']>;
export type Progress = NonNullable<Entry['progress']>;
export const librarySchema = z
   .record(z.string().regex(/^(?:tv:)?\d+$/), entrySchema)
   .refine((entries) =>
      Object.entries(entries).every(
         ([id, entry]) =>
            id === libraryKey(entry.movie) &&
            (entry.movie.media === 'tv'
               ? !entry.viewing
               : !entry.progress && !entry.liked && entry.watching === undefined)
      )
   );
export type Library = z.infer<typeof librarySchema>;

export const gridColumns = 3;
export const preferencesSchema = z.object({
   cover: z.number().int().nonnegative(),
});

/**
 * Describes a saved stopping point.
 * @param progress Last watched episode.
 * @param compact Whether to shorten the season label for narrow rows.
 * @returns A compact season and episode label.
 */
export function progressLabel(progress: z.infer<typeof progressPoint>, compact = false) {
   if (progress.completed) return 'Completada';
   return `${compact ? 'T' : 'Temporada '}${progress.season} · Capítulo ${progress.episode}`;
}

/**
 * Counts full series viewings, including records predating the counter.
 * @param progress Saved series progress or a history entry.
 * @returns The number of complete viewings.
 */
export function seriesWatchCount(progress: z.infer<typeof progressPoint>) {
   return progress.watches ?? (progress.completed ? 1 : 0);
}

/**
 * Reads the watching status, recognizing older episode progress.
 * @param entry Stored title, if available.
 * @returns Whether the series is currently being watched.
 */
export function isWatching(entry?: Entry) {
   return entry?.watching ?? (!!entry?.progress && !entry.progress.completed);
}

/**
 * Reads completed series viewings, including prior completions in a legacy rewatch.
 * @param progress Stored series record, if available.
 * @returns Completed viewing data, or undefined when the series has never been finished.
 */
export function completedSeries(progress?: Progress): Progress | undefined {
   if (!progress) return undefined;
   if (progress.completed) return progress;
   if (seriesWatchCount(progress) === 0) return undefined;
   return { ...progress, completed: true, season: undefined, episode: undefined };
}

/**
 * Gets series checkpoints in save order, keeping legacy progress undated.
 * @param progress Current series record.
 * @returns The saved checkpoints or the only known position.
 */
export function seriesHistory(progress: Progress) {
   return progress.history?.length
      ? progress.history
      : [{ ...progressPoint.parse(progress), date: null }];
}

/**
 * Finds the viewing date associated with a series completion count.
 * @param progress Stored series record, if available.
 * @param watches Completed viewing number, defaulting to the current total.
 * @returns The recorded day or null for an undated viewing.
 */
export function seriesWatchDate(progress?: Progress, watches?: number) {
   if (!progress) return null;
   const count = watches ?? seriesWatchCount(progress);
   const history = progress.history ?? [];
   for (let i = history.length - 1; i >= 0; i--) {
      const point = history[i];
      if (point.completed && seriesWatchCount(point) === count) return point.date;
   }
   return null;
}

/**
 * Adds a series completion or corrects the date for an existing total.
 * @param previous Last saved series record, if available.
 * @param next Updated series record.
 * @param date Selected viewing date or null for an unspecified past viewing.
 * @returns The updated progress with earlier checkpoints preserved.
 */
export function recordProgress(
   previous: Progress | undefined,
   next: Progress,
   date: string | null
): Progress {
   const count = seriesWatchCount(next);
   if (
      previous?.completed &&
      seriesWatchCount(previous) === count &&
      date === seriesWatchDate(previous)
   ) {
      return { ...next, history: previous.history };
   }
   const history = previous ? seriesHistory(previous) : [];
   const earlier = history.filter((point) => !point.completed || seriesWatchCount(point) < count);
   const point = { ...progressPoint.parse(next), date };
   return { ...next, history: [...earlier, point] };
}

/**
 * Formats a local calendar day.
 * @param day Local date, defaulting to today.
 * @returns A sortable date key.
 */
export function dayKey(day = new Date()) {
   return [
      day.getFullYear(),
      String(day.getMonth() + 1).padStart(2, '0'),
      String(day.getDate()).padStart(2, '0'),
   ].join('-');
}

/**
 * Checks whether an installment has a future release date.
 * @param movie Catalog title with an optional release date.
 * @param today Current local date key.
 * @returns Whether the release is scheduled after today.
 */
export function isUpcomingRelease(movie: Film, today = dayKey()) {
   return !!movie.releaseDate && movie.releaseDate > today;
}

/**
 * Gets a recent date.
 * @param offset Number of days before today.
 * @returns The local day key.
 */
export function recent(offset: number) {
   const date = new Date();
   date.setDate(date.getDate() - offset);
   return dayKey(date);
}

/**
 * Describes a viewing date.
 * @param day Exact day or an unspecified past date.
 * @returns A Spanish date label.
 */
export function dateLabel(day: string | null) {
   if (!day) return 'Hace mucho tiempo';
   if (day === recent(0)) return 'Hoy';
   if (day === recent(1)) return 'Ayer';
   return new Date(day + 'T12:00:00').toLocaleDateString('es-MX', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
   });
}

/**
 * Counts the initial viewing and all repeats.
 * @param viewing Saved movie record.
 * @returns The total number of viewings.
 */
export function viewingCount(viewing: Viewing) {
   return 1 + viewing.rewatches.length + (viewing.undatedRewatches ?? 0);
}

/**
 * Formats a movie or viewing duration.
 * @param minutes Known running time in minutes.
 * @returns Hours and minutes, or an empty label for unknown durations.
 */
export function durationLabel(minutes: number) {
   const hours = Math.floor(minutes / 60);
   return [hours ? hours + ' h' : '', minutes % 60 ? (minutes % 60) + ' min' : '']
      .filter(Boolean)
      .join(' ');
}

/**
 * Normalizes text for catalog matching.
 * @param text Input to compare.
 * @returns Lowercase text without accents.
 */
export function normalize(text: string) {
   return text
      .trim()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
}

export const suggestedCategories: readonly string[] = [
   'Familiar',
   'Para volver a ver',
   'Cine mexicano',
   'Cine latinoamericano',
   'Clásicos',
];
const presets = new Set(suggestedCategories.map(normalize));

/**
 * Sorts user-created tags before presets, alphabetically within each group.
 * @param first First tag label.
 * @param second Second tag label.
 * @returns The relative position of the two tags.
 */
export function compareTags(first: string, second: string) {
   return (
      Number(presets.has(normalize(first))) - Number(presets.has(normalize(second))) ||
      first.localeCompare(second, 'es-MX')
   );
}

/**
 * Groups a movie's catalog genres and personal viewing categories.
 * @param movie Catalog title.
 * @param categories Saved or draft viewing categories, if available.
 * @returns Distinct catalog genres and categories outside the catalog genres.
 */
export function viewingCategories(movie: Film, categories: readonly string[] = []) {
   const genres = new Map<string, string>();
   for (const genre of [...(movie.genres ?? []), movie.genre]) {
      const key = normalize(genre);
      if (key && key !== 'cine' && key !== 'serie' && !genres.has(key)) genres.set(key, genre);
   }
   return {
      genres: [...genres.values()],
      personal: categories.filter((category) => !genres.has(normalize(category))).sort(compareTags),
   };
}
