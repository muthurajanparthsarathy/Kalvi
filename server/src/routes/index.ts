import { Router } from 'express';
import { apiRouters } from '../app.js';
import { registry } from '../core/modules/registry.js';
import { requireCollege, requireModule } from '../middleware/guards.js';
import { platformRouter } from './platform.js';
import { collegeRouter } from './college.js';
import { peopleRouter } from './people.js';
import { regulationsRouter } from './regulations.js';
import { calendarRouter } from './calendar.js';

let registered = false;

/** Feature routers, mounted under /api by createApp(). */
export function registerRoutes(): void {
  if (registered) return;
  registered = true;
  // Module public routes (email links) must come before tenant-only routers.
  for (const m of registry.all()) {
    if (m.publicRouter) apiRouters.push({ path: `/${m.publicRouter.path}`, router: m.publicRouter.router() });
  }
  apiRouters.push({ path: '/platform', router: platformRouter });
  // Module app routes: /api/<key>/* — tenant + module gated; permissions per route.
  for (const m of registry.all()) {
    if (!m.router) continue;
    const r = Router();
    r.use(requireCollege, requireModule(m.key), m.router());
    apiRouters.push({ path: `/${m.key}`, router: r });
  }
  apiRouters.push({ path: '', router: collegeRouter });
  apiRouters.push({ path: '', router: peopleRouter });
  apiRouters.push({ path: '', router: regulationsRouter });
  apiRouters.push({ path: '', router: calendarRouter });
}
