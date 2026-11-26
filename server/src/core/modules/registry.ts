import { readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { logger } from '../../lib/logger.js';
import type { Action, HookContext, ModuleHooks, ModuleManifest } from './types.js';

/**
 * Module registry. Manifests are discovered from src/modules/<key>/manifest.(ts|js)
 * at boot — the core never imports a module directly, so adding a module is
 * "drop a folder in", with no core change.
 */
const manifests = new Map<string, ModuleManifest>();
let loaded = false;

export async function loadModules(): Promise<void> {
  if (loaded) return;
  const here = dirname(fileURLToPath(import.meta.url));
  const modulesDir = join(here, '..', '..', 'modules');
  const dirs = readdirSync(modulesDir, { withFileTypes: true }).filter((d) => d.isDirectory());
  for (const d of dirs) {
    const candidates = ['manifest.ts', 'manifest.js'].map((f) => join(modulesDir, d.name, f));
    const file = candidates.find((f) => existsSync(f));
    if (!file) continue;
    const mod = (await import(pathToFileURL(file).href)) as { manifest?: ModuleManifest; default?: ModuleManifest };
    const m = mod.manifest ?? mod.default;
    if (!m) {
      logger.warn({ dir: d.name }, 'module folder without a manifest export');
      continue;
    }
    manifests.set(m.key, m);
  }
  loaded = true;
  logger.info({ modules: [...manifests.keys()] }, 'modules registered');
}

export const registry = {
  all(): ModuleManifest[] {
    return [...manifests.values()].sort((a, b) => a.sortOrder - b.sortOrder);
  },
  /** Subscribable modules (everything except core). */
  modules(): ModuleManifest[] {
    return registry.all().filter((m) => !m.core);
  },
  get(key: string): ModuleManifest | undefined {
    return manifests.get(key);
  },
  must(key: string): ModuleManifest {
    const m = manifests.get(key);
    if (!m) throw new Error(`Unknown module ${key}`);
    return m;
  },
  /**
   * A module that can be sold and billed. "Coming soon" ones (built: false) may sit in a plan, but are never switched
   * on for a college, quoted, counted in the annual value or invoiced.
   */
  released(key: string): boolean {
    const m = manifests.get(key);
    return !!m && !m.core && m.built;
  },
  /** All permission keys "module.resource.action" for the given modules (core always included). */
  permissionKeys(moduleKeys?: string[]): string[] {
    const keys: string[] = [];
    for (const m of registry.all()) {
      if (moduleKeys && !m.core && !moduleKeys.includes(m.key)) continue;
      for (const r of m.resources) for (const a of r.actions) keys.push(`${m.key}.${r.key}.${a}`);
    }
    return keys;
  },
  resource(moduleKey: string, resourceKey: string) {
    return manifests.get(moduleKey)?.resources.find((r) => r.key === resourceKey);
  },
  isApplicable(moduleKey: string, resourceKey: string, action: Action): boolean {
    return !!registry.resource(moduleKey, resourceKey)?.actions.includes(action);
  },
  async emit<K extends keyof ModuleHooks>(hook: K, ctx: HookContext, ...args: unknown[]): Promise<void> {
    for (const m of registry.all()) {
      const fn = m.hooks?.[hook] as ((c: HookContext, ...a: unknown[]) => Promise<void>) | undefined;
      if (!fn) continue;
      try {
        await fn(ctx, ...args);
      } catch (err) {
        logger.error({ err, module: m.key, hook }, 'module hook failed');
      }
    }
  },
};
