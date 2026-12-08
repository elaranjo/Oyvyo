import type { AttachmentFile } from "./store";

export interface SourceEvidence {
  version: 1;
  sourceId: string;
  partDigest: string;
  mode: "text" | "visual";
  page?: number;
  partial: boolean;
  question: string;
  quote: string;
  observation: string;
  facts: Array<{ label: string; value: string }>;
}

// A source ID identifies one immutable snapshot, including when filenames coincide.
export function rememberEvidence(file: AttachmentFile, item: SourceEvidence): void {
  if (file.lifetime.signal.aborted || file.info.id !== item.sourceId) return;
  const retained = (file.evidence ?? []).filter(
    (entry) =>
      entry.partDigest !== item.partDigest ||
      entry.mode !== item.mode ||
      entry.page !== item.page ||
      entry.question !== item.question
  );
  retained.push(item);
  let bytes = 0;
  file.evidence = retained
    .reverse()
    .filter((entry) => {
      const size = Buffer.byteLength(JSON.stringify(entry));
      if (bytes + size > 48 * 1024) return false;
      bytes += size;
      return true;
    })
    .slice(0, 32)
    .reverse();
}

export function matchingEvidence(
  file: AttachmentFile,
  mode: SourceEvidence["mode"],
  pages?: number[]
) {
  if (file.lifetime.signal.aborted) return [];
  return (file.evidence ?? []).filter(
    (entry) =>
      entry.version === 1 &&
      entry.sourceId === file.info.id &&
      entry.mode === mode &&
      (!pages || (entry.page !== undefined && pages.includes(entry.page)))
  );
}
