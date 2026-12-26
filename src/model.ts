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
   firstViewing: z.boolean().optional(),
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
const viewingSchema = z
   .union([
      viewingFields.extend({ rating: ratingSchema.nullable() }),
      viewingFields
         .extend({ ratings: z.array(z.number().int().min(0).max(5)).length(5).nullable() })
         .transform(({ ratings, ...viewing }) => ({
            ...viewing,
            rating: ratings
               ? (ratings.reduce((sum, value) => sum + value, 0) * 2) / ratings.length
               : null,
         })),
   ])
   .refine(({ date, firstViewing }) => firstViewing !== false || date !== null);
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
const progressSchema = progressPoint
   .and(
      z.object({
         firstViewing: z.boolean().optional(),
         rating: ratingSchema.nullable(),
         saved: z.number(),
         ratingLocalOnly: z.literal(true).optional(),
         history: z.array(progressEvent).optional(),
      })
   )
   .refine(({ firstViewing, history }) => {
      if (firstViewing !== false) return true;
      const views = history?.filter((point) => point.completed);
      return !!views?.length && views.every(({ date }) => date !== null);
   });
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
export type ViewingDates = Pick<Viewing, 'date' | 'firstViewing' | 'rewatches'>;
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
 * Removes estimated completions while preserving dated events and episode checkpoints.
 * @param progress Series record from a saved journal.
 * @returns The original record when its counters and dates already agree.
 */
function cleanSeriesProgress(progress: Progress): Progress {
   let count = 0;
   let changed = false;
   const history: Progress['history'] = [];
   for (const point of progress.history ?? []) {
      if (point.completed) {
         if (!point.date && (count > 0 || seriesWatchCount(point) > 1)) {
            changed = true;
            continue;
         }
         count++;
      }
      const watches = point.completed ? count : Math.min(count, seriesWatchCount(point));
      if (seriesWatchCount(point) === watches) history.push(point);
      else {
         changed = true;
         history.push({ ...point, watches });
      }
   }
   const watches = count || (completedSeries(progress) ? 1 : 0);
   if (!changed && watches === seriesWatchCount(progress)) return progress;
   return { ...progress, watches, history };
}

/**
 * Drops obsolete repeat estimates without modifying existing journal entries.
 * @param library Stored, downloaded or imported titles.
 * @returns The same library when no cleanup is necessary.
 */
export function cleanRewatches(library: Library): Library {
   let result = library;
   for (const [key, entry] of Object.entries(library)) {
      const progress = entry.progress && cleanSeriesProgress(entry.progress);
      if (entry.viewing?.undatedRewatches === undefined && progress === entry.progress) continue;
      if (result === library) result = { ...library };
      if (entry.viewing) {
         const viewing = { ...entry.viewing };
         delete viewing.undatedRewatches;
         result[key] = { ...entry, viewing };
      } else result[key] = { ...entry, progress };
   }
   return result;
}

/**
 * Reads full series viewings in calendar order, including a possible undated first view.
 * @param progress Saved series progress, if available.
 * @returns The earliest recorded viewing, its first-view status and all later days.
 */
export function seriesViewings(progress?: Progress): ViewingDates {
   const completed = progress?.history?.filter((point) => point.completed) ?? [];
   const days = completed.flatMap(({ date }) => (date ? [date] : [])).sort();
   const date = completed[0]?.date === null ? null : (days.shift() ?? null);
   return { date, firstViewing: progress?.firstViewing, rewatches: days };
}

/**
 * Resolves the earliest viewing's type for display, including older dated records.
 * @param dates Earliest recorded date and its saved type.
 * @returns Whether it was the first viewing, or undefined for an unclassified undated record.
 */
export function firstViewingStatus({ date, firstViewing }: ViewingDates) {
   return firstViewing ?? (date === null ? undefined : true);
}

/**
 * Checks whether the draft has a viewing type and any date required by that type.
 * @param dates Draft dates, if a viewing type has been selected.
 * @returns Whether the draft can be saved.
 */
