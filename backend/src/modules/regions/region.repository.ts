import { trusted, type Types } from 'mongoose';
import { RegionModel, type RegionRecord } from './region.model';

export class RegionRepository {
  findEnabledByCountryIds(countryIds: readonly Types.ObjectId[]): Promise<RegionRecord[]> {
    if (countryIds.length === 0) return Promise.resolve([]);
    return RegionModel.find({ countryId: trusted({ $in: countryIds }), enabled: true })
      .sort({ sortOrder: 1, name: 1 })
      .lean<RegionRecord[]>()
      .exec();
  }

  findByIsoCode(isoCode: string): Promise<RegionRecord | null> {
    return RegionModel.findOne({ isoCode: isoCode.toUpperCase() }).lean<RegionRecord>().exec();
  }

  findById(id: Types.ObjectId | string): Promise<RegionRecord | null> {
    return RegionModel.findById(id).lean<RegionRecord>().exec();
  }

  findByIds(ids: readonly Types.ObjectId[]): Promise<RegionRecord[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return RegionModel.find({ _id: trusted({ $in: ids }) })
      .sort({ sortOrder: 1, name: 1 })
      .lean<RegionRecord[]>()
      .exec();
  }
}

export const regionRepository = new RegionRepository();
