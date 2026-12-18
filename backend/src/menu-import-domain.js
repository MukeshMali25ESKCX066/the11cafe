export function normalizeMenuName(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normalizeMenuImportRows(rows, imageCount) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 100) {
    throw new Error('Import between 1 and 100 menu items at a time.');
  }
  if (rows.length !== imageCount) {
    throw new Error('Each imported menu item must have exactly one matched photo.');
  }

  const seenNames = new Set();
  return rows.map((row, index) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      throw new Error(`Menu item ${index + 1} is invalid.`);
    }

    const name = String(row.name || '').trim();
    const category = String(row.category || '').trim();
    const description = String(row.description || '').trim();
    const rawPrice = String(row.price ?? '').replace(/[₹,\s]/g, '').trim();
    const price = rawPrice ? Number(rawPrice) : Number.NaN;
    const imageIndex = Number(row.image_index);
    const action = String(row.action || '');
    const duplicateId = row.duplicate_id == null ? null : Number(row.duplicate_id);

    if (!name || name.length > 150) throw new Error(`Menu item ${index + 1} needs a name up to 150 characters.`);
    if (!category || category.length > 100) throw new Error(`Menu item ${index + 1} needs a category up to 100 characters.`);
    if (!description || description.length > 500) throw new Error(`Menu item ${index + 1} needs a short description up to 500 characters.`);
    if (!Number.isFinite(price) || price < 0 || price > 99999999.99) throw new Error(`Menu item ${index + 1} has an invalid price.`);
    if (imageIndex !== index) throw new Error(`Menu item ${index + 1} is missing its matched photo.`);
    if (!['insert', 'update'].includes(action)) throw new Error(`Menu item ${index + 1} has an invalid import action.`);
    if (action === 'update' && (!Number.isSafeInteger(duplicateId) || duplicateId < 1)) {
      throw new Error(`Menu item ${index + 1} needs an existing item to update.`);
    }

    const normalizedName = normalizeMenuName(name);
    if (seenNames.has(normalizedName)) throw new Error(`The import contains duplicate item names: ${name}.`);
    seenNames.add(normalizedName);

    return {name, category, description, price: Math.round(price * 100) / 100, imageIndex, action, duplicateId};
  });
}

export function imageExtensionForMime(mimeType) {
  return {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
  }[mimeType] || null;
}

export function hasValidImageSignature(buffer, mimeType) {
  if (!Buffer.isBuffer(buffer)) return false;
  if (mimeType === 'image/jpeg') {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return buffer.length >= 8
      && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  if (mimeType === 'image/webp') {
    return buffer.length >= 12
      && buffer.toString('ascii', 0, 4) === 'RIFF'
      && buffer.toString('ascii', 8, 12) === 'WEBP';
  }
  return false;
}
