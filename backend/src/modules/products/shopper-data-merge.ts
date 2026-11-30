import { trusted, type Types } from 'mongoose';
import { FavoriteModel } from '../favorites/favorite.model';
import { PriceTrackingModel } from '../price-tracking/price-tracking.model';
import { ShoppingListModel } from '../shopping-lists/shopping-list.model';

/**
 * When a duplicate product is merged into the product kept, shoppers' saved products, price
 * tracking and list items follow it. A user's duplicate favourite or tracking (in the same city)
 * of the product kept is removed instead. Uses the models only, so the catalogue does not depend
 * on the shopper services.
 */
export async function repointShopperData(from: Types.ObjectId, to: Types.ObjectId): Promise<void> {
  const favoriteOwners = await FavoriteModel.find({ productId: to }).select({ userId: 1 }).lean<{ userId: Types.ObjectId }[]>().exec();
  if (favoriteOwners.length > 0) {
    await FavoriteModel.deleteMany({ productId: from, userId: trusted({ $in: favoriteOwners.map((row) => row.userId) }) }).exec();
  }
  await FavoriteModel.updateMany({ productId: from }, { $set: { productId: to } }).exec();

  const trackings = await PriceTrackingModel.find({ productId: to }).select({ userId: 1, cityId: 1 }).lean<{ userId: Types.ObjectId; cityId: Types.ObjectId }[]>().exec();
  for (const row of trackings) await PriceTrackingModel.deleteOne({ productId: from, userId: row.userId, cityId: row.cityId }).exec();
  await PriceTrackingModel.updateMany({ productId: from }, { $set: { productId: to } }).exec();

  await ShoppingListModel.updateMany({ 'items.productId': from }, { $set: { 'items.$[item].productId': to } }, { arrayFilters: [{ 'item.productId': from }] }).exec();
}
