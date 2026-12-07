import { describe, expect, it } from 'vitest';
import { agentPageSourceAllowed,agentClipboardUrlAllowed,agentShareUrlAllowed, agentPdfSourceAllowed, isSensitiveAgentField, redactKnownValues, redactAgentText, redactAgentUrl, sanitizeAgentEvidence, sanitizeAgentMarks, sanitizeAgentObservation, interactionContextMatches } from '../security/agent_context_privacy';

it('keeps redaction placeholders stable when the protected character occurs in the marker', () => {
 const once=redactKnownValues('here',['e']);
 expect(once).toBe('h[redacted]r[redacted]'); expect(redactKnownValues(once,['e'])).toBe(once);
});

it('withholds a string instead of expanding thousands of short-secret matches', () => {
 const unsafe = 'Q'.repeat(50_000);
 expect(redactKnownValues(unsafe, ['Q'])).toBe('[redacted]');
 expect(redactKnownValues('Q'.repeat(4096), ['Q']).length).toBe(4096 * '[redacted]'.length);
 expect(redactKnownValues('[redacted]'.repeat(5000), ['e'])).toBe('[redacted]'.repeat(5000));
});

it.each(['x123y', 'xMTIzy', 'x313233y'])('redacts an embedded short protected value in observed text: %s', text => {
 const safe=sanitizeAgentObservation({ ...page(), text, fields:[{ name:'cvv',type:'text',value:'123' }] });
 expect(safe.text).toBe('x[redacted]y'); expect(safe.privacy.imageBlocked).toBe(true);
});

it.each(['xQy', 'xUQy', 'x51y'])('redacts an embedded one-character protected value in observed text: %s', text => {
 const safe=sanitizeAgentObservation({ ...page(), text, fields:[{ name:'pin',type:'text',value:'Q' }] });
 expect(safe.text).toBe('x[redacted]y'); expect(safe.privacy.imageBlocked).toBe(true);
});

it.each(['https://example.test/?q=x123y', 'https://example.test/x123y', 'https://example.test/?q=x%2531%2532%2533y', 'https://example.test/?q=xMTIzy', 'https://example.test/?q=x313233y', 'https://x123y.example.test/'])
('blocks URL export when a short protected value is embedded in %s', url => {
 const safe=sanitizeAgentObservation({ ...page(), url, fields:[{ name:'cvv',type:'text',value:'123' }] });
 expect(safe.privacy.urlRedacted).toBe(true);
 expect(agentClipboardUrlAllowed(safe)).toBe(false); expect(agentShareUrlAllowed(safe)).toBe(false);
});

it('minimizes sensitive property names in extra evidence without colliding with public fields',()=>{
 const value='PrivateEvidenceKey957',encoded=Buffer.from(value).toString('hex');
 const safe=sanitizeAgentEvidence({nested:{[value]:'one',[encoded]:'two',_a0_:'public'}},[{name:'apiToken',value}]);
 expect(JSON.stringify(safe)).not.toContain(value);expect(JSON.stringify(safe)).not.toContain(encoded);
 expect(Object.values(safe.nested).sort()).toEqual(['one','public','two']);expect(safe.nested._a0_).toBe('public');
});

it('minimizes repeatedly URL-encoded sensitive property names in extra evidence', () => {
 const value = 'Synthetic&private_827', encoded = encodeURIComponent(encodeURIComponent(value));
 const safe = sanitizeAgentEvidence({ [encoded]: 'public' }, [{ name: 'password', value }]);
 expect(JSON.stringify(safe)).not.toContain(encoded);
 expect(Object.values(safe)).toEqual(['public']);
});

it('redacts known private values embedded in case-normalized and encoded hostnames', () => {
 const secret='PrivateUser947';
 const encoded=Buffer.from(secret).toString('hex');
 for(const host of [`${secret}.example.test`,`${encoded}.example.test`]){
  const raw=`https://${host}/public`;
  const safe=redactAgentUrl(raw,[secret]);
  expect(new URL(safe).hostname).toBe('redacted.invalid');
 }
 expect(redactAgentUrl('https://public.example.test/path',[secret])).toBe('https://public.example.test/path');
 const international='José947';
 expect(new URL(redactAgentUrl(`https://${international}.example.test/public`,[international])).hostname).toBe('redacted.invalid');
 expect(new URL(redactAgentUrl(`https://prefix${international}suffix.example.test/public`,[international])).hostname).toBe('redacted.invalid');
});

