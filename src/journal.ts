import { z } from 'zod';

import {
   cleanRewatches,
   type Film,
   interactionSchema,
   type Library,
   librarySchema,
   savedCollectionsSchema,
} from '@/src/model';

export const journalSchema = z.object({
   library: librarySchema,
   savedCollections: savedCollectionsSchema.refine(
      (groups) => new Set(groups.map((group) => group.id)).size === groups.length
   ),
   movieTier: z.array(z.string().regex(/^\d+$/)),
   seriesTier: z.array(z.string().regex(/^tv:\d+$/)),
   picks: z.record(z.string().regex(/^\d+$/), z.string().regex(/^\d+$/)),
});
export type JournalData = z.infer<typeof journalSchema>;
const itemKey = z
   .string()
   .regex(/^(title:(tv:)?\d+|collection:\d+|pick:\d+|movieTier|seriesTier)$/);
const revision = z.number().int().nonnegative();
export const replicaSchema = z.object({
   data: journalSchema,
   revision,
   pending: z.array(itemKey),
   syncedAt: z.number().optional(),
   guestImported: z.literal(true).optional(),
});
export type Replica = z.infer<typeof replicaSchema>;
export const exchangeSchema = z.object({
   revision,
   accepted: z.boolean(),
   changes: z.record(itemKey, z.unknown()),
});
export type Exchange = z.infer<typeof exchangeSchema>;
export type Resolution = 'local' | 'remote';
export type Edit = (data: JournalData) => JournalData;

/**
 * Creates a separate empty journal. Takes no inputs.
 * @returns An unsynchronized replica.
 */
export function emptyReplica(): Replica {
   return {
      data: { library: {}, savedCollections: [], movieTier: [], seriesTier: [], picks: {} },
      revision: 0,
      pending: [],
   };
}

/**
 * Indexes journal objects by stable keys.
 * @param data Current account data.
 * @param comparison Optional library whose unchanged entries can be omitted.
 * @returns Independently synchronized records.
 */
function records(data: JournalData, comparison?: Library) {
   const items = new Map<string, unknown>();
   if (data.library !== comparison) {
      for (const id of Object.keys(data.library)) {
         const entry = data.library[id];
         if (entry !== comparison?.[id]) items.set('title:' + id, interactionSchema.parse(entry));
      }
   }
   for (const group of data.savedCollections) items.set('collection:' + group.id, true);
   for (const [id, value] of Object.entries(data.picks)) items.set('pick:' + id, value);
   if (data.movieTier.length) items.set('movieTier', data.movieTier);
   if (data.seriesTier.length) items.set('seriesTier', data.seriesTier);
   return items;
}

/**
 * Compares normalized records, including missing values.
 * @param left Earlier record.
 * @param right Latest record.
 * @returns Whether the values agree.
 */
function equal(left: unknown, right: unknown) {
   return left === right || JSON.stringify(left) === JSON.stringify(right);
}

/**
 * Applies a local edit and tracks changed records in the same transaction.
 * @param current Previous replica.
 * @param edit Computes the next journal.
 * @param linked Whether to queue changes for upload.
 * @returns A replica ready for durable storage.
 */
export function editReplica(current: Replica, edit: Edit, linked: boolean): Replica {
   const data = edit(current.data);
   if (data === current.data) return current;
   if (!linked) return { ...current, data };
   const before = records(current.data, data.library);
   const after = records(data, current.data.library);
   const pending = new Set(current.pending);
   for (const key of new Set([...before.keys(), ...after.keys()])) {
      if (!equal(before.get(key), after.get(key))) pending.add(key);
   }
   return { ...current, data, pending: [...pending] };
}

/**
 * Removes estimates and marks the affected titles for the next upload.
 * @param data Local journal or incoming changes.
 * @param pending Upload queue for linked accounts.
 * @returns The original data when the history is already clean.
 */
function cleanJournal(data: JournalData, pending?: Set<string>): JournalData {
   const library = cleanRewatches(data.library);
   if (library === data.library) return data;
   if (pending) {
      for (const [id, entry] of Object.entries(library))
         if (entry !== data.library[id]) pending.add('title:' + id);
   }
   return { ...data, library };
}

/**
 * Discards legacy repeat estimates and queues corrected titles for linked accounts.
 * @param current Replica read from storage or received from sync.
 * @param linked Whether the journal belongs to a linked account.
 * @returns The original replica when no records changed.
 */
export function cleanReplica(current: Replica, linked: boolean): Replica {
   const pending = new Set(current.pending);
   const data = cleanJournal(current.data, linked ? pending : undefined);
   return data === current.data ? current : { ...current, data, pending: [...pending] };
}

