import type { Film, Library } from '@/src/model';
import { accountMovieActivity, movieRecommendations } from '@/src/tmdb';

type AccountActivity = Awaited<ReturnType<typeof accountMovieActivity>>;
const minimumRating = 8;
const sourceLimit = 5;

/**
 * Chooses favorites and strong ratings that can seed recommendations.
 * @param library Local movie records.
 * @param account Recent activity from the linked account, if available.
 * @returns Up to five distinct movies with their recommendation weights.
 */
function sourceMovies(library: Library, account: AccountActivity) {
   const ratings = new Map(account?.rated.map(({ id, rating }) => [id, rating]));
   const favorites = new Set(account?.favorites.map(({ id }) => id));
   for (const entry of Object.values(library).sort((a, b) => b.updated - a.updated)) {
      if (entry.movie.media === 'tv') continue;
      if (entry.favorite) favorites.add(entry.movie.id);
      if (entry.viewing?.rating != null) ratings.set(entry.movie.id, entry.viewing.rating);
   }

   return [...new Set([...favorites, ...ratings.keys()])]
      .flatMap((id) => {
         const favorite = favorites.has(id);
         const rating = ratings.get(id) ?? 0;
         if (!favorite && rating < minimumRating) return [];
         return [{ id, weight: (favorite ? 2 : 1) + rating / 10 }];
      })
      .sort((a, b) => b.weight - a.weight)
      .slice(0, sourceLimit);
}

/**
 * Ranks movie suggestions using both Peliss and the linked TMDB account.
 * @param key Catalog credential.
 * @param library Local movie records.
 * @param syncEnabled Whether to include the linked account's activity.
 * @param signal Cancels requests when discovery is no longer visible.
 * @returns Suggested movies and the IDs already rated on TMDB.
 */
export async function recommendationsFor(
   key: string,
   library: Library,
   syncEnabled: boolean,
   signal: AbortSignal
) {
   const account = syncEnabled ? await accountMovieActivity(key, signal).catch(() => null) : null;
   const ratedIds = new Set(account?.rated.map(({ id }) => id));
   const excluded = new Set([
      ...ratedIds,
      ...(account?.favorites.map(({ id }) => id) ?? []),
      ...Object.values(library)
         .filter((entry) => entry.movie.media !== 'tv' && (entry.viewing || entry.favorite))
         .map(({ movie }) => movie.id),
   ]);
   const sources = sourceMovies(library, account);
   const available = await Promise.allSettled(
      sources.map(async ({ id, weight }) => ({
         weight,
         movies: await movieRecommendations(key, id, signal),
      }))
   );
   const ranked = new Map<number, { movie: Film; matches: number; weight: number }>();
   for (const result of available) {
      if (result.status !== 'fulfilled') continue;
      const { movies, weight } = result.value;
      const seen = new Set<number>();
      for (const [index, movie] of movies.entries()) {
         if (excluded.has(movie.id) || seen.has(movie.id)) continue;
         seen.add(movie.id);
         const current = ranked.get(movie.id) ?? { movie, matches: 0, weight: 0 };
         current.matches++;
         current.weight += weight / (1 + index / 5);
         ranked.set(movie.id, current);
      }
   }
   const movies = [...ranked.values()]
      .sort((a, b) => b.matches - a.matches || b.weight - a.weight)
      .map(({ movie }) => movie);
   return { ratedIds, movies };
}