const completeInspection=(text:string)=>({mutationEpoch:0,sourceTextUnits:text.length,inaccessibleFrames:0,shadowRoots:0,possibleVirtualization:false,documentId:'a'.repeat(32),documentRoots:['a'.repeat(32)]});
const exportInspection=(markup='<html><body>Public receipt</body></html>',metadata:any[]=[])=>({schemaVersion:1,documentId:'a'.repeat(32),mutationEpoch:0,markup,sourceUtf16Units:markup.length,metadata,metadataComplete:true,stylesText:'',stylesComplete:true});
const page = (value = 'orchid-lantern-sensitive-value') => ({ url: 'https://example.test/path', title: 'Account',
  text: `Account token: ${value}`, fields: [{ id: 'apiToken', name: 'API token', type: 'text', value, autocomplete: value, role: value }],
  width: 1000, height: 800, scrollY: 0, scrollHeight: 800 });

it('redacts valid unlabelled Brazilian CPFs from page text but preserves invalid lookalikes', () => {
 const safe = sanitizeAgentObservation({ ...page(), text: 'CPF 123.456.789-09; invalid number 123.456.789-00', fields: [] });
 expect(safe.text).toBe('CPF [redacted]; invalid number 123.456.789-00');
});

it('redacts checksum-valid unlabelled Brazilian CNPJs but preserves invalid lookalikes', () => {
 const safe = sanitizeAgentObservation({ ...page(), text: 'CNPJ 04.252.011/0001-10; invalid 04.252.011/0001-11', fields: [] });
 expect(safe.text).toBe('CNPJ [redacted]; invalid 04.252.011/0001-11');
});

it('redacts mod-97-valid unlabelled IBANs but preserves invalid check digits', () => {
 expect(redactAgentText('Bank GB82 WEST 1234 5698 7654 32; invalid GB82 WEST 1234 5698 7654 33'))
   .toBe('Bank [redacted]; invalid GB82 WEST 1234 5698 7654 33');
});

it('redacts formatted US SSN values while preserving invalid issuance ranges', () => {
 expect(redactAgentText('SSN 123-45-6789; invalid 666-45-6789 and 123456789'))
   .toBe('SSN [redacted]; invalid 666-45-6789 and 123456789');
});

it('redacts unlabelled Luhn-valid payment cards but preserves invalid lookalikes', () => {
 expect(redactAgentText('Card 4111 1111 1111 1111 and number 4111 1111 1111 1112'))
   .toBe('Card [redacted] and number 4111 1111 1111 1112');
 const observation = sanitizeAgentObservation({ ...page(), text: 'Card 4111 1111 1111 1111', fields: [] });
 expect(observation.text).toBe('Card [redacted]');
});

it('redacts formatted Brazilian phone numbers without treating ambiguous digit strings as private', () => {
 const text = 'Call (11) 91234-5678 or +55 21 3333-4444; reference 11912345678';
 expect(redactAgentText(text)).toBe('Call [redacted] or [redacted]; reference 11912345678');
});

it.each([
 ['Email: private.person@example.test; public reference 37', 'Email=[redacted]; public reference 37'],
 ['E-mail: "private.person@example.test"; public reference 37', 'E-mail=[redacted]; public reference 37'],
])('redacts an explicitly labeled email address in free page text: %s', (text, expected) => {
 expect(redactAgentText(text)).toBe(expected);
 expect(sanitizeAgentObservation({ ...page(), text, fields: [] }).text).toBe(expected);
 expect(redactAgentText('Contact: public@example.test')).toBe('Contact: public@example.test');
});

