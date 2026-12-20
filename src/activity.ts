import { type Film, type Library, libraryKey, type Progress, progressLabel } from '@/src/model';

type Highlight = { movie: Film; label: string; note?: string };
type Metric = {
   label: string;
   value: string;
   icon: 'genre' | 'series' | 'score';
   detail?: string;
   note?: string;
};

/**
 * Formats the number of distinct titles associated with a genre.
 * @param count Number of titles with viewing activity.
 * @returns The localized title count.
 */
function titleCount(count: number) {
   return count === 1 ? '1 título visto' : `${count.toLocaleString('es-MX')} títulos vistos`;
}

/**
 * Counts episodes through a saved position when all earlier season lengths are known.
 * @param movie Series metadata.
 * @param progress Last watched episode.
 * @returns The episode count or undefined for incomplete season data.
 */
function episodeCount(movie: Film, progress: Progress) {
   const earlier = movie.seasons?.filter((item) => item.number < progress.season) ?? [];
   if (earlier.length !== progress.season - 1) return undefined;
   return earlier.reduce((total, item) => total + item.episodes, progress.episode);
}

/**
 * Chooses a favorite and a leading title for one format.
 * @param favorites Starred titles of this format.
 * @param counts Watch or episode counts by title.
 * @param series Whether the counts represent episodes.
 * @param seed Random fraction shared for the current profile visit.
 * @returns Distinct highlights with combined captions for a favorite in first place.
 */
function highlights(favorites: Film[], counts: Map<Film, number>, series: boolean, seed: number) {
   const cards: Highlight[] = [];
   const favorite = favorites[Math.floor(seed * favorites.length)];
   const format = series ? 'Serie' : 'Película';
   if (favorite) cards.push({ movie: favorite, label: format + ' favorita' });
   let peak = 0;
   let leaders: Film[] = [];
   for (const [movie, count] of counts) {
      if (count > peak) {
         peak = count;
         leaders = [movie];
      } else if (count === peak) leaders.push(movie);
   }
   const leader = leaders[Math.floor(seed * leaders.length)];
   if (!leader) return cards;
   const note = series
      ? peak === 1
         ? '1 capítulo'
         : `${peak} capítulos`
      : peak === 1
        ? '1 vista'
        : `${peak} vistas`;
   if (leader === favorite) cards[0].note = counts.size > 1 ? 'Más vista · ' + note : note;
   else cards.push({ movie: leader, label: format + ' más vista', note });
   return cards;
}

/**
 * Summarizes viewing activity without assigning dates to series.
 * @param library Local movie and series records.
 * @param seed Random fraction used to pick favorites and break ties.
 * @param details Catalog metadata for records with missing durations.
 * @returns Profile widgets, title counts and monthly movie activity.
 */
export function summarize(library: Library, seed: number, details: ReadonlyMap<string, Film>) {
   const activity = new Map<string, number[]>();
   const genres = new Map<string, { weight: number; titles: number }>();
   const films = new Map<Film, number>();
   const shows = new Map<Film, number>();
   const favoriteFilms: Film[] = [];
   const favoriteShows: Film[] = [];
   let latestSeries: { movie: Film; progress: Progress } | undefined;
   let series = 0;
   let views = 0;
   let episodes = 0;
   let minutes = 0;
   let missingDuration = false;
   let seriesMinutes = 0;
   let missingSeriesDuration = false;
   let rated = 0;
   let score = 0;
   let undated = 0;
   for (const { movie, favorite, viewing, progress } of Object.values(library)) {
      if (favorite) (movie.media === 'tv' ? favoriteShows : favoriteFilms).push(movie);
      if (!viewing && !progress) continue;
      const rating = viewing?.rating ?? progress?.rating;
      if (rating != null) {
         rated++;
         score += rating;
      }
      const metadata = details.get(libraryKey(movie)) ?? movie;
      const weight = 1 + (viewing?.rewatches.length ?? 0);
      for (const genre of new Set(movie.genres ?? [movie.genre])) {
         if (genre && genre !== 'Cine' && genre !== 'Serie') {
            const current = genres.get(genre) ?? { weight: 0, titles: 0 };
            genres.set(genre, { weight: current.weight + weight, titles: current.titles + 1 });
         }
      }
      if (progress) {
         series++;
         if (!latestSeries || latestSeries.progress.saved < progress.saved)
            latestSeries = { movie, progress };
         const count = episodeCount(metadata, progress);
         if (count !== undefined) {
            episodes += count;
            shows.set(movie, count);
         }
         if (count !== undefined && metadata.minutes > 0) seriesMinutes += count * metadata.minutes;
         else missingSeriesDuration = true;
      }
      if (!viewing) continue;
      films.set(movie, weight);
      views += weight;
      if (metadata.minutes > 0) minutes += metadata.minutes * weight;
      else missingDuration = true;
      for (const date of [viewing.date, ...viewing.rewatches]) {
         if (!date) {
            undated++;
            continue;
         }
         const year = date.slice(0, 4);
         const counts = activity.get(year) ?? Array.from({ length: 12 }, () => 0);
         counts[Number(date.slice(5, 7)) - 1]++;
         activity.set(year, counts);
      }
   }
   const metrics: Metric[] = [];
   const [topGenre, secondGenre] = [...genres].sort(
      ([first, a], [second, b]) => b.weight - a.weight || first.localeCompare(second, 'es-MX')
   );
   if (rated)
      metrics.push({
         label: 'Calificación media',
         value: (score / rated).toLocaleString('es-MX', { maximumFractionDigits: 1 }) + ' / 10',
         icon: 'score',
      });
   if (episodes)
      metrics.push({
         label: 'Capítulos vistos',
         value: (shows.size < series ? 'Al menos ' : '') + episodes.toLocaleString('es-MX'),
         icon: 'series',
      });
   if (topGenre)
      metrics.push({
         label: 'Género más visto',
         value: topGenre[0],
         icon: 'genre',
         detail: titleCount(topGenre[1].titles),
         note: secondGenre
            ? `2.º · ${secondGenre[0]} · ${titleCount(secondGenre[1].titles)}`
            : undefined,
      });
   const seriesCards = highlights(favoriteShows, shows, true, seed);
   if (latestSeries && !seriesCards.length) {
      seriesCards.push({
         movie: latestSeries.movie,
         label: 'Última serie',
         note: progressLabel(latestSeries.progress, true),
      });
   }
   return {
      films: films.size,
      series,
      views,
      undated,
      activity,
      minutes,
      missingDuration,
      seriesMinutes: Math.round(seriesMinutes),
      missingSeriesDuration,
      metrics,
      banners: [...highlights(favoriteFilms, films, false, seed), ...seriesCards],
   };
}
