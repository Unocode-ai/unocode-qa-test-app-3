import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const apiUrl = process.env.API_URL;
if (!apiUrl) {
  console.error('API_URL is required (base URL of the api service)');
  process.exit(1);
}
const port = Number(process.env.WEB_PORT ?? 5173);
const app = express();

// same-origin proxy so the browser only talks to the web service
app.use('/api', express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
  try {
    const upstream = await fetch(new URL(req.url, apiUrl), {
      method: req.method,
      headers: { 'content-type': req.headers['content-type'] ?? 'application/json', authorization: req.headers.authorization ?? '' },
      body: ['GET', 'HEAD'].includes(req.method) || !Buffer.isBuffer(req.body) || req.body.length === 0 ? undefined : req.body,
    });
    res.status(upstream.status).type(upstream.headers.get('content-type') ?? 'application/json').send(Buffer.from(await upstream.arrayBuffer()));
  } catch {
    res.status(502).json({ error: 'api_unreachable' });
  }
});

app.use(express.static(path.join(path.dirname(fileURLToPath(import.meta.url)), 'public')));
app.listen(port, () => console.log(`web on :${port}`));
