import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool, PoolClient } from 'pg';
import * as schema from '../src/database/schema/index.js';
import { migrateTestDatabase, openTestDatabase } from './test-database.js';

const storeId = randomUUID();
const otherStoreId = randomUUID();
const productId = randomUUID();
const otherProductId = randomUUID();
const categoryId = randomUUID();
const otherCategoryId = randomUUID();
const userId = randomUUID();
const otherUserId = randomUUID();
const variantId = randomUUID();
const product = {
  storeId,
  name: 'Fixture',
  slug: productId,
  priceCents: 10_000,
} as const;
const variant = { storeId, productId, sku: productId, combinationKey: '' };
const movement = {
  storeId,
  variantId,
  userId,
  type: 'IN',
  previousQuantity: 0,
  quantityDelta: 1,
  newQuantity: 1,
} as const;

let pool: Pool | undefined;
let client: PoolClient | undefined;
let db: ReturnType<typeof drizzle<typeof schema, PoolClient>>;

beforeAll(async () => {
  pool = await openTestDatabase();
  await migrateTestDatabase(pool);
  client = await pool.connect();
  await client.query('BEGIN');
  db = drizzle(client, { schema });

  await db.insert(schema.stores).values([
    { id: storeId, name: 'Fixture', slug: storeId, storeType: 'PERFUME' },
    {
      id: otherStoreId,
      name: 'Fixture',
      slug: otherStoreId,
      storeType: 'PERFUME',
    },
  ]);
  await db.insert(schema.users).values([
    {
      id: userId,
      name: 'Fixture',
      email: `${userId}@example.test`,
      passwordHash: 'fixture',
    },
    {
      id: otherUserId,
      name: 'Fixture',
      email: `${otherUserId}@example.test`,
      passwordHash: 'fixture',
    },
  ]);
  await db.insert(schema.storeMembers).values([
    { storeId, userId, role: 'OWNER' },
    { storeId: otherStoreId, userId: otherUserId, role: 'OWNER' },
  ]);
  await db.insert(schema.products).values([
    { ...product, id: productId },
    { ...product, id: otherProductId, storeId: otherStoreId },
  ]);
  await db.insert(schema.categories).values([
    { storeId, id: categoryId, name: 'Fixture', slug: categoryId },
    {
      storeId: otherStoreId,
      id: otherCategoryId,
      name: 'Fixture',
      slug: categoryId,
    },
  ]);
  await db
    .insert(schema.productCategories)
    .values({ storeId, productId, categoryId });
  await db.insert(schema.productVariants).values({ ...variant, id: variantId });
  await db.insert(schema.productImages).values({
    storeId,
    productId,
    storageKey: 'fixture',
    url: 'fixture',
    isPrimary: true,
  });
  await db.insert(schema.inventoryMovements).values(movement);
});

afterAll(async () => {
  try {
    await client?.query('ROLLBACK');
  } finally {
    client?.release();
    await pool?.end();
  }
});

async function rejectsConstraint(
  write: () => PromiseLike<unknown>,
  constraint: string,
  code: string,
) {
  if (!client) throw new Error('Test database not connected');
  await client.query('SAVEPOINT invalid_row');
  try {
    await expect(write()).rejects.toMatchObject({
      cause: { constraint, code },
    });
  } finally {
    await client.query('ROLLBACK TO SAVEPOINT invalid_row');
    await client.query('RELEASE SAVEPOINT invalid_row');
  }
}

it('migrates the isolated database and creates exactly the twenty-five application tables', async () => {
  const result = await client?.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
  );
  expect(result?.rows.map(({ tablename }) => tablename)).toEqual([
    'audit_logs',
    'categories',
    'coupons',
    'inventory_movements',
    'order_items',
    'order_status_history',
    'orders',
    'password_reset_tokens',
    'platform_admins',
    'platform_impersonations',
    'platform_sessions',
    'product_categories',
    'product_images',
    'product_option_groups',
    'product_option_values',
    'product_variants',
    'products',
    'sessions',
    'store_banners',
    'store_members',
    'store_order_counters',
    'store_settings',
    'stores',
    'users',
    'variant_options',
  ]);
});

it('rejects negative stock', async () => {
  await rejectsConstraint(
    () =>
      db.insert(schema.productVariants).values({
        ...variant,
        stockQuantity: -1,
        sku: null,
        combinationKey: 'x',
      }),
    'variants_stock_check',
    '23514',
  );
});

