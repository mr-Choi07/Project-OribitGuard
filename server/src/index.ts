import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { config } from './config.ts';
import { initStore, store } from './store/index.ts';
import { api } from './routes/api.ts';
import { HttpError, refreshTle } from './services/satellites.ts';
import { reassessSatellite, syncConjunctions } from './services/conjunctions.ts';

const app = express();
app.set('trust proxy', 1);
app.use(cors());
app.use(express.json({ limit: '32kb' }));

// 외부 공개용: WEB_DIR(웹 빌드 폴더)가 있으면 화면까지 같은 주소로 내보낸다.
// 화면 주소(/satellites 등)와 API 주소가 겹치므로 공개 모드의 API는 /api 아래로 호출한다.
const webDir = process.env.WEB_DIR ? path.resolve(process.env.WEB_DIR) : '';
if (webDir && fs.existsSync(path.join(webDir, 'index.html'))) {
  // 앱 번들(4MB대)을 압축해서 보낸다. 외부 터널로 열면 압축 여부가 로딩 시간을 좌우한다. 첫 요청 때 한 번 압축해 메모리에 둔다.
  const packed = new Map<string, { enc: 'br' | 'gzip'; body: Buffer; type: string }>();
  const TYPES: Record<string, string> = { '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.html': 'text/html', '.svg': 'image/svg+xml' };
  app.use((req, res, next) => {
    if (req.method !== 'GET') return next();
    const rel = decodeURIComponent(req.path);
    const type = TYPES[path.extname(rel)];
    const accept = String(req.headers['accept-encoding'] ?? '');
    const enc = accept.includes('br') ? 'br' : accept.includes('gzip') ? 'gzip' : null;
    const file = path.join(webDir, rel);
    if (!type || !enc || !file.startsWith(webDir) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return next();
    const key = `${enc}:${rel}`;
    let hit = packed.get(key);
    if (!hit) {
      const raw = fs.readFileSync(file);
      const body = enc === 'br' ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } }) : zlib.gzipSync(raw, { level: 9 });
      hit = { enc, body, type };
      packed.set(key, hit);
    }
    res.set({ 'Content-Type': `${hit.type}; charset=utf-8`, 'Content-Encoding': hit.enc, 'Cache-Control': 'public, max-age=3600', Vary: 'Accept-Encoding' });
    res.send(hit.body);
  });
  app.use(express.static(webDir, { index: false, maxAge: '1h' }));
  app.use((req, res, next) => {
    // 브라우저 주소창 이동(Accept: text/html)만 화면으로 보낸다. 앱의 API 호출은 그대로 통과
    if (req.method === 'GET' && !req.path.startsWith('/api') && req.headers.accept?.includes('text/html')) {
      res.sendFile(path.join(webDir, 'index.html'));
      return;
    }
    next();
  });
  console.log(`[web] 웹 화면 제공: ${webDir}`);
}
app.use('/api', api);
app.use('/', api);

app.use((req, _res, next) => next(new HttpError(404, '존재하지 않는 경로입니다', 'NOT_FOUND')));
// eslint-disable-next-line no-unused-vars
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const known = err instanceof HttpError;
  const status = known ? err.status : 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: { code: known ? err.code ?? 'ERROR' : 'INTERNAL', message: known ? err.message : '서버 오류가 발생했습니다' } });
});

// 배치: TLE 자동 갱신 → SOCRATES 동기화 (OG-F-006, 008)
async function batch(): Promise<void> {
  try {
    const sats = config.demoMode ? [] : await store.find('TB_SATELLITE');
    const norads = new Map<string, boolean>();
    for (const s of sats) {
      try {
        if (norads.has(s.NORAD_ID)) continue;
        const { changed, sat } = await refreshTle(s);
        norads.set(s.NORAD_ID, changed);
        if (changed) await reassessSatellite(sat);
      } catch (e) {
        console.warn(`[batch] TLE refresh failed (${s.NORAD_ID}):`, (e as Error).message);
      }
    }
    const r = await syncConjunctions();
    console.log('[batch] sync done', r);
  } catch (e) {
    console.warn('[batch] sync failed:', (e as Error).message);
  }
}

const kind = await initStore();
app.listen(config.port, () => {
  console.log(`OrbitGuard API on :${config.port} (store=${kind}, devAuth=${config.allowDevAuth})`);
});
if (config.syncOnStart) setTimeout(batch, 2000);
setInterval(batch, config.syncIntervalHours * 3600 * 1000).unref();
