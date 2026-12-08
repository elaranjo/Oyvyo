import { prepareAttachmentPng, readAttachmentPdf } from '../core/agent_pdf';
import type {
  AttachmentCapability,
  AttachmentMode,
  AttachmentPart,
  AttachmentDestination
} from './contracts';
import { providerModelFingerprint } from '../core/rust_sidecar_client';
import type { AttachmentFile } from './store';
import { attachmentLimits, AttachmentError } from './limits';

export type ReadingNeed = 'text' | 'visual';
export type AttachmentRoute = {
  mode: Exclude<AttachmentMode, 'native_pdf'>;
  capability: AttachmentCapability;
  parts: AsyncIterable<AttachmentPart>;
};

function* splitText(text: string): Iterable<string> {
  let chunk = '';
  let bytes = 0;
  for (const char of text) {
    const size = Buffer.byteLength(char);
    if (bytes + size > 12 * 1024) {
      yield chunk;
      bytes = 0;
      chunk = '';
    }
    chunk += char;
    bytes += size;
  }
  if (chunk.trim()) yield chunk;
}

export interface AttachmentCoverage {
  partial: boolean;
  truncated?: boolean;
  textlessPages?: number[];
  availablePages?: number;
  totalPages?: number;
}

export async function routeAttachment(
  file: AttachmentFile,
  need: ReadingNeed,
  capabilities: AttachmentCapability[],
  options: { destination: AttachmentDestination; pages?: number[]; question?: string; incremental?: boolean; signal: AbortSignal }
): Promise<AttachmentRoute & { coverage: AttachmentCoverage }> {
  const signal = AbortSignal.any([file.lifetime.signal, options.signal]);
  signal.throwIfAborted();
  const { id: source_id, kind } = file.info;
  const mode = kind === 'pdf' ? need : kind === 'text' ? 'text' : 'visual';
  if (kind === 'text' && need === 'visual') throw new AttachmentError('VISUAL_SOURCE_UNAVAILABLE');
  const dest = options.destination;
  const fingerprint = providerModelFingerprint(dest.provider, dest.model, dest.endpoint);
  const capability = capabilities.find(
    (cap) =>
      cap.mode === mode &&
      cap.state === 'verified' &&
      cap.fingerprint === fingerprint &&
      cap.profile_id === dest.profile_id &&
      cap.revision === dest.revision &&
      cap.proof_id &&
      cap.expires_at_ms > Date.now()
  );
  if (!capability)
    throw new AttachmentError(mode === 'text' ? 'TEXT_CAPABILITY_REQUIRED' : 'VISUAL_CAPABILITY_REQUIRED');

  const coverage: AttachmentCoverage = { partial: false };
  function selectPassages(passages: Array<{ text: string; page?: number }>) {
    const limit = attachmentLimits.partsPerTurnPerFile;
    if (options.incremental && options.question && passages.length > 1) {
      const words = new Set(options.question.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);
      const ranked = passages.map(passage => {
        const tokens = new Set(passage.text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu));
        return {passage, score:[...words].reduce((n, word) => n + Number(tokens.has(word)),0)};
      });
      const best = ranked.reduce((max, entry) => Math.max(max, entry.score), 0);
      const relevant = ranked.filter(entry => entry.score === best && best > 0).slice(0,limit);
      if (relevant.length && relevant.length < passages.length) {
        coverage.partial = coverage.truncated = true;
        return relevant.map(entry=>entry.passage);
      }
    }
    if (passages.length <= limit || !options.question) return passages;
    coverage.partial = coverage.truncated = true;
    const terms = [...new Set(options.question.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])].slice(0, 64);
    return passages
      .map((passage, index) => {
        const lower = passage.text.toLowerCase();
        return { passage, index, score: terms.reduce((sum, term) => sum + Number(lower.includes(term)), 0) };
      })
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .slice(0, limit)
      .sort((a, b) => a.index - b.index)
      .map((item) => item.passage);
  }

  async function* parts(): AsyncGenerator<AttachmentPart> {
    signal.throwIfAborted();
    if (kind === 'text') {
      const decoded = new TextDecoder().decode(file.data);
      const passages = Array.from(splitText(decoded)).flatMap(chunk => {
        const sections = options.incremental ? chunk.split(/\r?\n+/u, 65) : [chunk];
        return (sections.length <= 64 ? sections : [chunk]).filter(text => text.trim()).map(text => ({text}));
      });
      for (const passage of selectPassages(passages)) {
        signal.throwIfAborted();
        yield { source_id, ...passage };
      }
    } else if (kind === 'pdf') {
      const selected = options.pages;
      const result = await readAttachmentPdf(file.data, { pages: selected }, signal);
      signal.throwIfAborted();
      if (result.status !== 'read') throw new AttachmentError('PDF_' + result.status.toUpperCase());
      coverage.totalPages = result.pageCount;
      coverage.availablePages = result.pages.length;
      coverage.partial = result.partial;
      coverage.truncated =
        result.pages.some((page) => page.partial) ||
        result.pages.length < (selected?.length ?? result.pageCount);
      if (mode === 'text') {
        const passages = result.pages.flatMap((page) =>
          Array.from(splitText(page.text), (text) => ({ text, page: page.number }))
        );
        if (!passages.length) throw new AttachmentError('PDF_REQUIRES_VISUAL_READING');
        const textless = result.pages.filter((page) => !page.text.trim()).map((page) => page.number);
        if (textless.length) {
          coverage.partial = true;
          coverage.textlessPages = textless;
        }
        for (const passage of selectPassages(passages)) {
          signal.throwIfAborted();
          yield { source_id, ...passage };
        }
      } else {
        const pages = options.question
          ? result.pages.slice(0, attachmentLimits.partsPerTurnPerFile)
          : result.pages;
        if (pages.length < result.pages.length) coverage.partial = coverage.truncated = true;
        for (const page of pages) {
          const visual = await readAttachmentPdf(file.data, { pages: [page.number], render: true }, signal);
          signal.throwIfAborted();
          const png = visual.status === 'read' ? visual.pages[0]?.png : undefined;
          if (!png || png.length > 4 * 1024 * 1024) throw new AttachmentError('PAGE_IMAGE_UNAVAILABLE');
          yield { source_id, page: page.number, png };
        }
      }
    } else {
      const png = await prepareAttachmentPng(file.data, kind, signal);
      signal.throwIfAborted();
      if (!png) throw new AttachmentError('IMAGE_WIRE_LIMIT');
      yield { source_id, png };
    }
  }
  return { mode, capability, parts: parts(), coverage };
}
