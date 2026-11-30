import { model, Schema, type Types } from 'mongoose';

/** spec 16.2: catalogue products carry `productId`; custom items only `customName`. */
export interface ShoppingListItem {
  _id: Types.ObjectId;
  productId: Types.ObjectId | null;
  customName: string | null;
  /** Packages or pieces for catalogue products sold that way; kg or lb for products sold by weight. */
  quantity: number;
  /** `item | kg | lb` for catalogue products; free text (e.g. "bunch") for custom items. */
  unit: string | null;
  notes: string | null;
  preferredBrand: string | null;
  purchased: boolean;
  addedAt: Date;
}

export interface ShoppingListAttrs {
  userId: Types.ObjectId;
  name: string;
  /** Where the list is priced (the user's city when it was created; changeable). */
  countryId: Types.ObjectId;
  cityId: Types.ObjectId;
  items: ShoppingListItem[];
  createdAt: Date;
  updatedAt: Date;
}

export type ShoppingListRecord = ShoppingListAttrs & { _id: Types.ObjectId };

export const MAX_LISTS_PER_USER = 50;
export const MAX_ITEMS_PER_LIST = 200;

const itemSchema = new Schema<ShoppingListItem>({
  productId: { type: Schema.Types.ObjectId, ref: 'Product', default: null },
  customName: { type: String, default: null, trim: true, maxlength: 120 },
  quantity: { type: Number, required: true, min: 0.001, max: 999 },
  unit: { type: String, default: null, trim: true, maxlength: 20 },
  notes: { type: String, default: null, trim: true, maxlength: 300 },
  preferredBrand: { type: String, default: null, trim: true, maxlength: 80 },
  purchased: { type: Boolean, required: true, default: false },
  addedAt: { type: Date, required: true },
});

const listSchema = new Schema<ShoppingListAttrs>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
    countryId: { type: Schema.Types.ObjectId, ref: 'Country', required: true },
    cityId: { type: Schema.Types.ObjectId, ref: 'City', required: true },
    items: {
      type: [itemSchema],
      default: [],
      validate: { validator: (items: unknown[]) => items.length <= MAX_ITEMS_PER_LIST, message: `A list has at most ${MAX_ITEMS_PER_LIST} items` },
    },
  },
  { timestamps: true, collection: 'shoppingLists' },
);

listSchema.index({ userId: 1, updatedAt: -1 });
listSchema.index({ 'items.productId': 1 });

export const ShoppingListModel = model<ShoppingListAttrs>('ShoppingList', listSchema);
