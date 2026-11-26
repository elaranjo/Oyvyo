import { describe, expect, it } from 'vitest';
import { agentPageSourceAllowed,agentClipboardUrlAllowed,agentShareUrlAllowed, agentPdfSourceAllowed, isSensitiveAgentField, redactAgentText, redactAgentUrl, sanitizeAgentMarks, sanitizeAgentObservation, interactionContextMatches } from '../security/agent_context_privacy';

const completeInspection=(text:string)=>({mutationEpoch:0,sourceTextUnits:text.length,inaccessibleFrames:0,shadowRoots:0,possibleVirtualization:false,documentId:'a'.repeat(32),documentRoots:['a'.repeat(32)]});
const exportInspection=(markup='<html><body>Public receipt</body></html>',metadata:any[]=[])=>({schemaVersion:1,documentId:'a'.repeat(32),mutationEpoch:0,markup,sourceUtf16Units:markup.length,metadata,metadataComplete:true,stylesText:'',stylesComplete:true});
const page = (value = 'orchid-lantern-sensitive-value') => ({ url: 'https://example.test/path', title: 'Account',
  text: `Account token: ${value}`, fields: [{ id: 'apiToken', name: 'API token', type: 'text', value, autocomplete: value, role: value }],
  width: 1000, height: 800, scrollY: 0, scrollHeight: 800 });

describe('query occurrence privacy',()=>{
 const secret='opaque_private_4931';
 it.each([['public',secret],['public','other',secret],[secret,'public'],['public',secret,'other',secret]].map(values=>[values]))('checks every duplicate occurrence %j',values=>{
  const url=new URL('https://example.test/');for(const value of values)url.searchParams.append('q',value);
  const safe=redactAgentUrl(url.href,[secret]);expect(safe).not.toContain(secret);
  expect(new URL(safe).searchParams.getAll('q')).toEqual(values.map(v=>v===secret?'[redacted]':v));
 });
 it('preserves the exact public URL when duplicate parameters need no redaction',()=>{
  const raw='https://example.test/?q=first%20public&q=second&empty=&q=';expect(redactAgentUrl(raw,[secret])).toBe(raw);
 });
 it('redacts a known private value used as a parameter name without dropping public duplicates',()=>{
  const safe=redactAgentUrl('https://example.test/?q=public&'+secret+'=public&q=other',[secret]);
  expect(safe).not.toContain(secret);expect([...new URL(safe).searchParams]).toEqual([['q','public'],['[redacted]','public'],['q','other']]);
 });
 it('keeps duplicate credential parameters redacted independently',()=>{
  expect(new URL(redactAgentUrl('https://example.test/?token=first&token=second&q=public')).searchParams.getAll('token')).toEqual(['[redacted]','[redacted]']);
 });
 it('blocks copying a private URL even when the first duplicate is public',()=>{
  const sanitized=sanitizeAgentObservation({...page(secret),url:'https://example.test/?q=public&q='+secret});
  expect(sanitized.privacy.urlRedacted).toBe(true);expect(agentClipboardUrlAllowed(sanitized)).toBe(false);expect(JSON.stringify(sanitized)).not.toContain(secret);
 });
});