/**
 * Builds an incremental upload including explicit deletions.
 * @param replica Last durable state.
 * @returns Pending values keyed by record id.
 */
export function uploadBatch(replica: Replica) {
   if (!replica.pending.length) return {};
   const items = records(replica.data);
   return Object.fromEntries(replica.pending.map((key) => [key, items.get(key) ?? null]));
}

/**
 * Creates a local title placeholder for a newly synchronized identifier.
 * @param key Namespaced library identifier.
 * @returns A title that can be enriched by TMDB.
 */
function titleReference(key: string): Film {
   const series = key.startsWith('tv:');
   const id = Number(series ? key.slice(3) : key);
   return {
      id,
      media: series ? 'tv' : undefined,
      catalogPending: true,
      title: series ? 'Serie #' + id : 'Película #' + id,
      year: '',
      genre: series ? 'Serie' : 'Cine',
      score: 0,
      minutes: 0,
      synopsis: '',
      director: '',
      cast: '',
   };
}

/**
 * Restores and validates a set of records received from the server.
 * @param items Merged local and remote values.
 * @param local Metadata already on the device.
 * @returns The normalized journal.
 */
function unpack(items: Map<string, unknown>, local: JournalData) {
   const library: Record<string, unknown> = {};
   const picks: Record<string, unknown> = {};
   const savedCollections: unknown[] = [];
   const collections = new Map(local.savedCollections.map((group) => [group.id, group]));
   for (const [key, value] of items) {
      if (key.startsWith('title:')) {
         const id = key.slice(6);
         library[id] = {
            ...interactionSchema.parse(value),
            movie: local.library[id]?.movie ?? titleReference(id),
         };
      }
      if (key.startsWith('pick:')) picks[key.slice(5)] = value;
      if (key.startsWith('collection:')) {
         const id = Number(key.slice(11));
         // Older servers can still return a complete collection record.
         if (
            value !== true &&
            (!value || typeof value !== 'object' || !('id' in value) || value.id !== id)
         )
            throw new Error('Invalid collection');
         savedCollections.push(
            collections.get(id) ?? {
               id,
               name: 'Colección #' + id,
               movies: [],
               catalogPending: true,
            }
         );
      }
   }
   return journalSchema.parse({
      library,
      picks,
      savedCollections,
      movieTier: items.get('movieTier') ?? [],
      seriesTier: items.get('seriesTier') ?? [],
   });
}

export class Conflict extends Error {
   /**
    * Identifies simultaneous edits to the same records.
    * @param keys Conflicting record identifiers.
    * @param revision Server version requiring confirmation.
    * @returns A conflict carrying the affected revision.
    */
   constructor(
      readonly keys: string[],
      readonly revision: number
   ) {
      super('Concurrent changes');
   }
}

/**
 * Acknowledges only sent values or merges remote deltas without losing in-flight edits.
 * @param current Latest durable state.
 * @param sent State at dispatch.
 * @param reply Validated server response.
 * @param resolution Optional choice for simultaneous edits.
 * @returns The next durable replica.
 */
export function reconcile(
   current: Replica,
   sent: Replica,
   reply: Exchange,
   resolution?: Resolution
): Replica {
   if (current.revision !== sent.revision || reply.revision < sent.revision)
      throw new Error('Stale revision');
   if (reply.accepted && !sent.pending.length && current.syncedAt) return current;
   const pending = new Set(current.pending);
   const items = records(current.data);
   let data = current.data;
   if (reply.accepted) {
      const outgoing = records(sent.data);
      for (const key of sent.pending)
         if (equal(outgoing.get(key), items.get(key))) pending.delete(key);
   } else {
      const remote = new Map(Object.entries(reply.changes));
      const incoming = unpack(
         new Map([...remote].filter(([, value]) => value !== null)),
         current.data
      );
      const corrections = new Set<string>();
      const normalized = records(cleanJournal(incoming, corrections));
      const conflicts: string[] = [];
      for (const key of remote.keys()) {
         const value = normalized.get(key);
         if (pending.has(key) && !equal(items.get(key), value)) {
            conflicts.push(key);
            if (resolution !== 'remote') continue;
         }
         if (corrections.has(key)) pending.add(key);
         else pending.delete(key);
         if (value === undefined) items.delete(key);
         else items.set(key, value);
      }
      if (conflicts.length && !resolution) throw new Conflict(conflicts, reply.revision);
      data = unpack(items, current.data);
   }
   return {
      ...current,
      data,
      revision: reply.revision,
      pending: [...pending],
      syncedAt: Date.now(),
   };
}
