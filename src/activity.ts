import {
   completedSeries,
   durationLabel,
   type Entry,
   type Film,
   hasTitlePreview,
   type Library,
   libraryKey,
   type Progress,
   viewingCount,
} from '@/src/model';

export type ProfileHighlights = { movieTier: readonly string[]; seriesTier: readonly string[] };
export type Stats = ReturnType<typeof summarize>;
type Highlight = { movie: Film; label: string; note: string; favorite: boolean };
const ratingCutoff = 6;
type GenreStats = {
   favorites: number;
   titles: number;
   plays: number;
   primary: number;
};
type Metric = {
   label: string;
   value: string;
   note?: string;
} & ({ icon: 'film' | 'favorite' | 'series' } | { icon: 'score'; average: number });

/**
 * Counts episodes through a saved position when all earlier season lengths are known.
 * @param movie Series metadata.
 * @param progress Last watched episode.
 * @returns The episode count or undefined for incomplete season data.
 */
function episodeCount(movie: Film, progress: Progress) {
   const { season, episode } = progress;
   if (season === undefined || episode === undefined) return undefined;
   const earlier = movie.seasons?.filter((item) => item.number < season) ?? [];
   if (earlier.length !== season - 1) return undefined;
   return earlier.reduce((total, item) => total + item.episodes, episode);
}

/**
 * Reads a personal rating without substituting the catalog score.
 * @param entry Local movie or series.
 * @returns The saved rating or undefined.
 */
export function personalRating(entry: Entry) {
   return entry.viewing?.rating ?? completedSeries(entry.progress)?.rating ?? entry.tmdbRating;
}

/**
 * Selects favorites and distinct viewing highlights for one format.
 * @param entries Movies or series from the local library.
 * @param counts Recorded movie views or known episode counts by entry.
 * @param pinned Key chosen explicitly in the profile.
 * @returns The available highlights, ordered by personal preference.
 */
function highlights(entries: Entry[], counts: ReadonlyMap<Entry, number>, pinned?: string) {
   const ranked = entries
      .filter(({ movie }) => hasTitlePreview(movie))
      .sort(
         (a, b) =>
            (counts.get(b) ?? 0) - (counts.get(a) ?? 0) ||
            b.updated - a.updated ||
            a.movie.id - b.movie.id
      );
   if (!ranked.length) return [];
   const favorite =
      ranked.find(({ movie }) => libraryKey(movie) === pinned) ??
      ranked.find((entry) => entry.favorite);
   const [first, second] = ranked;
   const peak = counts.get(first) ?? 0;
   const leader =
      peak > 1 &&
      peak !== counts.get(second) &&
      ranked.every((entry) => !completedSeries(entry.progress) || counts.has(entry))
         ? first
         : undefined;
   let recent: Entry | undefined;
   if (!favorite && !leader) {
      let latest = -Infinity;
      for (const entry of ranked) {
         const saved = entry.viewing?.saved ?? completedSeries(entry.progress)?.saved;
         if (saved === undefined || saved <= latest) continue;
         recent = entry;
         latest = saved;
      }
   }
   const cards: Highlight[] = [];
   for (const entry of new Set([favorite, leader, recent])) {
      if (!entry) continue;
      const { movie, viewing } = entry;
      const progress = completedSeries(entry.progress);
      const views = viewing ? viewingCount(viewing) : 0;
      const format = movie.media === 'tv' ? 'Serie' : 'Película';
      const label =
         entry === favorite
            ? format + ' favorita'
            : entry === recent
              ? 'Última ' + format.toLowerCase() + ' registrada'
              : format + ' más vista';
      const note =
         progress && entry === leader
            ? `${peak} capítulos`
            : views > 1
              ? `${views} vistas`
              : movie.year;
      cards.push({
         movie,
         label,
         note,
         favorite: entry === favorite,
      });
   }
   return cards;
}

/**
 * Ranks eligible movie genres by favorites, distinct films and views.
 * @param movies Local movie records.
 * @param pinned Explicitly selected favorite movie key.
 * @returns Up to three genre names.
 */
function favoriteGenres(movies: Entry[], pinned?: string) {
   const genres = new Map<string, GenreStats>();
   for (const { movie, viewing, favorite } of movies) {
      if (!viewing || viewing.rating == null || viewing.rating <= ratingCutoff) continue;
      for (const name of new Set(movie.genres?.length ? movie.genres : [movie.genre])) {
         if (!name || name === 'Cine' || name === 'Serie') continue;
         const genre = genres.get(name) ?? {
            favorites: 0,
            titles: 0,
            plays: 0,
            primary: 0,
         };
         if (favorite || libraryKey(movie) === pinned) genre.favorites++;
         genre.titles++;
         genre.plays += viewingCount(viewing);
         if (name === movie.genre) genre.primary++;
         genres.set(name, genre);
      }
   }
   return [...genres]
      .sort(
         ([first, a], [second, b]) =>
            b.favorites - a.favorites ||
            b.titles - a.titles ||
            b.plays - a.plays ||
            b.primary - a.primary ||
            first.localeCompare(second, 'es-MX')
      )
      .slice(0, 3)
      .map(([name]) => name);
}