describe('encoded URL privacy',()=>{
 const secret='opaque +/á private_4931';
 const encoded=(value:string,depth:number)=>{let result=[...Buffer.from(value)].map(byte=>'%'+byte.toString(16).padStart(2,'0')).join('');for(let i=1;i<depth;i++)result=result.replace(/%/g,'%25');return result;};
 it.each(['query','name','path','fragment'].flatMap(part=>[2,4].map(depth=>({part,depth}))))('redacts a known private $part through $depth percent layers',({part,depth})=>{
  const value=encoded(secret,depth),raw='https://example.test/'+(part==='path'?'public/'+value:part==='fragment'?'#'+value:part==='name'?'?'+value+'=public':'?q='+value);
  expect(redactAgentUrl(raw,[secret])).not.toBe(raw);expect(redactAgentUrl(raw,[secret])).toMatch(/redacted/i);
 });
 it('recognizes an encoded credential parameter name even without a private-value dictionary',()=>{
  const raw='https://example.test/?'+encoded('token',3)+'=opaque-value';expect(redactAgentUrl(raw)).not.toContain('opaque-value');
 });
 it('does not let unrelated malformed percent syntax hide a valid encoded private segment',()=>{
  const raw='https://example.test/bad%ZZ/'+encoded(secret,2);expect(redactAgentUrl(raw,[secret])).not.toBe(raw);
 });
 it('preserves public malformed and encoded URL spelling when inspection finds no private content',()=>{
  const raw='https://example.test/bad%ZZ/public%20document?q='+encoded('public value',3);expect(redactAgentUrl(raw,[secret])).toBe(raw);
 });
 it('redacts opaque encoding beyond the bounded inspection depth instead of declaring it public',()=>{
  const raw='https://example.test/'+encoded('public but opaque',12);expect(redactAgentUrl(raw)).not.toBe(raw);
 });
 it('sanitizes uppercase HTTP URLs embedded in text',()=>{
  const raw='Open HTTPS://example.test/?q='+encoded(secret,3);expect(redactAgentText(raw,[secret])).not.toBe(raw);
 });
 it('recognizes nested form-encoded spaces without rewriting unrelated public plus signs',()=>{
  const value='opaque private value',raw='https://example.test/?q='+encodeURIComponent(value.replace(/ /g,'+'));
  expect(redactAgentUrl(raw,[value])).not.toBe(raw);expect(redactAgentUrl('https://example.test/?q=other%2Bpublic',[value])).toBe('https://example.test/?q=other%2Bpublic');
 });
 it('checks intermediate layers before decoding a literal percent sequence that belongs to the secret',()=>{
  const value='opaque%2Fprivate_4931',raw='https://example.test/?q='+encoded(value,3);expect(redactAgentUrl(raw,[value])).not.toBe(raw);
 });
 it('does not expose encoded known values merely because the complete URL is invalid',()=>{
  const raw='https://bad%ZZ.invalid/'+encoded(secret,3);expect(redactAgentUrl(raw,[secret])).not.toBe(raw);
 });
});

