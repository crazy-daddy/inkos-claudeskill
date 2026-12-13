/**
 * Narrow an outline's sections to the volume the chapter belongs to.
 *
 * A volume heading is "Volume N…"/"Vol. N…" or "第N卷…"; a volume runs until
 * the next volume heading. A section heading with a range such as
 * "Chapters 11–22" or "第11–22章" covers those chapters, and "Chapter 5" or
 * "第5章" covers that one chapter; the label is read at the heading start and
 * later numbers ("Chapter 5 · Days 3–7") are ignored. A heading with no such
 * label falls back to the first "N–M" range anywhere in it. The current volume is the one with
 * a section covering the chapter. Without volume headings, or when no volume
 * covers the chapter, every section is kept.
 */
const VOLUME_HEADING = [/^(?:volume|vol\.)\s*\d+/i, /^第\s*[0-9零一二三四五六七八九十百]+\s*卷/];
const CHAPTER_RANGE = /(\d+)\s*[–—-]\s*(\d+)/;

function isVolumeHeading(heading: string): boolean {
  return VOLUME_HEADING.some((pattern) => pattern.test(heading));
}

const CHAPTER_LABELS = [
  /^chapters?\s+(\d+)(?:\s*[–—-]\s*(\d+))?/i,
  /^第\s*(\d+)(?:\s*[–—-]\s*(\d+))?\s*章/,
];

function chapterLabel(heading: string): { first: number; last: number } | undefined {
  for (const pattern of CHAPTER_LABELS) {
    const match = pattern.exec(heading);
    if (match) return { first: Number(match[1]), last: Number(match[2] ?? match[1]) };
  }
  return undefined;
}

function coversChapter(heading: string, chapter: number): boolean {
  const label = chapterLabel(heading);
  if (label) return label.first <= chapter && chapter <= label.last;
  const range = CHAPTER_RANGE.exec(heading);
  return range !== null && Number(range[1]) <= chapter && chapter <= Number(range[2]);
}

export function currentVolumeSections<T extends { readonly heading: string }>(
  sections: ReadonlyArray<T>,
  chapter: number,
): T[] {
  const starts = sections.flatMap((section, index) => isVolumeHeading(section.heading) ? [index] : []);
  if (starts.length === 0) return [...sections];
  const volumes = starts.map((start, i) => sections.slice(start, starts[i + 1] ?? sections.length));
  const current = volumes.find((volume) => volume.some((section) => coversChapter(section.heading, chapter)));
  if (!current) return [...sections];
  return [...sections.slice(0, starts[0]), ...current];
}