/**
 * Summarizes viewing activity and ranks genres from watched movies rated above six.
 * @param library Local movie and series records.
 * @param highlightsPreference Ordered movie tier and saved favorite series.
 * @param details Catalog metadata for missing durations and series season lengths.
 * @returns Profile widgets, title counts and monthly movie activity.
 */
export function summarize(
   library: Library,
   highlightsPreference: ProfileHighlights,
   details: ReadonlyMap<string, Film>
) {
   const activity = new Map<string, number[]>();
   const counts = new Map<Entry, number>();
   const movies: Entry[] = [];
   const shows: Entry[] = [];
   let favoriteFilms = 0;
   let favoriteShows = 0;
   let films = 0;
   let series = 0;
   let seriesMinutes = 0;
   let minutes = 0;
   let missingDuration = false;
   let timedSeries = 0;
   let rated = 0;
   let score = 0;
   for (const entry of Object.values(library)) {
      const { movie, viewing } = entry;
      const progress = completedSeries(entry.progress);
      if (movie.media === 'tv') {
         shows.push(entry);
         if (entry.favorite) favoriteShows++;
      } else {
         movies.push(entry);
         if (entry.favorite) favoriteFilms++;
      }
      if (!viewing && !progress) continue;
      const rating = personalRating(entry);
      if (rating != null) {
         rated++;
         score += rating;
      }
      const metadata = details.get(libraryKey(movie)) ?? movie;
      if (progress) {
         series++;
         const count = episodeCount(metadata, progress);
         if (count !== undefined) counts.set(entry, count);
         if (count !== undefined && metadata.minutes > 0) {
            timedSeries++;
            seriesMinutes += count * metadata.minutes;
         }
      }
      if (!viewing) continue;
      films++;
      const weight = viewingCount(viewing);
      counts.set(entry, weight);
      if (metadata.minutes > 0) minutes += metadata.minutes * weight;
      else missingDuration = true;
      for (const date of [viewing.date, ...viewing.rewatches]) {
         if (!date) continue;
         const year = date.slice(0, 4);
         const counts = activity.get(year) ?? Array.from({ length: 12 }, () => 0);
         counts[Number(date.slice(5, 7)) - 1]++;
         activity.set(year, counts);
      }
   }
   const metrics: Metric[] = [];
   const favorites = favoriteFilms + favoriteShows;
   if (favorites) {
      metrics.push({
         label: 'Favoritas',
         value: favorites.toLocaleString('es-MX'),
         icon: 'favorite',
         note: [
            favoriteFilms && (favoriteFilms === 1 ? '1 película' : `${favoriteFilms} películas`),
            favoriteShows && (favoriteShows === 1 ? '1 serie' : `${favoriteShows} series`),
         ]
            .filter(Boolean)
            .join(' · '),
      });
   }
   if (rated) {
      const average = score / rated;
      metrics.push({
         label: 'Calificación media',
         value: average.toLocaleString('es-MX', { maximumFractionDigits: 1 }),
         note:
            rated === 1
               ? '1 título calificado'
               : `${rated.toLocaleString('es-MX')} títulos calificados`,
         icon: 'score',
         average,
      });
   }
   if (films || series) {
      const duration = durationLabel(minutes);
      metrics.push(
         {
            label: 'Películas vistas',
            value: films.toLocaleString('es-MX'),
            icon: 'film',
            note: duration ? (missingDuration ? `Al menos ${duration}` : duration) : undefined,
         },
         {
            label: 'Series registradas',
            value: series.toLocaleString('es-MX'),
            icon: 'series',
            note: seriesMinutes
               ? `${durationLabel(Math.round(seriesMinutes))} aprox.${timedSeries < series ? ' (parcial)' : ''}`
               : undefined,
         }
      );
   }
   const pinned = highlightsPreference.movieTier.find((id) => {
      const entry = library[id];
      return (
         entry &&
         entry.movie.media !== 'tv' &&
         hasTitlePreview(entry.movie) &&
         (entry.viewing || entry.pending || entry.favorite)
      );
   });
   return {
      films,
      series,
      activity,
      metrics,
      genres: favoriteGenres(movies, pinned),
      banners: [
         ...highlights(movies, counts, pinned),
         ...highlights(
            shows,
            counts,
            highlightsPreference.seriesTier.find((id) => {
               const entry = library[id];
               return (
                  entry?.movie.media === 'tv' &&
                  hasTitlePreview(entry.movie) &&
                  (entry.progress || entry.pending || entry.favorite)
               );
            })
         ),
      ].sort((a, b) => Number(b.favorite) - Number(a.favorite)),
   };
}
