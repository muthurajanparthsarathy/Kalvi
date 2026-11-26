import { z } from 'zod';
import type { ModuleHooks, ModuleManifest, ResourceDef, RoleTemplateDef, WidgetProvider } from './types.js';

/**
 * Helper for registered-but-not-yet-built modules. They contribute
 * permissions, widgets, roles and settings so the core can show them
 * (roles "waiting for a module", catalog, pricing) — screens are placeholders.
 */
export function stubManifest(def: {
  key: string;
  name: string;
  shortName: string;
  description: string;
  color: string;
  icon: string;
  pricing: ModuleManifest['pricing'];
  sortOrder: number;
  resources: ResourceDef[];
  roleTemplates: RoleTemplateDef[];
  terminologyKeys?: string[];
  hooks?: ModuleHooks;
  widgetProviders?: Record<string, WidgetProvider>;
}): ModuleManifest {
  const first = def.resources[0];
  const viewPerm = first ? `${def.key}.${first.key}.view` : `${def.key}.none.view`;
  return {
    ...def,
    built: false,
    widgets: [
      { id: `${def.key}.section`, title: def.name, permission: viewPerm, kind: 'section', order: def.sortOrder },
      { id: `${def.key}.agenda`, title: def.name, permission: viewPerm, kind: 'agenda', order: def.sortOrder },
    ],
    participationStates: [],
    terminologyKeys: def.terminologyKeys ?? [],
    settingsSchema: z.object({}),
    defaultSettings: {},
    notificationEvents: [],
    nav: [
      { label: 'Overview', href: `/m/${def.key}`, permission: viewPerm, audience: 'all' },
      // A People resource: the module's People page (who it's on for — people are added to the module there).
      ...(def.resources.some((r) => r.key === 'people') ? [{ label: 'People', href: `/m/${def.key}/people`, permission: `${def.key}.people.view` }] : []),
    ],
    widgetProviders: {
      // Registered modules show an honest section on Home until their screens ship.
      [`${def.key}.section`]: async (ctx) =>
        ctx.kind === 'STUDENT'
          ? {}
          : { section: { sub: def.shortName === def.name ? 'Enabled' : def.shortName, href: `/m/${def.key}`, empty: `${def.name} is on — ${def.description.toLowerCase()}. Its workspace screens arrive with the module release; roles and access are ready now.` } },
      ...(def.widgetProviders ?? {}),
    },
  };
}