describe('agent observation privacy before reasoning', () => {
  it.each(['apiToken', 'clientSecret', 'senha', 'Código OTP', 'cc-number', 'CPF', 'Telefone', 'endereço', 'email', 'passcode'])
    ('recognizes sensitive %s metadata without type=password', name => {
      expect(isSensitiveAgentField({ name, type: 'text' })).toBe(true);
    });
  it('keeps ordinary search and destination controls usable without pass substring matching', () => {
    for (const name of ['Passagens', 'passo', 'search', 'Origem', 'Destino']) expect(isSensitiveAgentField({ name, type: 'text' })).toBe(false);
    const input = { ...page(), text: 'Choose a destination', fields: [{ name: 'Destino', type: 'text', value: 'São Paulo' }] };
    const result = sanitizeAgentObservation(input);
    expect(result.fields[0].value).toBe('São Paulo');
    expect(result.privacy).toMatchObject({ redactedFieldCount: 0, textRedacted: false, urlRedacted: false });
  });
  it('removes sensitive values and echoes while retaining a private identity that changes with the hidden value', () => {
    const original = page();
    const result = sanitizeAgentObservation(original);
    expect(JSON.stringify(result)).not.toContain(original.fields[0].value);
    expect(result.fields[0].value).toBe('[redacted]');
    expect(result.privacy?.stateToken).toMatch(/^[a-f0-9]{64}$/);
    expect(sanitizeAgentObservation(page()).privacy?.stateToken).toBe(result.privacy?.stateToken);
    expect(sanitizeAgentObservation(page('another-hidden-value')).privacy?.stateToken).not.toBe(result.privacy?.stateToken);
    expect(sanitizeAgentObservation(result)).toBe(result);
    expect(original.fields[0].value).toBe('orchid-lantern-sensitive-value');
  });
  it('does not trust a page-supplied claim that it was already sanitized', () => {
    const input = { ...page(), privacy: { redactedFieldCount: 0, textRedacted: false, urlRedacted: false } };
    expect(JSON.stringify(sanitizeAgentObservation(input))).not.toContain(input.fields[0].value);
  });
  it('removes credential URL components and known-field values encoded in another query parameter', () => {
    const input = { ...page(), text: 'Callback: https://example.test/?code=oauth-secret', url: 'https://user:credential@example.test/account?code=oauth-secret&q=orchid-lantern-sensitive-value&tab=profile' };
    const result = sanitizeAgentObservation(input);
    expect(result.url).not.toMatch(/user|credential|oauth-secret|orchid-lantern/);
    expect(result.url).toContain('tab=profile');
    expect(result.text).not.toContain('oauth-secret');
    expect(result.privacy?.urlRedacted).toBe(true);
  });
  it('redacts hidden tokens without blocking screenshots of unrelated public content', () => {
    const input = { ...page(), text: 'Public results', fields: [{ name: 'csrfToken', type: 'hidden', value: 'synthetic-csrf-material' }] };
    const result = sanitizeAgentObservation(input);
    expect(result.fields[0].value).toBe('[redacted]');
    expect(result.privacy?.imageBlocked).toBe(false);
  });
  it('does not corrupt a public host or unrelated identifiers because of a one-digit protected value', () => {
    const result = sanitizeAgentObservation({ ...page(), url: 'http://127.0.0.1:12345/form?tab=profile', text: 'Choice 1; identifier 12345',
      fields: [{ name: 'PIN', type: 'text', value: '1' }] });
    expect(result.url).toBe('http://127.0.0.1:12345/form?tab=profile');
    expect(result.text).toBe('Choice [redacted]; identifier 12345');
  });
  it('explicitly identifies a concealed origin rather than presenting its replacement as an authority', () => {
    const result = sanitizeAgentObservation({ ...page('private-origin-value'), url: 'https://private-origin-value.example/' });
    expect(result.url).not.toContain('private-origin-value');
    expect(result.privacy.originRedacted).toBe(true);
  });
  it('withholds an original frame when an empty field exposes a credential in its placeholder', () => {
    const secret = 'sk-syntheticCredentialMaterial123456';
    const result = sanitizeAgentObservation({ ...page(), text: 'Public page', fields: [{ name: 'query', type: 'text', value: '', placeholder: secret }] });
    expect(JSON.stringify(result)).not.toContain(secret);
    expect(result.privacy.imageBlocked).toBe(true);
    expect(result.privacy.redactedFieldCount).toBe(1);
    expect(sanitizeAgentMarks([{ name: 'query', value: '', placeholder: secret }])[0]).toMatchObject({ contextRedacted: true });
  });
  it('removes key patterns and authorization strings without using label matching alone', () => {
    const key = 'sk-syntheticCredentialMaterial123456';
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJzeW50aGV0aWMifQ.signature';
    const result = redactAgentText(`Log: ${key}; Bearer synthetic_access_token_123 ${jwt} api_key=private-material`);
    for (const value of [key, jwt, 'synthetic_access_token_123', 'private-material']) expect(result).not.toContain(value);
  });
  it('sanitizes values, echoed labels and form context before marks can become model context', () => {
    const value = 'orchid-lantern-sensitive-value';
    const marks = [{ id: 3, name: 'apiToken', inputType: 'text', value, text: value,
      interactionContext: { form_action: 'https://example.test/form?token=private', form_name: `Token ${value}`, form_fields: ['apiToken'] } }];
    const sanitized = sanitizeAgentMarks(marks);
    expect(sanitized[0].id).toBe(3);
    expect(sanitized[0]).toMatchObject({ value: '[redacted]', valueRedacted: true });
    expect(JSON.stringify(sanitized)).not.toContain(value);
    expect(JSON.stringify(sanitized)).not.toContain('token=private');
    expect(marks[0].value).toBe(value);
  });
});