it.each([
 ['CEP: 01310-100; neighborhood public', 'CEP=[redacted]; neighborhood public'],
 ['postalCode=02139', 'postalCode=[redacted]'],
 ['ZIP Code: 02139-4307', 'ZIP Code=[redacted]'],
])('redacts a labeled postal location from free page text: %s', (text, expected) => {
 const result = sanitizeAgentObservation({ ...page(), text, fields: [] });
 expect(redactAgentText(text)).toBe(expected);
 expect(result.text).toBe(expected);
 expect(result.privacy.imageBlocked).toBe(true);
});

it.each([
 ['Address: 123 Synthetic Main Street, Apt 4; Status: public', 'Address: [redacted]; Status: public'],
 ['Endereço=Rua Sintética, 123, Bloco B\nStatus: público', 'Endereço=[redacted]\nStatus: público'],
 ['Shipping address: 1 Private Lane; delivery: tomorrow', 'Shipping address: [redacted]; delivery: tomorrow'],
])('redacts labeled residential address text through its line delimiter: %s', (text, expected) => {
 const result = sanitizeAgentObservation({ ...page(), text, fields: [] });
 expect(redactAgentText(text)).toBe(expected);
 expect(result.text).toBe(expected);
 expect(result.privacy.imageBlocked).toBe(true);
});

it.each([
 ['DOB: 12/10/1980 | Age: 46', 'DOB: [redacted] | Age: 46'],
 ['Data de nascimento: 10/12/1980; faixa etária: 46', 'Data de nascimento: [redacted]; faixa etária: 46'],
 ['Passport Number: P123456; status: valid', 'Passport Number: [redacted]; status: valid'],
 ['Prontuário: HOSP-8834\nDepartment: public', 'Prontuário: [redacted]\nDepartment: public'],
 ['Allergy: synthetic-allergen-947 | note: public', 'Allergy: [redacted] | note: public'],
])('redacts labeled identity, birth, or health data in free text: %s', (text, expected) => {
 const result = sanitizeAgentObservation({ ...page(), text, fields: [] });
 expect(redactAgentText(text)).toBe(expected);
 expect(result.text).toBe(expected);
 expect(result.privacy.imageBlocked).toBe(true);
});

