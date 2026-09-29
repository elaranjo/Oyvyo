import { spawn, type ChildProcess } from 'child_process';
import fs from 'fs';
import path from 'path';
import net from 'net';
import { randomBytes } from 'crypto';

/** Private, app-owned llama.cpp worker. The image is sent only to loopback. */
export class LocalVisionServer {
  private child?: ChildProcess;
  private starting?: Promise<void>;
  private endpoint?: string;
  private readonly key = randomBytes(24).toString('hex');
  private generation = 0;
  private lastError = '';

  constructor(private readonly options: { modelPath: string; projectorPath: string; executable?: string; requireBundledRuntime?: boolean }) {}

  public get ready(): boolean { return Boolean(this.child && this.endpoint); }

  private executable(): string {
    const filename = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';
    // Packaged builds must use the runtime shipped inside the application.
    // Looking at PATH or Homebrew here made end users install llama.cpp by hand.
    if (process.resourcesPath) {
      const bundled = path.join(process.resourcesPath, 'bin', filename);
      if (fs.existsSync(bundled)) return bundled;
      if (this.options.requireBundledRuntime) {
        throw new Error('Runtime visual não foi incluído neste pacote do Oyvyo. Recrie o instalador com o runtime llama.cpp empacotado.');
      }
    }
    const candidates = [
      this.options.executable, process.env.OYVYO_LLAMA_SERVER,
      path.resolve(__dirname, '../../bin', filename),
      ...((process.env.PATH ?? '').split(path.delimiter).map(dir => path.join(dir, filename))),
      '/opt/homebrew/bin/llama-server', '/usr/local/bin/llama-server',
    ];
    const found = candidates.find(file => file && fs.existsSync(file));
    if (!found) throw new Error('Runtime visual indisponível: instale llama.cpp ou configure OYVYO_LLAMA_SERVER. O modelo de texto não substitui a visão.');
    return found;
  }

  public async start(): Promise<void> {
    if (this.ready) return;
    if (this.starting) return this.starting;
    this.starting = this.launch().finally(() => { this.starting = undefined; });
    return this.starting;
  }

  private async launch(): Promise<void> {
    const generation = this.generation;
    for (const file of [this.options.modelPath, this.options.projectorPath]) {
      if (!fs.existsSync(file)) throw new Error(`Modelo visual incompleto: ${path.basename(file)}. Baixe ShowUI pelo painel de modelos.`);
    }
    const executable = this.executable();
    const port = await new Promise<number>((resolve, reject) => {
      const server = net.createServer();
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const port = (server.address() as net.AddressInfo).port;
        server.close(err => err ? reject(err) : resolve(port));
      });
    });
    if (generation !== this.generation) throw new Error('Inicialização visual cancelada.');
    const endpoint = `http://127.0.0.1:${port}`;
    this.lastError = '';
    const child = spawn(executable, [
      '--model', this.options.modelPath, '--mmproj', this.options.projectorPath,
      '--host', '127.0.0.1', '--port', String(port), '--api-key', this.key,
      '--ctx-size', '4096', '--parallel', '1', '--jinja',
    ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    this.child = child;
    child.stdout?.on('data', () => {});
    child.stderr?.on('data', chunk => { this.lastError = (this.lastError + String(chunk)).slice(-3000); });
    child.on('error', error => { this.lastError = error.message; });
    child.on('exit', () => {
      if (this.child === child) { this.child = undefined; this.endpoint = undefined; }
    });
    try {
      const deadline = Date.now() + 90_000;
      while (Date.now() < deadline && generation === this.generation) {
        if (child.exitCode !== null || child.signalCode !== null || !child.pid) throw new Error(this.lastError || 'Worker visual encerrou.');
        try {
          const res = await fetch(`${endpoint}/health`, { signal: AbortSignal.timeout(1000) });
          if (res.ok) { this.endpoint = endpoint; return; }
        } catch { /* Worker is still loading weights. */ }
        await new Promise(resolve => setTimeout(resolve, 200));
      }
      throw new Error('Tempo limite ou cancelamento ao carregar ShowUI.');
    } catch (error) {
      await this.stop();
      throw error;
    }
  }

  public async analyze(image: string, prompt: string): Promise<string> {
    if (!image) throw new Error('Screenshot vazio: não é possível fazer análise visual.');
    await this.start();
    const res = await fetch(`${this.endpoint}/v1/chat/completions`, {
      method: 'POST', signal: AbortSignal.timeout(90_000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.key}` },
      body: JSON.stringify({
        messages: [{ role: 'user', content: [
          { type: 'image_url', image_url: { url: `data:image/png;base64,${image}` } },
          { type: 'text', text: prompt },
        ] }], temperature: 0, max_tokens: 256, stream: false,
      }),
    });
    if (!res.ok) throw new Error(`Inferência visual falhou (HTTP ${res.status}): ${(await res.text()).slice(0, 400)}`);
    const data = await res.json() as { choices?: { message?: { content?: string } }[] };
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new Error('ShowUI não retornou uma observação visual.');
    return content;
  }

  public async stop(): Promise<void> {
    this.generation++;
    const child = this.child;
    this.child = undefined;
    this.endpoint = undefined;
    if (!child || !child.pid || child.exitCode !== null || child.signalCode !== null) return;
    await new Promise<void>(resolve => {
      const timer = setTimeout(() => { child.kill('SIGKILL'); }, 2000);
      child.once('exit', () => { clearTimeout(timer); resolve(); });
      child.kill('SIGTERM');
    });
  }
}