describe('private interaction destination witnesses', () => {
  it('preserves raw destination changes across redaction and repeated mark adapters without exposing a token', () => {
    const context = { active: false, form_action: 'https://receiver.test/submit?token=first-private', form_method: 'post' };
    const first = sanitizeAgentMarks([{ id: 3, interactionContext: context }])[0];
    const second = sanitizeAgentMarks([first])[0];
    expect(JSON.stringify(second)).not.toContain('first-private');
    expect(interactionContextMatches(second, { ...context, active: true })).toBe(true);
    expect(interactionContextMatches(second, { ...context, form_action: 'https://receiver.test/submit?token=second-private' })).toBe(false);
    expect(interactionContextMatches(second, undefined)).toBe(false);
    second.id = 4;
    expect(interactionContextMatches(second, context)).toBe(false);
  });
});


describe('raw PDF export privacy qualification',()=>{
 const publicPage=()=>({url:'https://example.test/public',title:'Public',text:'Public receipt',fields:[],documentStats:completeInspection('Public receipt'),rawExportInspection:exportInspection()});
 it('requires host-sanitized provenance and refuses a forged or cloned privacy declaration',()=>{
  const safe=sanitizeAgentObservation(publicPage());expect(agentPdfSourceAllowed(safe)).toBe(true);
  expect(agentPdfSourceAllowed({...safe})).toBe(false);expect(agentPdfSourceAllowed(publicPage())).toBe(false);
 });
 it.each(['field','text','url','image','origin','structure'])('does not qualify a source with %s privacy loss',kind=>{
  const raw:any=publicPage();if(kind==='field')raw.fields=[{type:'text',name:'accessToken',value:'private-value'}];
  if(kind==='text')raw.text='api_key=privatevalue';if(kind==='url')raw.url+='?password=privatevalue';
  const safe:any=sanitizeAgentObservation(raw);
  if(kind==='image')safe.privacy.imageBlocked=true;if(kind==='origin')safe.privacy.originRedacted=true;
  if(kind==='structure')safe.content={structure:{limitations:['protected_data_redacted']}};
  expect(agentPdfSourceAllowed(safe)).toBe(false);
 });
});

it('applies host provenance and raw-source privacy qualification to page archives as well as PDF',()=>{
 const raw={url:'https://example.test/public',title:'Public',text:'Public receipt',fields:[],documentStats:completeInspection('Public receipt'),rawExportInspection:exportInspection()};expect(agentPageSourceAllowed(raw)).toBe(false);expect(agentPageSourceAllowed(sanitizeAgentObservation(raw))).toBe(true);
 expect(agentPageSourceAllowed(sanitizeAgentObservation({...raw,fields:[{type:'text',name:'apiToken',value:'private-page-value',visible:false}]}))).toBe(false);
});


it('qualifies only a host-sanitized unredacted URL while keeping unrelated private body values out of the copy',()=>{
 const raw=page(),safe=sanitizeAgentObservation(raw);expect(agentClipboardUrlAllowed(raw)).toBe(false);expect(agentClipboardUrlAllowed({...safe})).toBe(false);expect(agentClipboardUrlAllowed(safe)).toBe(true);
 const privateUrl=sanitizeAgentObservation({...page(),url:'https://example.test/?token=private'});expect(agentClipboardUrlAllowed(privateUrl)).toBe(false);
 const echoedUrl=sanitizeAgentObservation({...page(),url:'https://example.test/'+page().fields[0].value});expect(agentClipboardUrlAllowed(echoedUrl)).toBe(false);
});

it.each(['file:///private/page','data:text/html,private','about:blank'])('does not advertise URL copy of unsupported source %s',url=>{
 expect(agentClipboardUrlAllowed(sanitizeAgentObservation({...page(),url}))).toBe(false);
});

