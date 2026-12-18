import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { categories, menuData } from '../../frontend/homepage-source/src/data/menuData.js';
import { pool } from './db.js';

const publicDirectory = fileURLToPath(new URL('../../frontend/public/', import.meta.url));

const categoryImageFallbacks = {
  chai: '/images/gallery/chai.png',
  coffee: '/images/gallery/coffee.png',
  shakes: '/images/gallery/oreo.png',
  pizza: '/images/pizza/pizza.png',
  burger: '/images/gallery/burger.png',
  sandwich: '/images/gallery/sandwich.png',
  fries: '/images/gallery/fries.png',
  maggi: '/images/gallery/maggi.png',
  patties: '/images/snacks.jpg',
  bread: '/images/gallery/garlic-bread.png',
  potato: '/images/snacks.jpg',
};

const normalizeName = (value) => String(value).trim().toLowerCase();

function publicImageExists(imagePath) {
  return existsSync(join(publicDirectory, imagePath.replace(/^\/+/, '')));
}

function getMenuImage(item) {
  if (item.image && publicImageExists(item.image)) {
    return item.image;
  }

  const fallback = categoryImageFallbacks[item.category];
  if (!fallback || !publicImageExists(fallback)) {
    throw new Error(`No homepage image asset is available for "${item.name}".`);
  }

  return fallback;
}

async function seedHomepageMenu() {
  const homepageCategories = categories.filter((category) => category.id !== 'all');
  const categoryById = new Map(homepageCategories.map((category) => [category.id, category]));
  const homepageNames = new Set();

  for (const item of menuData) {
    const key = normalizeName(item.name);
    if (homepageNames.has(key)) {
      throw new Error(`The homepage menu contains a duplicate item: "${item.name}".`);
    }
    homepageNames.add(key);

    if (typeof item.name !== 'string' || !item.name.trim() || item.name.length > 150) {
      throw new Error('The homepage menu contains an invalid item name.');
    }
    if (!categoryById.has(item.category)) {
      throw new Error(`The homepage menu item "${item.name}" has an unknown category.`);
    }
    if (
      typeof item.description !== 'string'
      || !Number.isFinite(item.price)
      || item.price < 0
      || item.description.length > 500
    ) {
      throw new Error(`The homepage menu item "${item.name}" has invalid details.`);
    }
  }

  const preparedMenu = menuData.map((item) => ({
    ...item,
    imageUrl: getMenuImage(item),
  }));

  if (process.argv.includes('--dry-run')) {
    await pool.end();
    console.log(
      `Homepage menu validated: ${preparedMenu.length} items, ${homepageCategories.length} categories, and an available image for every item.`,
    );
    return;
  }

  let connection;
  let transactionStarted = false;

  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;

    const [existingCategories] = await connection.query(
      'SELECT id, name FROM menu_categories FOR UPDATE',
    );
    const categoryIds = new Map(
      existingCategories.map((category) => [normalizeName(category.name), category.id]),
    );

    const [existingItems] = await connection.query(
      'SELECT id, name FROM menu_items FOR UPDATE',
    );
    const itemIds = new Map();

    for (const item of existingItems) {
      const key = normalizeName(item.name);
      if (!homepageNames.has(key)) continue;
      if (itemIds.has(key)) {
        throw new Error(`Multiple dashboard items already match "${item.name}". Resolve duplicates and retry.`);
      }
      itemIds.set(key, item.id);
    }

    let categoriesAdded = 0;
    for (const category of homepageCategories) {
      const key = normalizeName(category.name);
      if (categoryIds.has(key)) continue;

      const [result] = await connection.query(
        'INSERT INTO menu_categories(name) VALUES(?)',
        [category.name],
      );
      categoryIds.set(key, result.insertId);
      categoriesAdded += 1;
    }

    let itemsAdded = 0;
    let itemsUpdated = 0;

    for (const item of preparedMenu) {
      const category = categoryById.get(item.category);
      const categoryId = categoryIds.get(normalizeName(category.name));
      const values = [
        categoryId,
        item.name,
        item.description,
        item.price,
        item.imageUrl,
      ];
      const existingId = itemIds.get(normalizeName(item.name));

      if (existingId) {
        await connection.query(
          'UPDATE menu_items SET category_id=?, name=?, description=?, price=?, image_url=? WHERE id=?',
          [...values, existingId],
        );
        itemsUpdated += 1;
      } else {
        await connection.query(
          'INSERT INTO menu_items(category_id,name,description,price,image_url) VALUES(?,?,?,?,?)',
          values,
        );
        itemsAdded += 1;
      }
    }

    await connection.commit();
    transactionStarted = false;
    console.log(
      `Homepage menu imported: ${itemsAdded} added, ${itemsUpdated} updated, ${categoriesAdded} categories added. Existing stock availability and unrelated items were preserved.`,
    );
  } catch (error) {
    if (connection && transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error('Could not roll back the homepage menu import:', rollbackError);
      }
    }
    throw error;
  } finally {
    connection?.release();
    await pool.end();
  }
}

seedHomepageMenu().catch((error) => {
  console.error('Homepage menu import failed:', error);
  process.exitCode = 1;
});
