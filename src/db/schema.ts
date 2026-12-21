import {
  pgTable,
  text,
  integer,
  doublePrecision,
  boolean,
  timestamp,
  jsonb,
  primaryKey,
} from "drizzle-orm/pg-core";

export type DietType = "veg" | "jain" | "eggetarian" | "nonveg";

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email").unique(),
  name: text("name").notNull().default("Twiggy User"),
  passwordHash: text("password_hash"),
  city: text("city").notNull().default("Bengaluru"),
  address: text("address").notNull().default("MG Road, Bengaluru"),
  lat: doublePrecision("lat").notNull().default(12.9716),
  lng: doublePrecision("lng").notNull().default(77.5946),
  diet: text("diet").$type<DietType>().notNull().default("veg"),
  allergens: jsonb("allergens").$type<string[]>().notNull().default([]),
  defaultBudget: integer("default_budget").notNull().default(500),
  isEvalUser: boolean("is_eval_user").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const sessions = pgTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const restaurants = pgTable("restaurants", {
  id: text("id").primaryKey(), // Keeps dataset IDs: R001..R120
  name: text("name").notNull(),
  city: text("city").notNull(),
  cuisine: text("cuisine").notNull(),
  description: text("description").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  rating: doublePrecision("rating").notNull(),
  openHours: text("open_hours").notNull(),
  isOpen: boolean("is_open").notNull(),
  priceBand: integer("price_band").notNull(),
});

export const dishes = pgTable("dishes", {
  id: text("id").primaryKey(), // Keeps dataset IDs: D0001..D3000
  restaurantId: text("restaurant_id")
    .notNull()
    .references(() => restaurants.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  vegType: text("veg_type").$type<"veg" | "egg" | "nonveg">().notNull(),
  jainFriendly: boolean("jain_friendly").notNull(),
  spiceLevel: integer("spice_level").notNull(),
  allergens: jsonb("allergens").$type<string[]>().notNull().default([]),
  price: integer("price").notNull(),
  prepMinutes: integer("prep_minutes").notNull(),
  rating: doublePrecision("rating").notNull(),
});

export const carts = pgTable("carts", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const cartItems = pgTable(
  "cart_items",
  {
    cartId: text("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull().default(1),
    addedAt: timestamp("added_at").defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.cartId, table.dishId] })]
);

export const orderConfirmations = pgTable("order_confirmations", {
  confirmationId: text("confirmation_id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  cartHash: text("cart_hash").notNull(),
  totalAmount: integer("total_amount").notNull(),
  estimatedEtaMinutes: integer("estimated_eta_minutes").notNull(),
  requiresHighValueConfirm: boolean("requires_high_value_confirm")
    .notNull()
    .default(false),
  highValueConfirmed: boolean("high_value_confirmed").notNull().default(false),
  expiresAt: timestamp("expires_at").notNull(),
  usedAt: timestamp("used_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type OrderItemSnapshot = {
  dishId: string;
  name: string;
  restaurantId: string;
  restaurantName: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
};

export const orders = pgTable("orders", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  confirmationId: text("confirmation_id").notNull().unique(),
  items: jsonb("items").$type<OrderItemSnapshot[]>().notNull(),
  totalAmount: integer("total_amount").notNull(),
  estimatedEtaMinutes: integer("estimated_eta_minutes").notNull(),
  deliveryAddress: text("delivery_address").notNull(),
  placedAt: timestamp("placed_at").defaultNow().notNull(),
  cancelledAt: timestamp("cancelled_at"),
});