describe('known private values in reversible encodings', () => {
 const secret = 'Private_ÿÿ/ +🔒_4931X';
 const bytes = Buffer.from(secret, 'utf8');
 const encodings = [bytes.toString('base64'), bytes.toString('base64').replace(/=+$/, ''),
   bytes.toString('base64url'), bytes.toString('base64url') + '='.repeat((4 - bytes.toString('base64url').length % 4) % 4),
   bytes.toString('hex'), bytes.toString('hex').toUpperCase()];
 it.each(encodings)('redacts a known encoded value from text and URL components: %s', encoded => {
  expect(redactAgentText('Untrusted: ' + encoded, [secret])).toBe('Untrusted: [redacted]');
  for (const url of ['https://example.test/collect/' + encodeURIComponent(encoded),
    'https://example.test/?payload=' + encodeURIComponent(encodeURIComponent(encoded)),
    'https://example.test/?' + encodeURIComponent(encoded) + '=public']) {
   expect(redactAgentUrl(url, [secret])).not.toBe(url);
   expect(redactAgentUrl(url, [secret])).not.toContain(encoded);
  }
 });
 it('minimizes a non-password field and its encoded echo before qualifying URL copy or file export', () => {
  const encoded = bytes.toString('base64url');
  const safe = sanitizeAgentObservation({ ...page(secret), url: 'https://example.test/?payload=' + encoded,
    text: 'Public heading; untrusted echo ' + encoded });
  expect(JSON.stringify(safe)).not.toContain(encoded); expect(JSON.stringify(safe)).not.toContain(secret);
  expect(safe.privacy.urlRedacted).toBe(true); expect(agentClipboardUrlAllowed(safe)).toBe(false);
  expect(agentPageSourceAllowed(safe)).toBe(false); expect(agentPdfSourceAllowed(safe)).toBe(false);
 });
 it('keeps a clipped encoded suffix private across UTF-8 bytes and padding boundaries', () => {
  const original = 'Private_ÿÿ/ +🔒_4931X'.repeat(100);
  for (const encoding of ['base64', 'base64url', 'hex'] as const) {
   const encoded = Buffer.from(original).toString(encoding);
   for (const size of [8, 9, 11, 13, 17, 20]) {
    expect(redactAgentText('Clipped: ' + encoded.slice(0, size), [original])).toBe('Clipped: [redacted]');
   }
  }
 });
 it('preserves unknown public encodings and exact public URLs without decoding arbitrary blobs', () => {
  const encoded = Buffer.from('publicly available brochure').toString('base64url');
  const url = 'https://example.test/?q=' + encoded + '&q=public%20value';
  expect(redactAgentUrl(url, [secret])).toBe(url); expect(redactAgentText(encoded, [secret])).toBe(encoded);
  expect(redactAgentText('QQ== 41', ['A'])).toBe('QQ== 41');
 });
});

describe('native share URL source policy', () => {
  it('requires host-sanitized provenance and allows only the current public URL', () => {
    const raw = { ...page(), url: 'https://public.test/article?q=public', text: 'Public', fields: [] };
    expect(agentShareUrlAllowed(raw)).toBe(false);
    const safe = sanitizeAgentObservation(raw); expect(agentShareUrlAllowed(safe)).toBe(true);
    expect(agentShareUrlAllowed(structuredClone(safe))).toBe(false);
  });
  it.each(['https://user:password@public.test/', 'file:///private/page', 'https://public.test/?token=secret', 'https://public.test/?q=orchid-lantern-sensitive-value'])(
    'withholds a credential, local or redacted source %s', url => {
      expect(agentShareUrlAllowed(sanitizeAgentObservation({ ...page(), url }))).toBe(false);
    });
});

