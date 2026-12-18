import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { originalHomepageMenu, withOriginalHomepageMenu } from "../src/data/menuCatalog.js";

const publicDirectory = resolve(import.meta.dirname, "../../public");

test("the original homepage menu is available when the API has no catalog", () => {
  assert.equal(originalHomepageMenu.length, 49);
  assert.equal(withOriginalHomepageMenu([]).length, 49);
});

test("dashboard-only items stay visible with the original menu until it is imported", () => {
  const liveItems = [{ id: 100, name: "New Cafe Special", category: "Other", price: 99 }];
  const items = withOriginalHomepageMenu(liveItems);

  assert.equal(items.length, 50);
  assert.equal(items.at(-1), liveItems[0]);
});

test("the database catalog stays authoritative after homepage items are imported", () => {
  const liveItems = [{ id: 7, name: originalHomepageMenu[0].name, available: true }];

  assert.equal(withOriginalHomepageMenu(liveItems), liveItems);
});

test("every default menu image resolves to a shipped public image", () => {
  for (const item of originalHomepageMenu) {
    assert.ok(
      existsSync(resolve(publicDirectory, item.image.replace(/^\/+/, ""))),
      `${item.name} image is missing: ${item.image}`,
    );
  }
});
