import { useState } from 'react';
import { View } from 'react-native';

import { useScaledWidth } from '@/src/android-preview';
import {
   dateLabel,
   type Progress,
   progressLabel,
   seriesHistory,
   seriesWatchCount,
   type Viewing,
   viewingCount,
} from '@/src/model';
import { Sheet } from '@/src/sheets';
import { layout as l, posterIconSize, statsBreakpoints, useColors } from '@/src/theme';
import { Icon, RatingValue, T, Tap } from '@/src/ui';

type RecordData = Viewing | Progress;
type HistoryItem = { title: string; detail?: string };

/**
 * Formats a personal viewing total with its estimate indicator.
 * @param record Movie viewing or series progress.
 * @returns A localized count of complete viewings.
 */
function watchTotal(record: RecordData) {
   if (!('rewatches' in record)) return seriesWatchCount(record).toLocaleString('es-MX');
   const count = viewingCount(record).toLocaleString('es-MX');
   return record.undatedRewatches ? `≈ ${count}` : count;
}

/**
 * Builds a newest-first list of recorded views or series checkpoints.
 * @param record Movie viewing or series progress.
 * @returns History entries with unknown dates preserved.
 */
function historyItems(record: RecordData): HistoryItem[] {
   if (!('rewatches' in record)) {
      return seriesHistory(record)
         .map((point) => {
            const count = seriesWatchCount(point);
            const date = point.date ? dateLabel(point.date) : 'Sin fecha';
            return {
               title: progressLabel(point),
               detail: count
                  ? `${date} · ${count.toLocaleString('es-MX')} ${count === 1 ? 'vista completa' : 'vistas completas'}`
                  : date,
            };
         })
         .reverse();
   }
   const items: HistoryItem[] = record.rewatches
      .slice()
      .reverse()
      .map((date, index) => ({
         title: dateLabel(date),
         detail: index === 0 ? 'Última vez' : undefined,
      }));
   items.push({ title: record.date ? dateLabel(record.date) : 'Sin fecha', detail: 'Primera vez' });
   const extra = record.undatedRewatches;
   if (extra) {
      items.push({
         title: 'Sin fecha',
         detail:
            extra === 1 ? '1 vista estimada' : `${extra.toLocaleString('es-MX')} vistas estimadas`,
      });
   }
   return items;
}

/**
 * Lists the dates and milestones of one title.
 * @param props Sheet options.
 * @param props.record Movie viewing or series progress.
 * @param props.close Dismisses the history.
 * @returns A scrollable history sheet.
 */
function HistorySheet({ record, close }: { record: RecordData; close: () => void }) {
   const c = useColors();
   const items = historyItems(record);
   const series = !('rewatches' in record);
   return (
      <Sheet title="Historial de vistas" close={close}>
         <View style={l.group}>
            {series && (
               <T kind="label" color={c.muted}>
                  Avances registrados
               </T>
            )}
            <View>
               {items.map(({ title, detail }, index) => {
                  const last = index === items.length - 1;
                  return (
                     <View key={index} style={l.historyEvent}>
                        <View style={l.historyRail} aria-hidden>
                           <View
                              style={[
                                 l.historyDot,
                                 { backgroundColor: index === 0 ? c.accent : c.faint },
                              ]}
                           />
                           {!last && <View style={[l.historyLine, { backgroundColor: c.line }]} />}
                        </View>
                        <View style={[l.fill, l.coverTitle, !last && l.historySpacing]}>
                           <T kind="item">{title}</T>
                           {detail && (
                              <T kind="label" color={c.muted}>
                                 {detail}
                              </T>
                           )}
                        </View>
                     </View>
                  );
               })}
            </View>
         </View>
      </Sheet>
   );
}

/**
 * Summarizes a title's viewing activity and opens its full history.
 * @param props Summary options.
 * @param props.record Saved movie viewing or series progress.
 * @returns Viewing metrics and a history action.
 */
export function WatchHistory({ record }: { record: RecordData }) {
   const [open, setOpen] = useState(false);
   const c = useColors();
   const compact = useScaledWidth() < statsBreakpoints.metrics;
   const metric = compact ? [l.between, l.wrap] : l.historyMetric;
   const movie = 'rewatches' in record;
   const last = movie ? (record.rewatches.at(-1) ?? record.date) : null;
   const activity = movie
      ? last
         ? dateLabel(last)
         : 'Sin fecha'
      : record.completed
        ? 'Completada'
        : `T${record.season} · C${record.episode}`;
   const activityLabel = movie
      ? record.undatedRewatches
         ? 'Última fecha'
         : 'Última vista'
      : 'Mi avance';
   const divider = !compact && <View style={[l.historyDivider, { backgroundColor: c.line }]} />;
   return (
      <View style={[l.historyPanel, { backgroundColor: c.surface }]}>
         <View style={compact ? l.historyStack : l.historyMetrics}>
            <View style={metric}>
               <T kind="small" color={c.muted} style={l.centerText}>
                  {movie ? 'Vistas' : 'Vistas completas'}
               </T>
               <T kind="item" style={l.centerText}>
                  {watchTotal(record)}
               </T>
            </View>
            {divider}
            <View style={metric}>
               <T kind="small" color={c.muted} style={l.centerText}>
                  {activityLabel}
               </T>
               <T
                  kind="item"
                  style={l.centerText}
                  accessibilityLabel={movie ? undefined : progressLabel(record)}
               >
                  {activity}
               </T>
            </View>
            {record.rating !== null && (
               <>
                  {divider}
                  <View style={metric}>
                     <T kind="small" color={c.muted} style={l.centerText}>
                        Mi calificación
                     </T>
                     <View style={[l.row, l.genreDetail]}>
                        <Icon name="personal" size={posterIconSize} color={c.accent} />
                        <RatingValue score={record.rating} prominent />
                     </View>
                  </View>
               </>
            )}
         </View>
         <View style={[l.recordRule, { backgroundColor: c.line }]} />
         <Tap style={[l.row, l.historyAction]} onPress={() => setOpen(true)}>
            <Icon name="calendar" size={posterIconSize} color={c.accent} />
            <T kind="label" color={c.accent} style={l.fill}>
               Historial de vistas
            </T>
            <Icon name="more" color={c.muted} />
         </Tap>
         {open && <HistorySheet record={record} close={() => setOpen(false)} />}
      </View>
   );
}
