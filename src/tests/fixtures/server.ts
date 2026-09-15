import http from 'http';
import fs from 'fs';
import path from 'path';

export interface TestServer {
  server: http.Server;
  url: string;
  close: () => Promise<void>;
}

export async function startTestServer(): Promise<TestServer> {
  const fixturePath = path.join(__dirname, 'complex_page.html');
  const fixtureContent = fs.existsSync(fixturePath)
    ? fs.readFileSync(fixturePath, 'utf8')
    : '<html><body><button id="regular-btn">Regular Button</button></body></html>';

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(fixtureContent);
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address() as { port: number };
  const url = `http://127.0.0.1:${address.port}`;

  return {
    server,
    url,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
