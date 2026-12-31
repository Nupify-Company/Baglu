import { categories } from '../../database/schema/index.js';
import { slugify } from '../../common/http/slugify.js';
import type { TenantTransaction } from '../tenancy/tenant-database.service.js';
import type { StoreType } from '../stores/store-provisioning.service.js';
import { CATEGORY_TEMPLATES } from './category-templates.js';

/** Creates the starting categories of a store type. Runs inside the caller's transaction. */
export async function applyCategoryTemplate(
  tx: TenantTransaction,
  storeId: string,
  storeType: StoreType,
): Promise<void> {
  const templates = CATEGORY_TEMPLATES[storeType];
  await tx.insert(categories).values(
    templates.map((template, index) => ({
      storeId,
      name: template.name,
      slug: slugify(template.name),
      position: index,
      suggestedOptionGroups: template.suggestedOptionGroups,
      attributeFields: template.attributeFields,
    })),
  );
}
