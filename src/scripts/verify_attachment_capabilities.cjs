// Real TS client and Rust worker, with a controlled loopback provider.
const assert = require('node:assert/strict');
const http = require('node:http');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { inflateSync } = require('node:zlib');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');

function probeColors(encoded) {
  const image = Buffer.from(encoded, 'base64');
  const width = image.readUInt32BE(16);
  const chunks = [];
  for (let pos = 8; pos + 12 <= image.length;) {
    const length = image.readUInt32BE(pos);
    if (image.toString('ascii', pos + 4, pos + 8) === 'IDAT')
      chunks.push(image.subarray(pos + 8, pos + 8 + length));
    pos += length + 12;
  }
  const pixels = inflateSync(Buffer.concat(chunks));
  return [44, 136, 228, 320].map((x) => {
    const offset = 96 * (width * 3 + 1) + 1 + x * 3;
    return ['red', 'green', 'blue'][pixels.subarray(offset, offset + 3).indexOf(255)];
  });
}

async function verify() {
  const calls = [];
  const server = http.createServer(async (request, response) => {
    try {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks));
      const last = body.messages.at(-1);
      const token = last.content.match(/token equal to ([0-9a-f]+)\./)?.[1];
      calls.push({ model: body.model, images: last.images?.length ?? 0 });
      if (body.model === 'offline') {
        response.writeHead(401);
        response.end();
        return;
      }
      let answer = {};
      if (token) answer = { token };
      else if (body.model === 'pixel-reader') {
        const [before, after] = last.images.map(probeColors);
        answer = {
          before_left: before[0],
          after_left: after[0],
          changed: before.join() !== after.join(),
          after_blue_count: after.filter((color) => color === 'blue').length,
          nonce: last.content.match(/Echo nonce '([^']+)'/)[1]
        };
      }
      response.end(JSON.stringify({ message: { content: JSON.stringify(answer) } }));
    } catch (error) {
      response.writeHead(400);
      response.end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const root = await mkdtemp(path.join(tmpdir(), 'oyvyo-attachment-proof-'));
  const client = new RustSidecarClient({
    executablePath: path.resolve('target/debug/oyvyo-agent'),
    env: { OYVYO_USER_DATA_DIR: root, OYVYO_OLLAMA_API_KEY: '', OLLAMA_API_KEY: '' }
  });
  const destination = {
    provider: 'ollama',
    model: 'text-reader',
    endpoint: 'http://127.0.0.1:' + server.address().port,
    profile_id: 'fixture',
    revision: 'attachment-selection'
  };
  try {
    await client.start();
    const text = await client.probeAttachmentCapability(destination, 'text');
    assert.equal(text.state, 'verified');
    assert.equal(calls[0].images, 0);
    const unknown = await client.probeAttachmentCapability(destination, 'visual');
    assert.equal(unknown.state, 'unknown');
    assert.equal(unknown.proof_id, null);
    const verified = await client.probeAttachmentCapability(
      { ...destination, model: 'pixel-reader' },
      'visual'
    );
    assert.equal(verified.state, 'verified');
    assert.notEqual(verified.fingerprint, text.fingerprint);
    assert.equal(calls.filter((c) => c.model === 'pixel-reader' && c.images === 2).length, 3);
    for (const provider of ['openai', 'anthropic', 'gemini', 'ollama']) {
      const native = await client.probeAttachmentCapability(
        { ...destination, provider, endpoint: provider === 'ollama' ? destination.endpoint : undefined },
        'native_pdf'
      );
      assert.equal(native.state, 'incompatible');
      assert.equal(native.proof_id, null);
    }
    assert.equal(calls.length, 5);
    await assert.rejects(
      client.probeAttachmentCapability({ ...destination, model: 'offline' }, 'text'),
      /401|auth/i
    );
    console.log(
      'Passed: independent text, visual proof, unknown, unsupported native PDF and failed authentication.'
    );
  } finally {
    await client.stop();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  }
}
verify().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
