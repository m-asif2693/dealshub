import { PasswordResetModel } from '../modules/accounts/password-reset.model';
import { AuditLogModel } from '../modules/audit/audit-log.model';
import { FavoriteModel } from '../modules/favorites/favorite.model';
import { PriceAlertModel, PriceTrackingModel } from '../modules/price-tracking/price-tracking.model';
import { ShoppingListModel } from '../modules/shopping-lists/shopping-list.model';
import { SessionModel } from '../modules/auth/session.model';
import { BrandAliasModel } from '../modules/brand-aliases/brand-alias.model';
import { CategoryModel } from '../modules/categories/category.model';
import { CityModel } from '../modules/cities/city.model';
import { IngestionBatchModel, IngestionRejectionModel, SyncRunModel } from '../modules/collection/collection.models';
import { CountryModel } from '../modules/countries/country.model';
import { DealModel, PriceObservationModel } from '../modules/deals/deal.model';
import { FlyerModel } from '../modules/flyers/flyer.model';
import { ListingReviewModel, SourceProductLinkModel } from '../modules/listing-reviews/listing-review.models';
import { MatchReviewModel } from '../modules/match-reviews/match-review.model';
import { ProductModel } from '../modules/products/product.model';
import { RegionModel } from '../modules/regions/region.model';
import { RetailerModel } from '../modules/retailers/retailer.model';
import { SourceModel } from '../modules/sources/source.model';
import { StoreModel } from '../modules/stores/store.model';
import { UserModel } from '../modules/users/user.model';

/** Every Mongoose model, used by index management. Add new models here as modules land. */
export const registeredModels = [
  CountryModel,
  RegionModel,
  CityModel,
  UserModel,
  SessionModel,
  AuditLogModel,
  RetailerModel,
  StoreModel,
  CategoryModel,
  ProductModel,
  MatchReviewModel,
  DealModel,
  PriceObservationModel,
  SourceModel,
  SyncRunModel,
  IngestionRejectionModel,
  IngestionBatchModel,
  ListingReviewModel,
  SourceProductLinkModel,
  BrandAliasModel,
  FlyerModel,
  PasswordResetModel,
  FavoriteModel,
  PriceTrackingModel,
  PriceAlertModel,
  ShoppingListModel,
] as const;
