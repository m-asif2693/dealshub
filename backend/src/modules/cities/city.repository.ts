import { trusted, type Types } from 'mongoose';
import { CityModel, type CityRecord } from './city.model';

export class CityRepository {
  findEnabledByRegionIds(regionIds: readonly Types.ObjectId[]): Promise<CityRecord[]> {
    if (regionIds.length === 0) return Promise.resolve([]);
    return CityModel.find({ regionId: trusted({ $in: regionIds }), enabled: true })
      .sort({ sortOrder: 1, name: 1 })
      .lean<CityRecord[]>()
      .exec();
  }

  findByCode(code: string): Promise<CityRecord | null> {
    return CityModel.findOne({ code: code.toUpperCase() }).lean<CityRecord>().exec();
  }

  /** Every city, enabled or not (admin screens). */
  findAll(): Promise<CityRecord[]> {
    return CityModel.find({}).sort({ sortOrder: 1, name: 1 }).lean<CityRecord[]>().exec();
  }

  findById(id: Types.ObjectId | string): Promise<CityRecord | null> {
    return CityModel.findById(id).lean<CityRecord>().exec();
  }

  /** Every city of a province/state or country (any status): the cities a regional or national offer covers. */
  findByRegionId(regionId: Types.ObjectId): Promise<CityRecord[]> {
    return CityModel.find({ regionId }).lean<CityRecord[]>().exec();
  }

  findByCountryId(countryId: Types.ObjectId): Promise<CityRecord[]> {
    return CityModel.find({ countryId }).lean<CityRecord[]>().exec();
  }

  findByIds(ids: readonly Types.ObjectId[]): Promise<CityRecord[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return CityModel.find({ _id: trusted({ $in: ids }) }).lean<CityRecord[]>().exec();
  }
}

export const cityRepository = new CityRepository();
