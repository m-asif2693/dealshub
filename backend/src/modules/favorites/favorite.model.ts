import { model, Schema, type Types } from 'mongoose';

/** A shopper's saved product or store (spec 15.1, 15.2). */
export const FAVORITE_TYPES = ['product', 'store'] as const;
export type FavoriteType = (typeof FAVORITE_TYPES)[number];

export interface FavoriteAttrs {
  userId: Types.ObjectId;
  type: FavoriteType;
  productId: Types.ObjectId | null;
  storeId: Types.ObjectId | null;
  createdAt: Date;
}

export type FavoriteRecord = FavoriteAttrs & { _id: Types.ObjectId };

const favoriteSchema = new Schema<FavoriteAttrs>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, required: true, enum: FAVORITE_TYPES },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', default: null },
    storeId: { type: Schema.Types.ObjectId, ref: 'Store', default: null },
    createdAt: { type: Date, required: true },
  },
  { collection: 'favorites' },
);

favoriteSchema.index(
  { userId: 1, productId: 1 },
  { unique: true, partialFilterExpression: { type: 'product', productId: { $type: 'objectId' } }, name: 'user_product_unique' },
);
favoriteSchema.index(
  { userId: 1, storeId: 1 },
  { unique: true, partialFilterExpression: { type: 'store', storeId: { $type: 'objectId' } }, name: 'user_store_unique' },
);
favoriteSchema.index({ userId: 1, type: 1, createdAt: -1 });
favoriteSchema.index({ productId: 1 }, { partialFilterExpression: { productId: { $type: 'objectId' } } });

export const FavoriteModel = model<FavoriteAttrs>('Favorite', favoriteSchema);

/** At most this many favourites of each type per account. */
export const MAX_FAVORITES_PER_TYPE = 500;
