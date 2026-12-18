import { categories, menuData } from "./menuData.js";
import { categoryImageFallbacks } from "./menuImageFallbacks.js";

const categoryNames = new Map(
  categories
    .filter((category) => category.id !== "all")
    .map((category) => [category.id, category.name]),
);

export const originalHomepageMenu = menuData.map((item) => ({
  id: `homepage-${item.id}`,
  name: item.name,
  category: categoryNames.get(item.category) || "Other",
  description: item.description,
  price: item.price,
  image: item.image || categoryImageFallbacks[item.category] || "/images/snacks.jpg",
  fallbackImage: categoryImageFallbacks[item.category] || "/images/snacks.jpg",
}));

export function getCategoryFallbackImage(category) {
  const normalizedCategory = String(category || "").trim().toLowerCase();
  const categoryId = [...categoryNames.entries()]
    .find(([, name]) => name.toLowerCase() === normalizedCategory)?.[0];

  return categoryImageFallbacks[categoryId] || "/images/snacks.jpg";
}

const originalNames = new Set(
  originalHomepageMenu.map((item) => item.name.trim().toLowerCase()),
);

export function withOriginalHomepageMenu(liveItems) {
  if (!liveItems.length) return originalHomepageMenu;

  const hasImportedHomepageItems = liveItems.some((item) =>
    originalNames.has(String(item.name).trim().toLowerCase()),
  );

  return hasImportedHomepageItems
    ? liveItems
    : [...originalHomepageMenu, ...liveItems];
}