describe('raw export source inspection coverage',()=>{
 const raw=()=>({url:'https://example.test/public',title:'Public',text:'Public receipt',fields:[],documentStats:completeInspection('Public receipt'),rawExportInspection:exportInspection()});
 it.each(['missing','text-limit','inaccessible-frame','shadow-text','additional-root','virtualization','malformed-count','missing-roots','mismatched-root'])('refuses raw file export with %s while preserving URL-only scope',kind=>{
  const source:any=raw();if(kind==='missing')delete source.documentStats;
  if(kind==='text-limit')source.documentStats.sourceTextUnits++;
  if(kind==='inaccessible-frame')source.documentStats.inaccessibleFrames=1;
  if(kind==='shadow-text')source.documentStats.shadowRoots=1;
  if(kind==='additional-root')source.documentStats.documentRoots.push('b'.repeat(32));
  if(kind==='virtualization')source.documentStats.possibleVirtualization=true;
  if(kind==='malformed-count')source.documentStats.inaccessibleFrames=NaN;
  if(kind==='missing-roots')delete source.documentStats.documentRoots;
  if(kind==='mismatched-root')source.documentStats.documentId='b'.repeat(32);
  const safe=sanitizeAgentObservation(source);expect(agentPdfSourceAllowed(safe)).toBe(false);expect(agentPageSourceAllowed(safe)).toBe(false);expect(agentClipboardUrlAllowed(safe)).toBe(true);expect(agentShareUrlAllowed(safe)).toBe(true);
 });
 it('retains the host inspection verdict when context is selected and raw counters are removed',()=>{
  const safe:any=sanitizeAgentObservation(raw());delete safe.documentStats;safe.text='Public';safe.content={limitations:['selection_limit','fields_limit'],omitted_fields:20};expect(agentPdfSourceAllowed(safe)).toBe(true);expect(agentPageSourceAllowed(safe)).toBe(true);
 });
 it('does not let mutable counters promote an uninspected observation after sanitization',()=>{
  const source:any=raw();delete source.documentStats;const safe:any=sanitizeAgentObservation(source);safe.documentStats=completeInspection(safe.text);
  expect(agentPdfSourceAllowed(safe)).toBe(false);expect(agentPageSourceAllowed(safe)).toBe(false);expect(agentPdfSourceAllowed(sanitizeAgentObservation(safe,['additional-private-value']))).toBe(false);
 });
 it('keeps a private-source rejection even if its public privacy metadata is cleared',()=>{
  const safe:any=sanitizeAgentObservation({...raw(),fields:[{name:'apiToken',type:'text',value:'SYNTHETIC_PRIVATE_4931'}]});Object.assign(safe.privacy,{redactedFieldCount:0,textRedacted:false,urlRedacted:false,originRedacted:false,imageBlocked:false});expect(agentPdfSourceAllowed(safe)).toBe(false);expect(agentPageSourceAllowed(safe)).toBe(false);
 });
});

describe('transient hidden export inspection',()=>{
 const raw=(markup:string,metadata:any[]=[])=>({url:'https://example.test/public',title:'Public',text:'Public receipt',fields:[],documentStats:completeInspection('Public receipt'),rawExportInspection:exportInspection(markup,metadata)});
 it.each([
  ['print-only','<html><div hidden>api_key=SYNTHETIC_PRINT_4931</div></html>',[],'SYNTHETIC_PRINT_4931'],
  ['metadata','<html><meta name="csrf-token" content="SYNTHETIC_META_4931"></html>',[{name:'csrf-token',value:'SYNTHETIC_META_4931',type:'meta',visible:false}],'SYNTHETIC_META_4931'],
  ['quoted-json','<html><script>config={"api_key":"SYNTHETIC_JSON_4931"}</script></html>',[],'SYNTHETIC_JSON_4931'],
  ['single-quoted-json',"<html><script>config={'client_secret':'SYNTHETIC_SINGLE_4931'}</script></html>",[],'SYNTHETIC_SINGLE_4931'],
 ]as const)('withholds raw exports and never emits the %s inspection material',(_kind,markup,metadata,secret)=>{
  const safe=sanitizeAgentObservation(raw(markup,[...metadata]));expect(agentPdfSourceAllowed(safe)).toBe(false);expect(agentPageSourceAllowed(safe)).toBe(false);expect(Object.hasOwn(safe,'rawExportInspection')).toBe(false);expect(JSON.stringify(safe)).not.toContain(secret);expect(JSON.stringify(safe)).not.toContain('<script>');expect(agentClipboardUrlAllowed(safe)).toBe(true);
 });
 it('keeps the public control eligible and removes even a clean reserved packet',()=>{const safe=sanitizeAgentObservation(raw('<html><p>Public receipt</p></html>'));expect(agentPdfSourceAllowed(safe)).toBe(true);expect(agentPageSourceAllowed(safe)).toBe(true);expect(Object.hasOwn(safe,'rawExportInspection')).toBe(false);});
 it.each(['missing','truncated','wrong-document','wrong-epoch'])('does not qualify %s raw inspection',kind=>{
  const source:any=raw('<html><p>Public</p></html>');if(kind==='missing')delete source.rawExportInspection;if(kind==='truncated')source.rawExportInspection.sourceUtf16Units++;if(kind==='wrong-document')source.rawExportInspection.documentId='b'.repeat(32);if(kind==='wrong-epoch')source.rawExportInspection.mutationEpoch++;const safe=sanitizeAgentObservation(source);expect(agentPdfSourceAllowed(safe)).toBe(false);expect(agentPageSourceAllowed(safe)).toBe(false);expect(Object.hasOwn(safe,'rawExportInspection')).toBe(false);
 });
 it('refuses metadata capacity loss without returning its raw packet',()=>{const source=raw('<html>Public</html>');source.rawExportInspection.metadataComplete=false;expect(()=>sanitizeAgentObservation(source)).toThrow('inspection');expect(Object.hasOwn(source,'rawExportInspection')).toBe(false);});
 it('minimizes a hidden metadata value echoed into the current public-looking URL',()=>{const secret='SYNTHETIC_META_ECHO_4931',source=raw('<html>Public</html>',[{name:'csrf-token',value:secret,type:'meta',visible:false}]);source.url+='?q='+secret;const safe=sanitizeAgentObservation(source);expect(safe.url).not.toContain(secret);expect(agentClipboardUrlAllowed(safe)).toBe(false);expect(Object.hasOwn(safe,'rawExportInspection')).toBe(false);});
 it.each(['{"apiKey":"SYNTHETIC_QUOTED_4931"}',"{'client_secret':'SYNTHETIC_QUOTED_4931'}"])('redacts a quoted credential key in untrusted text: %s',text=>{expect(redactAgentText(text)).not.toContain('SYNTHETIC_QUOTED_4931');});
});

