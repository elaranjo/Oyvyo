import { describe, expect, it } from 'vitest';
import { isAgentNativePageArtifactSafe } from '../tools/native_page_privacy';

const html = (value: string) => Buffer.from('<!doctype html><html><body>' + value + '</body></html>');
const mhtml = (...parts: Array<{ type: string; body: string; encoding?: string }>) => Buffer.from(
  'From: <Saved by Blink>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/related; boundary="oyvyo-test"\r\n\r\n' +
  parts.map(part => '--oyvyo-test\r\nContent-Type: ' + part.type + '\r\n' + (part.encoding ? 'Content-Transfer-Encoding: ' + part.encoding + '\r\n' : '') + '\r\n' + part.body + '\r\n').join('') +
  '--oyvyo-test--\r\n'
);

describe('agent native page artifact privacy', () => {
  it('accepts a complete public HTML document', () => {
    expect(isAgentNativePageArtifactSafe('HTMLOnly', html('Public receipt 37'), [])).toBe(true);
  });

  it.each([
    ['credential in captured markup', html('api_token=synthetic-export-secret')],
    ['unlabelled payment card in captured markup', html('Payment number 4111111111111111')],
    ['unlabelled phone in captured markup', html('Contact (11) 91234-5678')],
    ['unlabelled CNPJ in captured markup', html('CNPJ 04.252.011/0001-10')],
    ['unlabelled IBAN in captured markup', html('IBAN GB82 WEST 1234 5698 7654 32')],
    ['formatted US SSN in captured markup', html('SSN 123-45-6789')],
    ['executable inline script', html('<script>window.receipt = "public"</script>')],
    ['inline event handler', html('<button onclick="window.open(\'https://example.test\')">Continue</button>')],
    ['remote stylesheet reference', html('<link rel="stylesheet" href="https://example.test/theme.css">')],
    ['entity-encoded executable URL', html('<a href="java&#x73;cript:alert(1)">Continue</a>')],
    ['entity-encoded sensitive value', html('<p>api&#95;token=synthetic-export-secret</p>')],
    ['raster or embedded media element', html('<img src="receipt.png"><p>Public receipt</p>')],
    ['CSS resource URL', html('<style>.receipt { background: url(https://example.test/image.png) }</style>')],
    ['custom element with uninspectable rendering', html('<private-receipt>Public receipt</private-receipt>')],
  ])('rejects %s in the actual page artifact', (_case, document) => {
    expect(isAgentNativePageArtifactSafe('HTMLOnly', document, [])).toBe(false);
  });

  it('accepts a locally linked stylesheet with inspectable non-loading CSS', () => {
    expect(isAgentNativePageArtifactSafe('HTMLComplete', html('<link rel="stylesheet" href="receipt_files/theme.css"><style>.receipt{color:green}</style>'), [
      { name: 'receipt_files/theme.css', content: Buffer.from('.receipt { color: green }') },
    ])).toBe(true);
  });

  it('accepts an HTMLComplete document with fully inspected text resources', () => {
    expect(isAgentNativePageArtifactSafe('HTMLComplete', html('<link rel="stylesheet" href="receipt_files/style.css"><p>Public receipt 37</p>'), [
      { name: 'receipt_files/style.css', content: Buffer.from('.receipt { color: green }') },
      { name: 'receipt_files/description.txt', content: Buffer.from('Public receipt') },
    ])).toBe(true);
  });

  it.each([
    ['resource outside the inspection budget', [{ content: undefined }]],
    ['credential in a related stylesheet', [{ name: 'receipt_files/style.css', content: Buffer.from('.x{--access_token:synthetic-export-secret}') }]],
    ['uninspected CSS import', [{ name: 'receipt_files/style.css', content: Buffer.from('@import "https://example.test/private.css";') }]],
    ['escaped CSS import', [{ name: 'receipt_files/style.css', content: Buffer.from('@\\69mport "https://example.test/private.css";') }]],
    ['escaped CSS URL function', [{ name: 'receipt_files/style.css', content: Buffer.from('.x{background:u\\72l(https://example.test/private.png)}') }]],
    ['executable JavaScript resource', [{ name: 'receipt_files/app.js', content: Buffer.from('window.receipt = "public";') }]],
    ['binary resource', [{ content: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00]) }]],
  ])('rejects an HTMLComplete bundle with %s', (_case, resources) => {
    expect(isAgentNativePageArtifactSafe('HTMLComplete', html('Public receipt'), resources)).toBe(false);
  });

  it('parses and scans text parts from MHTML instead of trusting the archive header', () => {
    expect(isAgentNativePageArtifactSafe('MHTML', mhtml({ type: 'text/html', body: '<html>Public receipt</html>' }), [])).toBe(true);
    expect(isAgentNativePageArtifactSafe('MHTML', mhtml(
      { type: 'text/html', body: '<html>Public receipt</html>' },
      { type: 'text/css', body: '.x{content:"csrf=synthetic-export-secret"}' },
    ), [])).toBe(false);
    const sensitiveHeader = Buffer.from('From: <Saved by Blink>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/related; boundary="oyvyo-test"\r\n\r\n' +
      '--oyvyo-test\r\nContent-Type: text/html\r\nContent-Location: https://example.test/page?access_token=synthetic-export-secret\r\n\r\n<html>Public</html>\r\n--oyvyo-test--\r\n');
    expect(isAgentNativePageArtifactSafe('MHTML', sensitiveHeader, [])).toBe(false);
    expect(isAgentNativePageArtifactSafe('MHTML', mhtml(
      { type: 'application/javascript', body: 'window.receipt = "public";' },
    ), [])).toBe(false);
  });

  it.each([
    ['duplicate outer Content-Type', Buffer.from('From: <Saved by Blink>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/related; boundary="oyvyo-test"\r\nContent-Type: text/html\r\n\r\n--oyvyo-test\r\nContent-Type: text/html\r\n\r\n<html>Public</html>\r\n--oyvyo-test--\r\n')],
    ['duplicate part transfer encoding', Buffer.from('From: <Saved by Blink>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/related; boundary="oyvyo-test"\r\n\r\n--oyvyo-test\r\nContent-Type: text/html\r\nContent-Transfer-Encoding: 7bit\r\nContent-Transfer-Encoding: base64\r\n\r\nPGh0bWw+UHVibGljPC9odG1sPg==\r\n--oyvyo-test--\r\n')],
  ])('rejects MHTML with %s', (_case, document) => {
    expect(isAgentNativePageArtifactSafe('MHTML', document, [])).toBe(false);
  });

  it.each([
    ['binary archive part', mhtml({ type: 'image/png', body: 'iVBORw0KGgo=', encoding: 'base64' })],
    ['unsupported archive encoding', mhtml({ type: 'text/html', body: '<html>Public</html>', encoding: 'x-unknown' })],
    ['malformed MIME boundary', Buffer.from('MIME-Version: 1.0\r\nContent-Type: multipart/related; boundary=x\r\n\r\nnot-an-archive')],
  ])('rejects MHTML with %s', (_case, document) => {
    expect(isAgentNativePageArtifactSafe('MHTML', document, [])).toBe(false);
  });
});
