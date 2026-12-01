// Labels of the versions of a movie. Which rows are versions of one title is the worker's answer (DataClient.groupOf).
import { cleanTitle } from '@monktv/source-core';
import { Ext, type SectionView } from '../../contracts';

const EXT_LABEL: Record<number, string> = { [Ext.ts]: 'TS', [Ext.m3u8]: 'HLS', [Ext.mp4]: 'MP4', [Ext.mkv]: 'MKV', [Ext.avi]: 'AVI' };
export const extLabel = (ext: number): string => EXT_LABEL[ext] ?? '';

/** Picker label: the release tags the cleaner removed (4K, FHD, SUB ITA …) plus the container. */
export function versionLabel(section: SectionView, idx: number): string {
  const tags = cleanTitle(section.name(idx)).tags;
  const ext = extLabel(section.ext[idx] ?? 0);
  return [tags.join(' '), ext].filter(Boolean).join(' · ') || section.name(idx);
}
