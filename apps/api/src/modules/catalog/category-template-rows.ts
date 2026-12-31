import { slugify } from '../../common/http/slugify.js';
import type { StoreType } from '../stores/store-provisioning.service.js';
import type { NewCategory } from './categories/repositories/categories.repository.js';
import { CATEGORY_TEMPLATES } from './category-templates.js';

/** The starting categories, option groups and fields of a store type. */
export function categoryTemplateRows(storeType: StoreType): NewCategory[] {
  return CATEGORY_TEMPLATES[storeType].map((template, index) => ({
    name: template.name,
    slug: slugify(template.name),
    position: index,
    suggestedOptionGroups: template.suggestedOptionGroups,
    attributeFields: template.attributeFields,
  }));
}
