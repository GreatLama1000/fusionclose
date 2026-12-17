import type { IncomingMessage, ServerResponse } from 'node:http';
import { AppError, badRequest, notFound } from '../errors';
import { CommandCenterService } from '../services/commandCenterService';
import { EngagementConfigService } from '../services/engagementConfigService';
import { FsliMappingService } from '../services/fsliMappingService';
import { LegalEntityService } from '../services/legalEntityService';
import { TrialBalanceService } from '../services/trialBalanceService';
import { WorkspaceService } from '../services/workspaceService';

/**
 * Thin HTTP adapter: parse → call a service → serialise. No business rules here.
 * Base path /api/v1, per docs/design/LLD.md §5.
 * NOTE: no authentication yet — put the JWT check in `handle` before routing.
 */

const entities = new LegalEntityService();
const configs = new EngagementConfigService();
const commandCenter = new CommandCenterService();
const workspace = new WorkspaceService();
const trialBalances = new TrialBalanceService();
const fsliMappings = new FsliMappingService();

const MAX_BODY = 5 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
    chunks.push(c as Buffer);
  }
  if (!chunks.length) return undefined;
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw badRequest('Body is not valid JSON');
  }
}

function send(res: ServerResponse, status: number, body?: unknown) {
  if (body === undefined) {
    res.writeHead(status).end();
    return;
  }
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
}

async function route(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://localhost');

  // My Workspace: every client and its periods (not scoped to one period)
  if (url.pathname === '/api/v1/workspace') {
    if ((req.method ?? 'GET') === 'GET') return send(res, 200, await workspace.listTenants());
    throw new AppError(405, 'METHOD_NOT_ALLOWED', `${req.method} is not supported here`);
  }

  // everything else is scoped to one project period: /api/v1/periods/:periodId/(entities|configs|summary)
  const m = /^\/api\/v1\/periods\/([^/]+)\/(entities|configs|summary|logo|trial-balances|tenant-periods|fsli-mapping)(?:\/([^/]+))?$/.exec(url.pathname);
  if (!m) throw notFound('No such route');
  const [, periodId, resource, rawCode] = m;
  if (!UUID.test(periodId)) throw badRequest('Period id must be a UUID');
  const code = rawCode ? decodeURIComponent(rawCode) : undefined;
  const method = req.method ?? 'GET';

  if (resource === 'logo' && !code && method === 'GET') {
    const logo = await workspace.getLogo(periodId);
    res.writeHead(200, {
      'Content-Type': logo.mime,
      'Content-Length': logo.data.length,
      // the URL carries a fingerprint of the image, so a cached copy is never stale
      'Cache-Control': 'private, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
      // an SVG opened directly in a tab must not run anything
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    });
    res.end(logo.data);
    return;
  }
  // trial balance master: GET list (?leCode=&tbPeriod=&include=lines), PUT create-or-replace, GET / DELETE one by tb id
  if (resource === 'trial-balances') {
    if (!code) {
      if (method === 'GET') {
        return send(res, 200, await trialBalances.list(periodId, {
          leCode: url.searchParams.get('leCode') ?? undefined,
          tbPeriod: url.searchParams.get('tbPeriod') ?? undefined,
        }, url.searchParams.get('include') === 'lines'));
      }
      if (method === 'PUT') return send(res, 200, await trialBalances.save(periodId, await readJson(req)));
    } else {
      if (method === 'GET') return send(res, 200, await trialBalances.get(periodId, code));
      if (method === 'DELETE') return void (await trialBalances.remove(periodId, code), send(res, 204));
    }
  }
  // FSLI mapping screen: GET ?framework=US_GAAP|IFRS loads it, PUT saves it
  if (resource === 'fsli-mapping' && !code) {
    if (method === 'GET') return send(res, 200, await fsliMappings.load(periodId, url.searchParams.get('framework') ?? 'US_GAAP'));
    if (method === 'PUT') return send(res, 200, await fsliMappings.save(periodId, await readJson(req)));
  }
  if (resource === 'tenant-periods' && !code && method === 'GET') {
    return send(res, 200, await trialBalances.tenantPeriods(periodId));
  }
  if (resource === 'summary' && !code && method === 'GET') {
    return send(res, 200, await commandCenter.setupSummary(periodId));
  }
  if (resource === 'configs' && !code) {
    if (method === 'GET') return send(res, 200, await configs.list(periodId));
    if (method === 'PUT') return send(res, 200, await configs.save(periodId, await readJson(req)));
  }
  if (resource === 'configs' && code && method === 'DELETE') {
    return void (await configs.remove(periodId, code), send(res, 204));
  }
  if (resource === 'entities') {
    if (!code) {
      if (method === 'GET') return send(res, 200, await entities.list(periodId));
      if (method === 'POST') return send(res, 201, await entities.create(periodId, await readJson(req)));
    } else if (code === 'import') {
      if (method === 'POST') return send(res, 200, await entities.importMany(periodId, await readJson(req)));
    } else {
      if (method === 'PATCH') return send(res, 200, await entities.update(periodId, code, await readJson(req)));
      if (method === 'DELETE') return void (await entities.remove(periodId, code), send(res, 204));
    }
  }
  throw new AppError(405, 'METHOD_NOT_ALLOWED', `${method} is not supported here`);
}

export async function handle(req: IncomingMessage, res: ServerResponse) {
  try {
    await route(req, res);
  } catch (e) {
    if (e instanceof AppError) {
      send(res, e.status, { error: { code: e.code, message: e.message, details: e.details } });
    } else {
      console.error(e); // full detail stays in the log; the client gets nothing about SQL or internals
      send(res, 500, { error: { code: 'INTERNAL', message: 'Something went wrong' } });
    }
  }
}
