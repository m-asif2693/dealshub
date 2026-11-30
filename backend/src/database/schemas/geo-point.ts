import { Schema } from 'mongoose';

/** GeoJSON point. Coordinates are [longitude, latitude] as required by MongoDB. */
export interface GeoPoint {
  type: 'Point';
  coordinates: [number, number];
}

function isValidLngLat(coordinates: unknown): boolean {
  if (!Array.isArray(coordinates) || coordinates.length !== 2) return false;
  const [longitude, latitude] = coordinates as [unknown, unknown];
  return (
    typeof longitude === 'number' &&
    typeof latitude === 'number' &&
    longitude >= -180 &&
    longitude <= 180 &&
    latitude >= -90 &&
    latitude <= 90
  );
}

/** Embedded GeoJSON point schema, indexable with `2dsphere`. */
export const pointSchema = new Schema<GeoPoint>(
  {
    type: { type: String, enum: ['Point'], required: true },
    coordinates: {
      type: [Number],
      required: true,
      validate: { validator: isValidLngLat, message: 'Coordinates must be [longitude, latitude]' },
    },
  },
  { _id: false },
);
