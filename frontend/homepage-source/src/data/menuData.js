// ==========================================
// THE ELEVEN 11 CAFE
// COMPLETE MENU DATA
// ==========================================

// MENU CATEGORIES

export const categories = [
  { id: "all", name: "All Items", icon: "🍽️" },
  { id: "chai", name: "Chai", icon: "☕" },
  { id: "coffee", name: "Beverages", icon: "🧋" },
  { id: "shakes", name: "Shakes", icon: "🥤" },
  { id: "pizza", name: "Pizza", icon: "🍕" },
  { id: "burger", name: "Burgers", icon: "🍔" },
  { id: "sandwich", name: "Sandwiches", icon: "🥪" },
  { id: "fries", name: "Fries", icon: "🍟" },
  { id: "maggi", name: "Maggi", icon: "🍜" },
  { id: "patties", name: "Patties", icon: "🥐" },
  { id: "bread", name: "Bun & Bread", icon: "🥖" },
  { id: "potato", name: "Chilli Potato", icon: "🥔" },
];

// ==========================================
// COMPLETE FOOD MENU
// ==========================================

export const menuData = [

  // ========================================
  // CHAI - 4 ITEMS
  // ========================================

  {
    id: 1,
    name: "Masala Chai",
    category: "chai",
    price: 25,
    image: "/images/menu/masala-chai.png",
    description: "Classic Indian tea with aromatic spices.",
    featured: false,
  },

  {
    id: 2,
    name: "Adrak Chai",
    category: "chai",
    price: 30,
    image: "/images/menu/adrak-chai.png",
    description: "A warming cup of traditional ginger tea.",
    featured: false,
  },

  {
    id: 3,
    name: "Elaichi Chai",
    category: "chai",
    price: 30,
    image: "/images/menu/elaichi-chai.png",
    description: "Fragrant cardamom-flavoured milk tea.",
    featured: false,
  },

  {
    id: 4,
    name: "Special Tandoori Chai",
    category: "chai",
    price: 40,
    image: "/images/kulhad-chai.webp",
    description: "A smoky and aromatic tandoori chai.",
    featured: true,
  },

  // ========================================
  // COFFEE & BEVERAGES - 6 ITEMS
  // ========================================

  {
    id: 5,
    name: "Cold Coffee",
    category: "coffee",
    price: 60,
    image: "/images/menu/cold-coffee.png",
    description: "Refreshing chilled coffee with creamy milk.",
    featured: false,
  },

  {
    id: 6,
    name: "Cold Coffee with Ice Cream",
    category: "coffee",
    price: 90,
    image: "/images/cold-coffee.webp",
    description: "Rich cold coffee topped with ice cream.",
    featured: true,
  },

  {
    id: 7,
    name: "Green Tea",
    category: "coffee",
    price: 50,
    image: "/images/menu/green-tea.png",
    description: "A light and refreshing cup of green tea.",
    featured: false,
  },

  {
    id: 8,
    name: "Hot Chocolate",
    category: "coffee",
    price: 80,
    image: "/images/menu/hot-chocolate.png",
    description: "A rich and comforting chocolate drink.",
    featured: false,
  },

  {
    id: 9,
    name: "Hot Coffee",
    category: "coffee",
    price: 40,
    image: "/images/menu/hot-coffee.png",
    description: "Classic hot coffee with a creamy finish.",
    featured: false,
  },

  {
    id: 10,
    name: "Lemon Tea",
    category: "coffee",
    price: 50,
    image: "/images/menu/lemon-tea.png",
    description: "Refreshing tea with a citrus twist.",
    featured: false,
  },

  // ========================================
  // SHAKES - 5 ITEMS
  // ========================================

  {
    id: 11,
    name: "Banana Shake",
    category: "shakes",
    price: 60,
    image: "/images/menu/banana-shake.png",
    description: "Smooth and creamy banana milkshake.",
    featured: false,
  },

  {
    id: 12,
    name: "KitKat Chocolate Shake",
    category: "shakes",
    price: 100,
    image: "/images/menu/kitkat-shake.png",
    description: "Chocolate milkshake with KitKat crunch.",
    featured: false,
  },

  {
    id: 13,
    name: "Mango Shake",
    category: "shakes",
    price: 80,
    image: "/images/menu/mango-shake.png",
    description: "A refreshing mango-flavoured milkshake.",
    featured: false,
  },

  {
    id: 14,
    name: "Oreo Shake",
    category: "shakes",
    price: 120,
    image: "/images/menu/oreo-shake.png",
    description: "Creamy milkshake blended with Oreo cookies.",
    featured: false,
  },

  {
    id: 15,
    name: "Strawberry Shake",
    category: "shakes",
    price: 110,
    image: "/images/menu/strawberry-shake.png",
    description: "Sweet strawberry-flavoured milkshake.",
    featured: false,
  },

  // ========================================
  // PIZZA - 5 ITEMS
  // ========================================

  {
    id: 16,
    name: "OTC Pizza",
    category: "pizza",
    price: 120,
    image: "/images/menu/otc-pizza.png",
    description: "Onion, tomato and capsicum pizza.",
    featured: false,
  },

  {
    id: 17,
    name: "Margherita Pizza",
    category: "pizza",
    price: 180,
    image: "/images/menu/margherita-pizza.png",
    description: "Classic tomato and cheese pizza.",
    featured: false,
  },

  {
    id: 18,
    name: "Paneer Pizza",
    category: "pizza",
    price: 150,
    image: "/images/menu/paneer-pizza.png",
    description: "Delicious paneer and cheese pizza.",
    featured: false,
  },

  {
    id: 19,
    name: "Special Pizza",
    category: "pizza",
    price: 220,
    image: "/images/pizza/pizza.webp",
    description: "Our special pizza with assorted toppings.",
    featured: true,
  },

  {
    id: 20,
    name: "Cheese Sweet Corn Pizza",
    category: "pizza",
    price: 160,
    image: "/images/menu/corn-pizza.png",
    description: "Golden sweet corn with melted cheese.",
    featured: false,
  },

  // ========================================
  // BURGERS - 4 ITEMS
  // ========================================

  {
    id: 21,
    name: "Aloo Tikki Burger",
    category: "burger",
    price: 50,
    image: "/images/menu/aloo-tikki-burger.png",
    description: "Classic Indian aloo tikki burger.",
    featured: false,
  },

  {
    id: 22,
    name: "Crispy Veg Burger",
    category: "burger",
    price: 60,
    image: "/images/menu/crispy-veg-burger.png",
    description: "A crunchy vegetable patty burger.",
    featured: false,
  },

  {
    id: 23,
    name: "Cheese Burger",
    category: "burger",
    price: 70,
    image: "/images/menu/cheese-burger.png",
    description: "Crispy veg patty with melted cheese.",
    featured: true,
  },

  {
    id: 24,
    name: "Veg Burger",
    category: "burger",
    price: 80,
    image: "/images/menu/veg-burger.png",
    description: "A satisfying vegetable burger.",
    featured: false,
  },

  // ========================================
  // SANDWICHES - 4 ITEMS
  // ========================================

  {
    id: 25,
    name: "Veg Sandwich",
    category: "sandwich",
    price: 60,
    image: "/images/menu/veg-sandwich.png",
    description: "Classic sandwich with vegetable filling.",
    featured: false,
  },

  {
    id: 26,
    name: "Veg Cheese Sandwich",
    category: "sandwich",
    price: 70,
    image: "/images/menu/veg-cheese-sandwich.png",
    description: "Vegetables and cheese in toasted bread.",
    featured: false,
  },

  {
    id: 27,
    name: "Cheese Corn Sandwich",
    category: "sandwich",
    price: 80,
    image: "/images/menu/cheese-corn-sandwich.png",
    description: "Sweet corn and creamy cheese filling.",
    featured: false,
  },

  {
    id: 28,
    name: "The 11:11 Special Sandwich",
    category: "sandwich",
    price: 110,
    image: "/images/menu/special-sandwich.png",
    description: "The Eleven 11 Cafe special sandwich.",
    featured: false,
  },

  // ========================================
  // FRIES - 3 ITEMS
  // ========================================

  {
    id: 29,
    name: "Salted Fries",
    category: "fries",
    price: 80,
    image: "/images/menu/salted-fries.png",
    description: "Golden crispy fries with a pinch of salt.",
    featured: false,
  },

  {
    id: 30,
    name: "Peri Peri Fries",
    category: "fries",
    price: 90,
    image: "/images/menu/peri-peri-fries.png",
    description: "Crispy fries with spicy peri peri seasoning.",
    featured: false,
  },

  {
    id: 31,
    name: "Cheese Fries",
    category: "fries",
    price: 120,
    image: "/images/menu/cheese-fries.png",
    description: "Golden fries topped with creamy cheese.",
    featured: false,
  },

  // ========================================
  // MAGGI - 5 ITEMS
  // ========================================

  {
    id: 32,
    name: "Plain Maggi",
    category: "maggi",
    price: 50,
    image: "/images/menu/plain-maggi.png",
    description: "The classic comfort of simple Maggi.",
    featured: false,
  },

  {
    id: 33,
    name: "Masala Maggi",
    category: "maggi",
    price: 60,
    image: "/images/menu/masala-maggi.png",
    description: "Maggi with a flavourful masala twist.",
    featured: false,
  },

  {
    id: 34,
    name: "Veg Masala Maggi",
    category: "maggi",
    price: 70,
    image: "/images/menu/veg-masala-maggi.png",
    description: "Masala Maggi with mixed vegetables.",
    featured: false,
  },

  {
    id: 35,
    name: "Cheese Maggi",
    category: "maggi",
    price: 80,
    image: "/images/menu/cheese-maggi.png",
    description: "A warm bowl of cheesy Maggi.",
    featured: false,
  },

  {
    id: 36,
    name: "Special Maggi",
    category: "maggi",
    price: 120,
    image: "/images/menu/special-maggi.png",
    description: "Our cafe special Maggi.",
    featured: false,
  },

  // ========================================
  // PATTIES - 5 ITEMS
  // ========================================

  {
    id: 37,
    name: "Aloo Patties",
    category: "patties",
    price: 25,
    image: "/images/menu/aloo-patties.png",
    description: "Flaky pastry with a potato filling.",
    featured: false,
  },

  {
    id: 38,
    name: "Masala Patties",
    category: "patties",
    price: 30,
    image: "/images/menu/masala-patties.png",
    description: "Crispy puff pastry with masala filling.",
    featured: false,
  },

  {
    id: 39,
    name: "Paneer Patties",
    category: "patties",
    price: 40,
    image: "/images/menu/paneer-patties.png",
    description: "Flaky pastry stuffed with paneer.",
    featured: false,
  },

  {
    id: 40,
    name: "Cheese Slice Patties",
    category: "patties",
    price: 70,
    image: "/images/menu/cheese-patties.png",
    description: "Crispy patties with a cheese slice.",
    featured: false,
  },

  {
    id: 41,
    name: "Tandoori Patties",
    category: "patties",
    price: 50,
    image: "/images/menu/tandoori-patties.png",
    description: "Flaky patties with tandoori flavours.",
    featured: false,
  },

  // ========================================
  // BUN & GARLIC BREAD - 6 ITEMS
  // ========================================

  {
    id: 42,
    name: "Bun Maska",
    category: "bread",
    price: 40,
    image: "/images/menu/bun-maska.png",
    description: "Soft bun served with butter.",
    featured: false,
  },

  {
    id: 43,
    name: "Cheese Bun Maska",
    category: "bread",
    price: 60,
    image: "/images/menu/cheese-bun-maska.png",
    description: "Buttery bun with a cheesy twist.",
    featured: false,
  },

  {
    id: 44,
    name: "Cheese Bread",
    category: "bread",
    price: 40,
    image: "/images/menu/cheese-bread.png",
    description: "Toasted bread with melted cheese.",
    featured: false,
  },

  {
    id: 45,
    name: "Classic Garlic Bread",
    category: "bread",
    price: 70,
    image: "/images/menu/garlic-bread.png",
    description: "Classic buttery garlic bread.",
    featured: false,
  },

  {
    id: 46,
    name: "Paneer Tikka Garlic Bread",
    category: "bread",
    price: 120,
    image: "/images/menu/paneer-garlic-bread.png",
    description: "Garlic bread topped with paneer tikka.",
    featured: false,
  },

  {
    id: 47,
    name: "Cheese Garlic Bread",
    category: "bread",
    price: 130,
    image: "/images/menu/cheese-garlic-bread.png",
    description: "Garlic bread covered with melted cheese.",
    featured: false,
  },

  // ========================================
  // CHILLI POTATO - 2 ITEMS
  // ========================================

  {
    id: 48,
    name: "Chilli Potato",
    category: "potato",
    price: 110,
    image: "/images/menu/chilli-potato.png",
    description: "Crispy potatoes tossed in chilli sauce.",
    featured: false,
  },

  {
    id: 49,
    name: "Honey Chilli Potato",
    category: "potato",
    price: 130,
    image: "/images/menu/honey-chilli-potato.png",
    description: "Crispy potatoes with a sweet and spicy glaze.",
    featured: false,
  },

];

// ==========================================
// FEATURED FOOD ITEMS
// ==========================================

export const featuredItems = menuData.filter(
  (item) => item.featured
);

// ==========================================
// TOTAL MENU ITEMS
// ==========================================

export const totalItems = menuData.length;

// ==========================================
// MINIMUM PRICE
// ==========================================

export const minimumPrice = Math.min(
  ...menuData.map((item) => item.price)
);

// ==========================================
// MAXIMUM PRICE
// ==========================================

export const maximumPrice = Math.max(
  ...menuData.map((item) => item.price)
);

// ==========================================
// DEFAULT EXPORT
// ==========================================

export default menuData;