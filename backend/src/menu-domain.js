export function normalizeMenuItemIds(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 100) {
    throw new Error('Select between 1 and 100 menu items.');
  }

  if (value.some((id) => !Number.isSafeInteger(id) || id < 1)) {
    throw new Error('Menu item IDs must be positive integers.');
  }

  return [...new Set(value)];
}