it('redacts recognizable unlabelled PII embedded in URL path or query components', () => {
 const source = 'https://example.test/search/4111111111111111/04252011000110/GB82WEST12345698765432/123-45-6789?q=phone%20(11)%2091234-5678&other=public';
 const safe = redactAgentUrl(source);
 expect(safe).not.toContain('4111111111111111');
 expect(safe).not.toContain('04252011000110');
 expect(safe).not.toContain('GB82WEST12345698765432');
 expect(safe).not.toContain('123-45-6789');
 expect(safe).not.toContain('91234-5678');
 expect(new URL(safe).searchParams.get('other')).toBe('public');
});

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
 it.each(['emailAddress','email_address','phoneNumber','phone_number','addressLine1','street_address','homeAddress'])('redacts compound PII query parameter %s',name=>{
  const secret='synthetic-contact-value-947';const url=new URL('https://example.test/profile?tab=public');url.searchParams.append(name,secret);
  const safe=sanitizeAgentObservation({url:url.href,title:'Public',text:'Profile page',fields:[]});
  expect(safe.url).not.toContain(secret);expect(safe.privacy.urlRedacted).toBe(true);
  expect(agentClipboardUrlAllowed(safe)).toBe(false);expect(agentShareUrlAllowed(safe)).toBe(false);
  expect(new URL(safe.url).searchParams.get('tab')).toBe('public');
 });
 it.each(['postalCode','postal_code','postcode','zipCode','CEP'])('redacts %s query data and withholds raw URL copy/share',name=>{
  const secret='synthetic-postal-location-947';const url=new URL('https://example.test/delivery?tab=public');url.searchParams.append(name,secret);
  const safe=sanitizeAgentObservation({url:url.href,title:'Public',text:'Delivery page',fields:[]});
  expect(safe.url).not.toContain(secret);expect(safe.privacy.urlRedacted).toBe(true);
  expect(agentClipboardUrlAllowed(safe)).toBe(false);expect(agentShareUrlAllowed(safe)).toBe(false);
  expect(new URL(safe.url).searchParams.get('tab')).toBe('public');
 });
 it.each(['passportNumber','passaporte','document_number','nationalId','identityNumber','taxId','dob','date_of_birth','data_de_nascimento',
   'bankAccount','account_number','routingNumber','IBAN','medicalRecord','healthInsurance','diagnosis','allergy'])
 ('redacts %s query data and withholds raw URL copy/share',name=>{
  const secret='synthetic-private-value-947';const url=new URL('https://example.test/lookup?tab=public');url.searchParams.set(name,secret);
  const safe=sanitizeAgentObservation({url:url.href,title:'Public',text:'Lookup page',fields:[]});
  expect(safe.url).not.toContain(secret);expect(safe.privacy.urlRedacted).toBe(true);
  expect(agentClipboardUrlAllowed(safe)).toBe(false);expect(agentShareUrlAllowed(safe)).toBe(false);
  expect(new URL(safe.url).searchParams.get('tab')).toBe('public');
 });
 it.each(['username','user_name','user-id','login','usuário'])('redacts %s query and prevents raw URL copy and sharing',name=>{
  const secret='synthetic-login-opaque-947';const url=new URL('https://example.test/account?tab=profile');url.searchParams.append(name,secret);
  const safe=sanitizeAgentObservation({url:url.href,title:'Public',text:'Public page',fields:[]});
  expect(safe.url).not.toContain(secret);expect(safe.privacy.urlRedacted).toBe(true);
  expect(agentClipboardUrlAllowed(safe)).toBe(false);expect(agentShareUrlAllowed(safe)).toBe(false);
  expect(new URL(safe.url).searchParams.get('tab')).toBe('profile');
 });
 it('redacts nested and fragment login identifiers without a value dictionary',()=>{
  const secret='synthetic-login-opaque-947';
  for(const url of [`https://example.test/#/route?username=${secret}`,`https://example.test/?next=${encodeURIComponent('/login?user_id='+secret)}`]){
   expect(redactAgentUrl(url)).not.toContain(secret);expect(redactAgentUrl(url)).toMatch(/redacted/i);
  }
  expect(redactAgentUrl('https://example.test/?userguide=public')).toBe('https://example.test/?userguide=public');
 });
 it.each([1,2,3])('redacts a credential query inside a nested URL encoded %s times', depth=>{
  const secret='synthetic-nested-token-947'; let nested=`https://source.test/document?token=${secret}`;
  for(let i=0;i<depth;i++)nested=encodeURIComponent(nested);
  const raw=`https://example.test/view?source=${nested}`;
  expect(redactAgentUrl(raw)).not.toContain(secret);
  expect(redactAgentUrl(raw)).toMatch(/redacted/i);
 });
 it('preserves a public nested URL rather than attributing it as the observed source',()=>{
  const raw='https://example.test/view?source=https%3A%2F%2Fsource.test%2Fdocument%3Fid%3D37';
  expect(redactAgentUrl(raw)).toBe(raw);
 });
 it.each(['https://example.test/#access_token=secret-fragment-947',
  'https://example.test/#/route?token=secret-fragment-947',
  'https://example.test/?source=https%3A%2F%2Fsource.test%2F%23token%3Dsecret-fragment-947'])
 ('redacts credential parameters in direct or nested URL fragments', raw=>{
  expect(redactAgentUrl(raw)).not.toContain('secret-fragment-947');
  expect(redactAgentUrl(raw)).toMatch(/redacted/i);
 });
 it.each(['/record?token=secret-relative-947','record?token=secret-relative-947','?token=secret-relative-947','#token=secret-relative-947','token=secret-relative-947'])
 ('redacts credentials in nested relative URL %s', nested=>{
  const raw=`https://example.test/view?next=${encodeURIComponent(nested)}`;
  expect(redactAgentUrl(raw)).not.toContain('secret-relative-947');
  expect(redactAgentUrl(raw)).toMatch(/redacted/i);
 });
 it('preserves a nested public relative route',()=>{
  const raw=`https://example.test/view?next=${encodeURIComponent('/record?id=37#details')}`;
  expect(redactAgentUrl(raw)).toBe(raw);
 });
 it('redacts credentials in a nested scheme-relative URL',()=>{
  const raw=`https://example.test/view?next=${encodeURIComponent('//user:SECRET_947@source.test/record')}`;
  expect(redactAgentUrl(raw)).not.toContain('SECRET_947');
  expect(redactAgentUrl(raw)).toMatch(/redacted/i);
 });
 it.each([2,4])('redacts a relative credential after %s encoding layers', depth=>{
  let nested='/record?token=secret-layered-relative-947';
  for(let i=0;i<depth;i++)nested=encodeURIComponent(nested);
  expect(redactAgentUrl(`https://example.test/view?next=${nested}`)).not.toContain('secret-layered-relative-947');
  expect(redactAgentUrl(`https://example.test/view?next=${nested}`)).toMatch(/redacted/i);
 });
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
  it.each(['apiToken', 'clientSecret', 'senha', 'Código OTP', 'cc-number', 'CPF', 'CNPJ', 'Telefone', 'endereço', 'email', 'passcode',
    'postalCode', 'postcode', 'zipCode', 'CEP',
    'date of birth', 'birthDate', 'dob', 'data de nascimento', 'bankAccountNumber', 'routing number', 'IBAN', 'medical record', 'healthInsurance', 'diagnóstico', 'CNH', 'PIS/PASEP'])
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
  it('redacts a postal location from text fields without relying on password type', () => {
    const value = 'synthetic-residential-location-cep-947';
    const result = sanitizeAgentObservation({
      ...page(),
      text: `Delivery address: ${value}`,
      fields: [{ name: 'postalCode', type: 'text', value }],
    });
    expect(result.fields[0].value).toBe('[redacted]');
    expect(result.text).not.toContain(value);
    expect(result.privacy.imageBlocked).toBe(true);
    expect(JSON.stringify(result)).not.toContain(value);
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
  it('protects login identifiers declared by autocomplete or label without hiding a public display name', () => {
    const privateValue = 'synthetic-login-orchid-947';
    for (const field of [
      { type: 'text', name: 'account', autocomplete: 'username', value: privateValue },
      { type: 'text', name: 'identificador', ariaLabel: 'Nome de usuário', value: privateValue },
      { type: 'text', name: 'userId', value: privateValue },
    ]) {
      const result = sanitizeAgentObservation({ url: 'https://example.test/', title: 'Public', text: `Account: ${privateValue}`, fields: [field] });
      expect(result.fields[0].value).toBe('[redacted]');
      expect(result.text).not.toContain(privateValue);
      expect(result.privacy.imageBlocked).toBe(true);
      expect(JSON.stringify(sanitizeAgentMarks([field]))).not.toContain(privateValue);
    }
    const publicField = { type: 'text', name: 'Nome público', value: 'Ada' };
    expect(isSensitiveAgentField(publicField)).toBe(false);
    expect(sanitizeAgentObservation({ url: 'https://example.test/', title: 'Public', text: 'Public form', fields: [publicField] }).fields[0].value).toBe('Ada');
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
  it('withholds an ambiguous host, port and identifier containing a one-digit protected value', () => {
    const result = sanitizeAgentObservation({ ...page(), url: 'http://127.0.0.1:12345/form?tab=profile', text: 'Choice 1; identifier 12345',
      fields: [{ name: 'PIN', type: 'text', value: '1' }] });
    expect(result.privacy.urlRedacted).toBe(true); expect(result.privacy.originRedacted).toBe(true);
    expect(result.url).not.toContain('12345');
    expect(result.text).toBe('Choice [redacted]; identifier [redacted]2345');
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
// Format-recognizable synthetic sentinels only; these tests make no provider requests.
    it.each([
    ['Google API', 'AIzaSySYNTHETIC000000000000000000000000'],
    ['Slack', 'xoxb-SYNTHETIC-TEST-TOKEN-00000000000000000000000000000000'],
    ['Stripe', 'sk_live_SYNTHETICTESTKEY00000000'],
    ['npm', 'npm_1234567890abcdefghijklmnopqrstuvXYZ'],
  ])('redacts a recognizable %s credential from page text and blocks raw export', (_label, secret) => {
    const text = `Public receipt. Credential: ${secret}`;
    const markup = `<html><body>${text}</body></html>`;
    const raw = { url: 'https://example.test/public', title: 'Public', text, fields: [],
      documentStats: completeInspection(text),
      rawExportInspection: { schemaVersion: 1 as const, documentId: 'a'.repeat(32), mutationEpoch: 0,
        markup, sourceUtf16Units: markup.length, metadata: [], metadataComplete: true,
        sensitiveMetadataComplete: true, stylesText: '', stylesComplete: true } };
    const safe = sanitizeAgentObservation(raw);
    expect(safe.text).not.toContain(secret);
    expect(JSON.stringify(safe)).not.toContain(secret);
    expect(safe.privacy.imageBlocked).toBe(true);
    expect(agentPageSourceAllowed(safe)).toBe(false);
    expect(agentPdfSourceAllowed(safe)).toBe(false);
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
 it.each(['x123y', 'x%2531%2532%2533y', 'xMTIzy', 'x313233y'])('blocks raw exports containing an embedded short private value: %s', value=>{
  const source={...publicPage(),rawExportInspection:exportInspection(`<html><body data-info="${value}">Public receipt</body></html>`)};
  const safe=sanitizeAgentObservation(source,['123']);
  expect(agentPdfSourceAllowed(safe)).toBe(false);expect(agentPageSourceAllowed(safe)).toBe(false);
 });
 it('blocks raw PDF and page export when an encoded known private value appears in markup',()=>{
  const value='Synthetic&RawExport_4831',encoded=encodeURIComponent(encodeURIComponent(value));
  const source={...publicPage(),rawExportInspection:exportInspection(`<html><body data-info="${encoded}">Public receipt</body></html>`)};
  const safe=sanitizeAgentObservation(source,[value]);
  expect(agentPdfSourceAllowed(safe)).toBe(false);expect(agentPageSourceAllowed(safe)).toBe(false);
  expect(agentClipboardUrlAllowed(safe)).toBe(true);expect(agentShareUrlAllowed(safe)).toBe(true);
  expect(JSON.stringify(safe)).not.toContain(encoded);
 });
 it('blocks raw exports containing a username in metadata while preserving public pixels',()=>{
  const value='synthetic-login-orchid-947';
  const raw={...publicPage(),rawExportInspection:exportInspection(`<html><head><meta name="username" content="${value}"></head><body>Public receipt</body></html>`,[{name:'username',value,type:'meta',visible:false}])};
  const safe=sanitizeAgentObservation(raw);
  expect(JSON.stringify(safe)).not.toContain(value);
  expect(safe.privacy.imageBlocked).toBe(false);
  expect(agentPageSourceAllowed(safe)).toBe(false);
  expect(agentPdfSourceAllowed(safe)).toBe(false);
 });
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
  expect(redactAgentText('QQ== 41', ['A'])).toBe('[redacted] [redacted]');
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
  ['hidden-login','<html><script>config={"username":"SYNTHETIC_LOGIN_4931"}</script></html>',[],'SYNTHETIC_LOGIN_4931'],
 ]as const)('withholds raw exports and never emits the %s inspection material',(_kind,markup,metadata,secret)=>{
  const safe=sanitizeAgentObservation(raw(markup,[...metadata]));expect(agentPdfSourceAllowed(safe)).toBe(false);expect(agentPageSourceAllowed(safe)).toBe(false);expect(Object.hasOwn(safe,'rawExportInspection')).toBe(false);expect(JSON.stringify(safe)).not.toContain(secret);expect(JSON.stringify(safe)).not.toContain('<script>');expect(agentClipboardUrlAllowed(safe)).toBe(true);
 });
 it.each(['username','user_id','login','usuário'])('redacts labeled %s in visible text without relying on fields',label=>{
  const secret='synthetic-login-orchid-947';
  const source=raw('<html><body>Public receipt</body></html>');
  source.text=`${label}: ${secret}`;
  const safe=sanitizeAgentObservation(source);
  expect(safe.text).not.toContain(secret);expect(safe.privacy.textRedacted).toBe(true);
  expect(safe.privacy.imageBlocked).toBe(true);expect(agentPageSourceAllowed(safe)).toBe(false);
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
