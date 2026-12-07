// Local Electron smoke with synthetic files and the same sandboxed reader used by chat.
const assert = require('node:assert/strict');
const { mkdtemp, mkdir, readFile, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { app, nativeImage } = require('electron');
const { ChatAttachmentStore } = require('../../dist/attachments/store');
const { attachmentLimits } = require('../../dist/attachments/limits');
const { validateAttachmentImage, readAttachmentPdf } = require('../../dist/core/agent_pdf');

function makePdf(count) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count ' +
      count +
      ' /Kids [' +
      Array.from({ length: count }, (_, i) => 4 + i + ' 0 R').join(' ') +
      '] >>',
    '<< /Length 0 >>\nstream\n\nendstream',
    ...Array(count).fill('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 3 0 R >>')
  ];
  return pdfObjects(objects);
}

function mixedPdf() {
  const stream = (body) => '<< /Length ' + Buffer.byteLength(body) + ' >>\nstream\n' + body + '\nendstream';
  const page = (contents) =>
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources ' +
    '<< /Font << /F 6 0 R >> /XObject << /Picture 7 0 R >> >> /Contents ' +
    contents +
    ' 0 R >>';
  return pdfObjects([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 3 /Kids [3 0 R 4 0 R 5 0 R] >>',
    page(8),
    page(9),
    page(10),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceRGB ' +
      '/BitsPerComponent 8 /Filter /ASCIIHexDecode /Length 7 >>\nstream\nFF0000>\nendstream',
    stream('BT /F 10 Tf 5 80 Td (Ficha) Tj ET'),
    stream('BT /F 10 Tf 5 80 Td (Code AB19) Tj ET q 50 0 0 50 0 0 cm /Picture Do Q'),
    stream('q 100 0 0 100 0 0 cm /Picture Do Q')
  ]);
}

function pdfObjects(objects) {
  let output = '%PDF-1.7\n';
  const offsets = [0];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(output));
    output += i + 1 + ' 0 obj\n' + body + '\nendobj\n';
  });
  const xref = Buffer.byteLength(output);
  output += 'xref\n0 ' + offsets.length + '\n0000000000 65535 f \n';
  for (const offset of offsets.slice(1)) output += String(offset).padStart(10, '0') + ' 00000 n \n';
  return Buffer.from(
    output + 'trailer\n<< /Root 1 0 R /Size ' + offsets.length + ' >>\nstartxref\n' + xref + '\n%%EOF'
  );
}

async function run(root) {
  const picture = nativeImage.createFromBitmap(Buffer.alloc(4 * 4 * 4, 255), { width: 4, height: 4 });
  const files = new Map([
    ['color.png', picture.toPNG()],
    ['color.jpg', picture.toJPEG(90)],
    ['text.txt', Buffer.from('Inscrição')],
    ['small.pdf', makePdf(attachmentLimits.pdfPages - 1)],
    ['large.pdf', makePdf(attachmentLimits.pdfPages + 1)],
    ['broken.pdf', Buffer.from('%PDF-1.7\nnot a document')]
  ]);
  for (const [name, data] of files) await writeFile(path.join(root, name), data);
  const store = new ChatAttachmentStore();
  const scope = { profileId: 'fixture', partition: 'temp', windowId: 'window-test', conversation: [] };
  const result = await store.select(
    scope,
    async () => [...files.keys()].map((n) => path.join(root, n)),
    () => true
  );
  assert.deepEqual(result.errors, [{ name: 'broken.pdf', reason: 'INVALID_PDF' }]);
  assert.deepEqual(
    result.files.map((f) => f.kind),
    ['png', 'jpeg', 'text', 'pdf', 'pdf']
  );
  assert.deepEqual(
    result.files.slice(-2).map((f) => f.pdf.readablePages),
    [255, 256]
  );
  assert.deepEqual(
    result.files.slice(-2).map((f) => f.pdf.pageCount),
    [255, 257]
  );
  assert.equal(await validateAttachmentImage(picture.toPNG(), 'png', Date.now() - 1), false);
  const source = mixedPdf();
  const all = await readAttachmentPdf(source);
  assert.equal(all.status, 'read');
  assert.equal(all.partial, false);
  assert.deepEqual(
    all.pages.map((p) => [p.number, p.text]),
    [
      [1, 'Ficha'],
      [2, 'Code AB19'],
      [3, '']
    ]
  );
  const raster = await readAttachmentPdf(source, { pages: [2, 3], render: true });
  assert.equal(raster.status, 'read');
  assert.equal(raster.partial, true);
  for (const page of raster.pages) {
    const image = nativeImage.createFromBuffer(Buffer.from(page.png, 'base64'));
    assert.deepEqual(image.getSize(), { width: 200, height: 200 });
    const pixels = image.toBitmap();
    // Native BGRA. The fixture's red square is present on both rendered pages.
    const offset = (180 * 200 + 20) * 4;
    assert.deepEqual([...pixels.subarray(offset, offset + 4)], [0, 0, 255, 255]);
  }
  const encrypted = await readFile(
    path.join(__dirname, '../tests/fixtures/attachments/password-protected.pdf')
  );
  assert.equal((await readAttachmentPdf(encrypted)).status, 'encrypted');
  assert.equal((await readAttachmentPdf(files.get('broken.pdf'))).status, 'unavailable');
  const limited = await readAttachmentPdf(files.get('large.pdf'));
  assert.equal(limited.pages.length, 256);
  assert.equal(limited.partial, true);
  assert.equal((await readAttachmentPdf(source, { pages: [4] })).status, 'page_unavailable');
  console.log(
    'Passed: PDF text provenance, mixed and scanned pages, rendered pixels, password and partial coverage.'
  );
  console.log(
    'Passed: local PNG/JPEG decoding, TXT, invalid PDF, 255/257-page coverage and expired deadline.'
  );
}

(async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'oyvyo-reader-'));
  await mkdir(path.join(root, 'profile'));
  app.setPath('userData', path.join(root, 'profile'));
  let code = 0;
  try {
    await app.whenReady();
    await run(root);
  } catch (error) {
    console.error(error);
    code = 1;
  } finally {
    await rm(root, { recursive: true, force: true });
    app.exit(code);
  }
})();