export function canSaveViewingDates(dates?: ViewingDates): dates is ViewingDates {
   return dates !== undefined && (dates.firstViewing !== false || dates.date !== null);
}

/**
 * Compares viewing types and dates in calendar order.
 * @param first Earlier form values, if a type was selected.
 * @param second Current form values, if a type is selected.
 * @returns Whether both forms describe the same viewings.
 */
export function sameViewingDates(first?: ViewingDates, second?: ViewingDates) {
   if (!first || !second) return first === second;
   return (
      first.date === second.date &&
      first.firstViewing === second.firstViewing &&
      first.rewatches.length === second.rewatches.length &&
      first.rewatches.every((day, index) => day === second.rewatches[index])
   );
}

/**
 * Finds the latest recorded series completion.
 * @param progress Stored series record, if available.
 * @returns The most recent day or null for an undated viewing.
 */
export function seriesWatchDate(progress?: Progress) {
   let latest: string | null = null;
   for (const point of progress?.history ?? []) {
      if (point.completed && point.date && (!latest || point.date > latest)) latest = point.date;
   }
   return latest;
}

/**
 * Saves the selected viewing dates, preserving the original episode positions.
 * @param previous Last saved series record, if available.
 * @param next Updated series record.
 * @param dates Earliest recorded viewing and dated repeats in calendar order.
 * @returns Completed progress with consecutive viewing numbers.
 */
export function recordProgress(
   previous: Progress | undefined,
   next: Progress,
   dates: ViewingDates
): Progress {
   const { firstViewing } = dates;
   if (previous?.completed && sameViewingDates(seriesViewings(previous), dates))
      return { ...next, firstViewing, watches: previous.watches, history: previous.history };
   const history = previous?.history?.length
      ? previous.history
      : previous && !previous.completed
        ? [{ ...progressPoint.parse(previous), date: null }]
        : [];
   const checkpoints = history.filter((point) => !point.completed);
   const completed = history
      .filter((point) => point.completed)
      .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
   const days = [dates.date, ...dates.rewatches];
   const point = progressPoint.parse(next);
   let index = 0;
   const views = days.map((date, i) => {
      while (index < completed.length && (completed[index].date ?? '') < (date ?? '')) index++;
      const original = completed[index]?.date === date ? completed[index++] : point;
      return { ...original, watches: i + 1, date };
   });
   return { ...next, firstViewing, watches: views.length, history: [...checkpoints, ...views] };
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
 * Limits new repeats to the past 30 local calendar days, including today.
 * @param earliest Earliest recorded day or null for an unspecified first viewing.
 * @returns Earliest day that can be selected.
 */
export function earliestRewatch(earliest: string | null) {
   const start = recent(29);
   return earliest && earliest > start ? earliest : start;
}

/**
 * Adds one eligible viewing without filtering existing history.
 * @param dates Saved earliest viewing and later repeats.
 * @param day Selected local calendar day.
 * @returns Updated dates or null when the day is outside the allowed range.
 */
export function addRewatch(
   { date, firstViewing, rewatches }: ViewingDates,
   day: string
): ViewingDates | null {
   if (!z.iso.date().safeParse(day).success || day < earliestRewatch(date) || day > dayKey())
      return null;
   return { date, firstViewing, rewatches: [...rewatches, day].sort() };
}

/**
 * Describes a viewing date.
 * @param day Exact day or an unspecified past date.
 * @returns A Spanish date label.
 */
export function dateLabel(day: string | null) {
   if (!day) return 'Hace mucho';
   if (day === recent(0)) return 'Hoy';
   if (day === recent(1)) return 'Ayer';
   return new Date(day + 'T12:00:00').toLocaleDateString('es-MX', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
   });
}

/**
 * Counts the earliest recorded viewing and all later repeats.
 * @param viewing Saved dates for a movie or series.
 * @returns The total number of viewings.
 */
export function viewingCount(viewing: ViewingDates) {
   return 1 + viewing.rewatches.length;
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