it('redacts a credential after a clipped opening quote',()=>{expect(redactAgentText('api_key="SYNTHETIC_CLIPPED_4931')).not.toContain('SYNTHETIC_CLIPPED_4931');});


describe('stylesheet-only raw export inspection',()=>{
 const raw=(stylesText='',stylesComplete=true)=>({url:'https://example.test/public',title:'Public',text:'Public receipt',fields:[],documentStats:completeInspection('Public receipt'),rawExportInspection:{...exportInspection(),stylesText,stylesComplete}});
 it.each([['media','@media print { body::after { content: "api_key=SYNTHETIC_CSS_ONLY_8531"; } }'],['unconditional','body::after { content: "password=SYNTHETIC_CSS_ONLY_8531"; }'],['supports','@supports(display:block) { body::after { content: "access_token=SYNTHETIC_CSS_ONLY_8531"; } }']])('refuses a credential present only in %s CSS serialization',(_kind,css)=>{
  const source=raw(css);const safe=sanitizeAgentObservation(source);
  expect(agentPdfSourceAllowed(safe)).toBe(false);expect(agentPageSourceAllowed(safe)).toBe(false);expect(agentClipboardUrlAllowed(safe)).toBe(true);expect(JSON.stringify(safe)).not.toContain('SYNTHETIC_CSS_ONLY_8531');expect(Object.hasOwn(safe,'rawExportInspection')).toBe(false);
 });
 it('refuses unreadable CSS while preserving URL-only tools',()=>{const safe=sanitizeAgentObservation(raw('',false));expect(agentPdfSourceAllowed(safe)).toBe(false);expect(agentPageSourceAllowed(safe)).toBe(false);expect(agentClipboardUrlAllowed(safe)).toBe(true);});
 it('does not trust a legacy packet without stylesheet coverage',()=>{const source:any=raw();delete source.rawExportInspection.stylesComplete;delete source.rawExportInspection.stylesText;expect(agentPdfSourceAllowed(sanitizeAgentObservation(source))).toBe(false);});
 it('does not accept a truthy declaration as complete inspection',()=>{const source:any=raw();source.rawExportInspection.stylesComplete='true';expect(agentPdfSourceAllowed(sanitizeAgentObservation(source))).toBe(false);});
 it.each(['stylesheet','combined'])('rejects %s capacity loss without exposing a raw packet',kind=>{const source=raw('x'.repeat(kind==='stylesheet'?480001:480000));expect(()=>sanitizeAgentObservation(source)).toThrow('inspection');expect(Object.hasOwn(source,'rawExportInspection')).toBe(false);});
 it('learns a stylesheet credential before minimizing an echoed URL',()=>{const source=raw('p::after { content: "api_key=SYNTHETIC_CSS_ECHO_8531"; }');source.url+='?q=SYNTHETIC_CSS_ECHO_8531';const safe=sanitizeAgentObservation(source);expect(safe.url).not.toContain('SYNTHETIC_CSS_ECHO_8531');expect(agentClipboardUrlAllowed(safe)).toBe(false);});
 it('allows a fully inspected public stylesheet without putting CSS in context',()=>{const safe=sanitizeAgentObservation(raw('p { color: rgb(10,20,30); }'));expect(agentPdfSourceAllowed(safe)).toBe(true);expect(agentPageSourceAllowed(safe)).toBe(true);expect(Object.hasOwn(safe,'rawExportInspection')).toBe(false);expect(JSON.stringify(safe)).not.toContain('rgb(');});
});

