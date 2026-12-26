import { useState } from 'react';
import { View } from 'react-native';

import { useScaledWidth } from '@/src/android-preview';
import {
   dateLabel,
   firstViewingStatus,
   type Progress,
   seriesViewings,
   type Viewing,
   viewingCount,
} from '@/src/model';
import { ratingExpression, RatingFace } from '@/src/rating-face';
import { Sheet } from '@/src/sheets';
import { layout as l, posterIconSize, ratingFace, statsBreakpoints, useColors } from '@/src/theme';
import { Icon, RatingValue, T, Tap } from '@/src/ui';

type RecordData = Viewing | Progress;

/**
 * Lists the dates and milestones of one title, including the first dated entry in older records.
 * @param props Sheet options.
 * @param props.record Movie viewing or series progress.
 * @param props.close Dismisses the history.
 * @returns A scrollable history sheet.
 */
function HistorySheet({ record, close }: { record: RecordData; close: () => void }) {
   const c = useColors();
   const series = !('rewatches' in record);
   const dates = series ? seriesViewings(record) : record;
   const { date, rewatches } = dates;
   const firstViewing = firstViewingStatus(dates);
   const items = [date, ...rewatches].reverse();
   const earliestLabel =
      firstViewing === true ? 'Primera vez' : firstViewing === false ? 'Repetición' : undefined;
   return (
      <Sheet title="Historial de vistas" close={close} compact>
         <View style={l.group}>
            {series && (
               <T kind="label" color={c.muted}>
                  Vistas completas
               </T>
            )}
            <View>
               {items.map((day, index) => {
                  const last = index === items.length - 1;
                  const detail = last ? earliestLabel : index === 0 ? 'Última vez' : undefined;
                  return (
                     <View key={index} style={l.historyEvent}>
                        <View style={l.historyRail} aria-hidden>
                           {series ? (
                              <Icon name="check" size={posterIconSize} color={c.success} />
                           ) : (
                              <View
                                 style={[
                                    l.historyDot,
                                    { backgroundColor: index === 0 ? c.accent : c.faint },
                                 ]}
                              />
                           )}
                           {!last && <View style={[l.historyLine, { backgroundColor: c.line }]} />}
                        </View>
                        <View style={[l.fill, l.coverTitle, !last && l.historySpacing]}>
                           <T kind="item" color={series ? c.success : c.text}>
                              {dateLabel(day)}
                           </T>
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
   const dates = movie ? record : seriesViewings(record);
   const last = dates.rewatches.at(-1) ?? dates.date;
   const divider = !compact && <View style={[l.historyDivider, { backgroundColor: c.line }]} />;
   return (
      <View>
         <View style={compact ? l.historyStack : l.historyMetrics}>
            <View style={metric}>
               <T kind="small" color={c.muted} style={l.centerText}>
                  {movie ? 'Vistas' : 'Vistas completas'}
               </T>
               <View style={!compact && l.historyMetricValue}>
                  <T kind="item" style={l.centerText}>
                     {viewingCount(dates).toLocaleString('es-MX')}
                  </T>
               </View>
            </View>
            {divider}
            <View style={metric}>
               <T kind="small" color={c.muted} style={l.centerText}>
                  Última vista
               </T>
               <View style={!compact && l.historyMetricValue}>
                  <T kind="item" style={l.centerText}>
                     {dateLabel(last)}
                  </T>
               </View>
            </View>
            {record.rating !== null && (
               <>
                  {divider}
                  <View style={metric}>
                     <T kind="small" color={c.muted} style={l.centerText}>
                        Mi calificación
                     </T>
                     <View style={[l.row, l.genreDetail]}>
                        <RatingFace
                           frame={ratingExpression(record.rating).frame}
                           size={ratingFace.summary}
                        />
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
