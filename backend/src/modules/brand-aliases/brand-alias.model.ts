import { model, Schema, type Types } from 'mongoose';

/**
 * Other spellings of a catalogue brand used by retailers ("PC" for "President's Choice"),
 * so listings match the right products (OPEN_QUESTIONS #35).
 */
export interface BrandAliasAttrs {
  alias: string;
  /** brandKey() of the alias; unique. */
  aliasKey: string;
  /** The brand as the catalogue spells it. */
  brand: string;
  brandKey: string;
  createdBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export type BrandAliasRecord = BrandAliasAttrs & { _id: Types.ObjectId };

const brandAliasSchema = new Schema<BrandAliasAttrs>(
  {
    alias: { type: String, required: true, trim: true, maxlength: 80 },
    aliasKey: { type: String, required: true, maxlength: 80 },
    brand: { type: String, required: true, trim: true, maxlength: 80 },
    brandKey: { type: String, required: true, maxlength: 80 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'brandAliases' },
);

brandAliasSchema.index({ aliasKey: 1 }, { unique: true });
brandAliasSchema.index({ brandKey: 1 });

export const BrandAliasModel = model<BrandAliasAttrs>('BrandAlias', brandAliasSchema);
