import type {
  AttributeField,
  SuggestedOptionGroup,
} from '../../database/schema/categories.js';
import type { StoreType } from '../stores/store-provisioning.service.js';

export interface CategoryTemplate {
  name: string;
  suggestedOptionGroups: SuggestedOptionGroup[];
  attributeFields: AttributeField[];
}

const range = (from: number, to: number, step = 1) =>
  Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) =>
    String(from + i * step),
  );

const text = (key: string, label: string): AttributeField => ({
  key,
  label,
  type: 'text',
});

/**
 * Starting categories for each kind of store, with the option groups and
 * extra fields that usually go with them. They are only suggestions: the store
 * can edit or remove all of it.
 */
export const CATEGORY_TEMPLATES: Record<StoreType, CategoryTemplate[]> = {
  APPAREL_FOOTWEAR: [
    {
      name: 'Calçados',
      suggestedOptionGroups: [
        { name: 'Tamanho', kind: 'SIZE_BR', values: range(33, 46) },
        { name: 'Cor', kind: 'GENERIC', values: [] },
      ],
      attributeFields: [text('genero', 'Gênero'), text('material', 'Material')],
    },
    {
      name: 'Roupas',
      suggestedOptionGroups: [
        {
          name: 'Tamanho',
          kind: 'GENERIC',
          values: ['PP', 'P', 'M', 'G', 'GG'],
        },
        { name: 'Cor', kind: 'GENERIC', values: [] },
      ],
      attributeFields: [text('genero', 'Gênero'), text('material', 'Material')],
    },
    { name: 'Acessórios', suggestedOptionGroups: [], attributeFields: [] },
  ],
  ELECTRONICS: [
    {
      name: 'Eletrônicos',
      suggestedOptionGroups: [
        {
          name: 'Voltagem',
          kind: 'GENERIC',
          values: ['110V', '220V', 'Bivolt'],
        },
        { name: 'Cor', kind: 'GENERIC', values: [] },
      ],
      attributeFields: [
        text('modelo', 'Modelo'),
        text('potencia', 'Potência'),
        text('conectividade', 'Conectividade'),
      ],
    },
    {
      name: 'Elétricos',
      suggestedOptionGroups: [
        {
          name: 'Voltagem',
          kind: 'GENERIC',
          values: ['110V', '220V', 'Bivolt'],
        },
      ],
      attributeFields: [text('potencia', 'Potência'), text('modelo', 'Modelo')],
    },
    {
      name: 'Acessórios e cabos',
      suggestedOptionGroups: [],
      attributeFields: [text('compatibilidade', 'Compatibilidade')],
    },
  ],
  PERFUME: [
    {
      name: 'Perfumes',
      suggestedOptionGroups: [
        {
          name: 'Volume',
          kind: 'GENERIC',
          values: ['30 ml', '50 ml', '100 ml'],
        },
      ],
      attributeFields: [
        text('familia_olfativa', 'Família olfativa'),
        text('notas_de_topo', 'Notas de topo'),
        text('notas_de_corpo', 'Notas de corpo'),
        text('notas_de_fundo', 'Notas de fundo'),
        text('concentracao', 'Concentração'),
      ],
    },
    { name: 'Cosméticos', suggestedOptionGroups: [], attributeFields: [] },
  ],
};
