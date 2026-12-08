import { randomUUID } from 'node:crypto';
import { isProtectedAuthUrl } from '../security/protected_auth';
import type { AttachmentScope } from '../attachments/store';
import type { MediaEvidence, ObservedMedia } from '../agents/chat_surface';

interface Entry { scope:AttachmentScope; document:string; source:string; item:ObservedMedia; ref:MediaEvidence }
const accepted:Record<ObservedMedia['kind'],readonly string[]> = {
  image:['image/png','image/jpeg','image/webp','image/gif'],audio:['audio/mpeg','audio/wav','audio/x-wav','audio/ogg','audio/mp4','audio/webm','audio/flac','audio/x-flac','audio/aac','audio/opus'],
  video:['video/webm','video/mp4','video/ogg']
};
const limit = 12 * 1024 * 1024;
function publicUrl(value:string) {
  try {
    const url = new URL(value);
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password && !url.search && !url.hash &&
        !isProtectedAuthUrl(url.href) && !/redacted/i.test(url.href)) return url;
  } catch { /* not a public URL */ }
}

export class ChatMediaRegistry {
  private collections = new WeakMap<object,Map<string,Entry>>();
  observe(scope:AttachmentScope,source:string,document:string,items:ObservedMedia[]):MediaEvidence[] {
    const catalog = this.collections.get(scope.conversation) ?? new Map<string,Entry>();
    this.collections.set(scope.conversation,catalog);
    const origin = publicUrl(source)?.origin;
    const active = new Set<string>();
    const refs:MediaEvidence[] = [];
    for (const item of items) {
      if (!origin || !document || !Object.hasOwn(accepted,item.kind) || publicUrl(item.url)?.origin !== origin ||
          !item.description.trim() || item.description.length > 240) continue;
      if (item.crop && (item.kind !== 'image' || Object.values(item.crop).some(n => !Number.isFinite(n)) ||
          item.crop.x < 0 || item.crop.y < 0 || item.crop.width <= 0 || item.crop.height <= 0 ||
          item.crop.width+item.crop.x > 1 || item.crop.height+item.crop.y > 1)) continue;
      const previous = [...catalog.values()].find(e => e.source === source && e.document === document &&
        e.item.url === item.url && e.item.kind === item.kind && e.item.description === item.description &&
        JSON.stringify(e.item.crop) === JSON.stringify(item.crop));
      if (!previous && catalog.size >= 72) continue;
      const ref = previous?.ref ?? {id:randomUUID(),kind:item.kind,description:item.description,origin,...(item.crop ? {crop:item.crop} : {})};
      catalog.set(ref.id,{scope,source,document,item,ref}); active.add(ref.id); refs.push(ref);
    }
    for (const [id,entry] of catalog) if (entry.source === source && !active.has(id)) catalog.delete(id);
    return refs;
  }
  revoke(conversation:object) { this.collections.delete(conversation); }
  private entry(scope:AttachmentScope,id:string) {
    const entry = this.collections.get(scope.conversation)?.get(id);
    if (entry && entry.scope.profileId === scope.profileId && entry.scope.partition === scope.partition &&
        entry.scope.windowId === scope.windowId && entry.scope.conversationOwnerId === scope.conversationOwnerId) return entry;
  }
  allowed(scope:AttachmentScope,id:string) { return !!this.entry(scope,id); }
  async load(scope:AttachmentScope,id:string,current:()=>boolean,fetcher:typeof fetch) {
    const entry = this.entry(scope,id);
    if (!entry || !current()) return;
    const valid = () => current() && this.entry(scope,id)?.ref === entry.ref;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(),15000);
    try {
      const response = await fetcher(entry.item.url,{credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal:controller.signal});
      const mime = response.headers.get('content-type')?.split(';')[0].toLowerCase() ?? '';
      if (!valid() || !response.ok || response.redirected || (response.url && response.url !== entry.item.url) ||
          !accepted[entry.item.kind].includes(mime) || Number(response.headers.get('content-length')) > limit || !response.body) return;
      const reader = response.body.getReader();
      let size = 0;
      const parts:Uint8Array[] = [];
      for (;;) {
        const {done,value} = await reader.read();
        if (!valid()) return;
        if (done) break;
        size += value.byteLength;
        if (size > limit) return;
        parts.push(value);
      }
      if (size && valid()) return {mime,bytes:Uint8Array.from(Buffer.concat(parts,size))};
    } catch { return; }
    finally {controller.abort(); clearTimeout(timer);}
  }
}
export const chatMedia = new ChatMediaRegistry();