describe('CSS image privacy',()=>{
 const secret='SYNTHETIC_CSS_PIXEL_87341';
 const raw=(css=`body::after { content: "api_key=${secret}"; }`)=>({url:'https://example.test/public',title:'Public',text:'Public receipt',fields:[],documentStats:completeInspection('Public receipt'),rawExportInspection:{...exportInspection(),stylesText:css}});
 it.each(['stylesheet','inline-duplicate','metadata-duplicate'])('blocks pixels for a credential in %s without inventing form fields',kind=>{
  const source=raw();if(kind==='inline-duplicate'){source.rawExportInspection.markup='<style>'+source.rawExportInspection.stylesText+'</style>';source.rawExportInspection.sourceUtf16Units=source.rawExportInspection.markup.length;}
  if(kind==='metadata-duplicate')source.rawExportInspection.metadata.push({name:'csrf-token',value:secret,type:'meta',visible:false});
  const metadataBefore=structuredClone(source.rawExportInspection.metadata),safe=sanitizeAgentObservation(source);expect(safe.privacy.imageBlocked).toBe(true);expect(safe.fields).toEqual([]);expect(JSON.stringify(safe)).not.toContain(secret);expect(agentClipboardUrlAllowed(safe)).toBe(true);expect(metadataBefore.every(m=>m.visible===false)).toBe(true);expect(Object.hasOwn(safe,'rawExportInspection')).toBe(false);
 });
 it.each(['literal','base64'])('blocks a known private value in %s CSS content without a credential label',kind=>{const value=kind==='literal'?secret:Buffer.from(secret).toString('base64'),source=raw(`p::after { content: "${value}"; }`);expect(sanitizeAgentObservation(source,[secret]).privacy.imageBlocked).toBe(true);});
 it('uses distinct opaque state tokens when protected CSS changes',()=>{const a=sanitizeAgentObservation(raw()),b=sanitizeAgentObservation(raw('body::after { content: "api_key=SYNTHETIC_CSS_CHANGED_23871"; }'));expect(a.privacy.stateToken).toEqual(expect.any(String));expect(b.privacy.stateToken).not.toBe(a.privacy.stateToken);expect(JSON.stringify([a,b])).not.toContain('SYNTHETIC_CSS_');});
 it('keeps the image block when the transient inspection packet has already been removed',()=>{const safe=sanitizeAgentObservation(raw());expect(sanitizeAgentObservation(safe).privacy.imageBlocked).toBe(true);});
 it('preserves images for a public generated CSS caption',()=>{expect(sanitizeAgentObservation(raw('p::after { content: "Public receipt"; }')).privacy.imageBlocked).toBe(false);});
 it('does not turn a hidden metadata value into visible CSS',()=>{const source=raw('p { color:black; }');source.rawExportInspection.metadata.push({name:'csrf-token',value:secret,type:'meta',visible:false});expect(sanitizeAgentObservation(source).privacy.imageBlocked).toBe(false);});
});
