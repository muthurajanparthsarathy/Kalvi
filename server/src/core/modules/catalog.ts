import { prisma } from '../../db/prisma.js';
import { registry } from './registry.js';

/** Mirror registered module manifests into module_catalog (pricing defaults, identity). */
export async function syncModuleCatalog(): Promise<void> {
  for (const m of registry.modules()) {
    const data = {
      name: m.name,
      shortName: m.shortName,
      description: m.description,
      color: m.color,
      icon: m.icon,
      pricingModel: m.pricing.model,
      unitPrice: m.pricing.unitPrice,
      built: m.built,
      sortOrder: m.sortOrder,
    };
    await prisma.moduleCatalog.upsert({ where: { key: m.key }, create: { key: m.key, ...data }, update: data });
  }
}
