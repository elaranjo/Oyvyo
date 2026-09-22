export interface LayaArtifact {
  path: string;
  sizeBytes: number;
  sha256: string;
}

export interface LayaModelManifest {
  id: string;
  checkpoint: string;
  revision: string;
  license: string;
  adapterPackage: string;
  adapterVersion: string;
  artifacts: readonly LayaArtifact[];
}

/** Pinned ONNX bundle metadata; no model bytes are shipped in the application. */
export const LAYA_ENGLISH_MANIFEST: LayaModelManifest = Object.freeze({
  id: 'laya-english',
  checkpoint: 'receptron/laya-onnx',
  revision: '68f27dfe5a27a54fb2b1fefc432f43f972e90868',
  license: 'Apache-2.0',
  adapterPackage: '@receptron/laya',
  adapterVersion: '0.1.2',
  artifacts: Object.freeze([
    { path: 'laya.onnx', sizeBytes: 3807291, sha256: 'a874eb254b58b0fcb1e7ad56fbb188c29d64e08c9a46b689433e1f52c66dba1e' },
    { path: 'laya.onnx.data', sizeBytes: 1685258240, sha256: '487746363a8da57bcadb4345352997d22a0fb90d70aa22c6856668d023242aba' },
    { path: 'laya_config.json', sizeBytes: 369, sha256: '5049005dc6ae3ca5e82cc7d85c421357d5c543817300c8e8c5281ddbc69bb561' },
    { path: 'tokenizer/tokenizer.json', sizeBytes: 3583228, sha256: '6c8aaa9a542084f2457eab775d4eeb51f92a70c0fd9de28d5edb0ddec3c08d30' },
    { path: 'tokenizer/tokenizer_config.json', sizeBytes: 308, sha256: '50044de60daaa73df97d262e15a40d4faf0160e7d742df64b377877a1320dd12' },
  ]),
});

export function validateLayaManifest(manifest: LayaModelManifest): void {
  if (!manifest.id || !manifest.checkpoint || !/^[a-f0-9]{40}$/.test(manifest.revision)) throw new Error('Invalid Laya manifest identity');
  if (!manifest.license || !manifest.adapterPackage || !/^\d+\.\d+\.\d+$/.test(manifest.adapterVersion)) throw new Error('Invalid Laya manifest metadata');
  if (!manifest.artifacts.length) throw new Error('Laya manifest has no artifacts');
  for (const artifact of manifest.artifacts) {
    if (!artifact.path || !Number.isSafeInteger(artifact.sizeBytes) || artifact.sizeBytes <= 0 || !/^[a-f0-9]{40,64}$/.test(artifact.sha256)) {
      throw new Error(`Invalid Laya artifact metadata: ${artifact.path}`);
    }
  }
}
