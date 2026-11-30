import { trusted, type Types } from 'mongoose';
import { CountryModel, type CountryRecord } from './country.model';

/** Data access for countries. Reads use `lean()` and return plain records. */
export class CountryRepository {
  findEnabled(): Promise<CountryRecord[]> {
    return CountryModel.find({ enabled: true }).sort({ sortOrder: 1, name: 1 }).lean<CountryRecord[]>().exec();
  }

  findByCode(code: string): Promise<CountryRecord | null> {
    return CountryModel.findOne({ code: code.toUpperCase() }).lean<CountryRecord>().exec();
  }

  /** Every country, enabled or not (admin screens). */
  findAll(): Promise<CountryRecord[]> {
    return CountryModel.find({}).sort({ sortOrder: 1, name: 1 }).lean<CountryRecord[]>().exec();
  }

  findById(id: Types.ObjectId | string): Promise<CountryRecord | null> {
    return CountryModel.findById(id).lean<CountryRecord>().exec();
  }

  findByIds(ids: readonly Types.ObjectId[]): Promise<CountryRecord[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return CountryModel.find({ _id: trusted({ $in: ids }) }).lean<CountryRecord[]>().exec();
  }
}

export const countryRepository = new CountryRepository();