it('rejects invalid product prices', async () => {
  const insert = (values: Record<string, unknown>) => () =>
    db
      .insert(schema.products)
      .values({ ...product, slug: randomUUID(), ...values } as never);
  await rejectsConstraint(
    insert({ priceCents: -1 }),
    'products_price_check',
    '23514',
  );
  await rejectsConstraint(
    insert({ priceCents: 1000, compareAtPriceCents: 999 }),
    'products_price_check',
    '23514',
  );
  // A price is required unless the product is sold on request.
  await rejectsConstraint(
    insert({ priceCents: null }),
    'products_price_check',
    '23514',
  );
  // On request means no price at all.
  await rejectsConstraint(
    insert({ priceOnRequest: true }),
    'products_price_check',
    '23514',
  );
  await expect(
    insert({ priceOnRequest: true, priceCents: null })(),
  ).resolves.toBeDefined();
});

it('rejects a negative variant price', async () => {
  await rejectsConstraint(
    () =>
      db.insert(schema.productVariants).values({
        ...variant,
        sku: null,
        combinationKey: 'p',
        priceOverrideCents: -1,
      }),
    'variants_price_check',
    '23514',
  );
});

it('rejects repeated option combinations per product and SKUs per store', async () => {
  await rejectsConstraint(
    () => db.insert(schema.productVariants).values({ ...variant, sku: null }),
    'variants_product_combination_uq',
    '23505',
  );
  await rejectsConstraint(
    () =>
      db
        .insert(schema.productVariants)
        .values({ ...variant, combinationKey: 'other' }),
    'variants_store_sku_uq',
    '23505',
  );
});

it('allows the same SKU in a different store', async () => {
  await expect(
    db.insert(schema.productVariants).values({
      ...variant,
      storeId: otherStoreId,
      productId: otherProductId,
    }),
  ).resolves.toBeDefined();
});

it('rejects associations, variants, images and movements crossing tenant boundaries', async () => {
  await rejectsConstraint(
    () =>
      db
        .insert(schema.productCategories)
        .values({ storeId, productId, categoryId: otherCategoryId }),
    'pc_category_fk',
    '23503',
  );
  await rejectsConstraint(
    () =>
      db.insert(schema.productCategories).values({
        storeId: otherStoreId,
        productId,
        categoryId: otherCategoryId,
      }),
    'pc_product_fk',
    '23503',
  );
  await rejectsConstraint(
    () =>
      db
        .insert(schema.productVariants)
        .values({ ...variant, storeId: otherStoreId, sku: null }),
    'variants_product_fk',
    '23503',
  );
  await rejectsConstraint(
    () =>
      db.insert(schema.productImages).values({
        storeId: otherStoreId,
        productId,
        storageKey: 'other',
        url: 'fixture',
      }),
    'images_product_fk',
    '23503',
  );
  await rejectsConstraint(
    () =>
      db
        .insert(schema.inventoryMovements)
        .values({ ...movement, userId: otherUserId }),
    'movements_member_fk',
    '23503',
  );
  await rejectsConstraint(
    () =>
      db
        .insert(schema.inventoryMovements)
        .values({ ...movement, storeId: otherStoreId, userId: otherUserId }),
    'movements_variant_fk',
    '23503',
  );
});

it('rejects inconsistent movement balances and directions', async () => {
  await rejectsConstraint(
    () =>
      db
        .insert(schema.inventoryMovements)
        .values({ ...movement, newQuantity: 5 }),
    'movements_balance_check',
    '23514',
  );
  await rejectsConstraint(
    () =>
      db.insert(schema.inventoryMovements).values({ ...movement, type: 'OUT' }),
    'movements_direction_check',
    '23514',
  );
});

it('enforces slug, membership, association, email and primary image uniqueness', async () => {
  await rejectsConstraint(
    () =>
      db
        .insert(schema.stores)
        .values({ name: 'Duplicate', slug: storeId, storeType: 'PERFUME' }),
    'stores_slug_unique',
    '23505',
  );
  await rejectsConstraint(
    () => db.insert(schema.products).values(product),
    'products_store_slug_uq',
    '23505',
  );
  await rejectsConstraint(
    () =>
      db
        .insert(schema.categories)
        .values({ storeId, name: 'Duplicate', slug: categoryId }),
    'categories_store_slug_uq',
    '23505',
  );
  await rejectsConstraint(
    () =>
      db.insert(schema.storeMembers).values({ storeId, userId, role: 'STAFF' }),
    'store_members_store_user_uq',
    '23505',
  );
  await rejectsConstraint(
    () =>
      db
        .insert(schema.productCategories)
        .values({ storeId, productId, categoryId }),
    'product_categories_store_id_product_id_category_id_pk',
    '23505',
  );
  await rejectsConstraint(
    () =>
      db.insert(schema.users).values({
        name: 'Duplicate',
        email: `${userId}@example.test`.toUpperCase(),
        passwordHash: 'fixture',
      }),
    'users_email_ci_uq',
    '23505',
  );
  await rejectsConstraint(
    () =>
      db.insert(schema.productImages).values({
        storeId,
        productId,
        storageKey: 'duplicate',
        url: 'fixture',
        isPrimary: true,
      }),
    'images_primary_uq',
    '23505',
  );
});
