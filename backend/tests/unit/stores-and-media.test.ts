import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { S3Client } from '@aws-sdk/client-s3';
import sharp from 'sharp';
import { parseEnv } from '../../src/config/env';
import { detectImageType, processLogoImage } from '../../src/modules/media/image';
import {
  createStorageDriver,
  isValidMediaKey,
  LocalStorageDriver,
  newMediaKey,
  S3StorageDriver,
} from '../../src/modules/media/storage';
import { findOpeningHoursProblems, type OpeningPeriod, periodsEqual, sortPeriods } from '../../src/modules/stores/opening-hours';
import { diffSnapshots, toSnapshot } from '../../src/utils/diff';
import { distanceKm, fromGeoCoordinates, toGeoPoint } from '../../src/utils/geo';
import { formatNanpPhone, normalizeNanpPhone } from '../../src/utils/phone';
import { containsPattern, escapeRegExp } from '../../src/utils/regex';

describe('opening hours', () => {
  const day = (opens: string, closes: string, dayName: OpeningPeriod['day'] = 'monday'): OpeningPeriod => ({
    day: dayName,
    opens,
    closes,
  });

  it('accepts normal, split, overnight and all-day periods', () => {
    expect(findOpeningHoursProblems([day('08:00', '22:00')])).toEqual([]);
    expect(findOpeningHoursProblems([day('08:00', '12:00'), day('13:00', '18:00')])).toEqual([]);
    expect(findOpeningHoursProblems([day('07:00', '01:00')])).toEqual([]);
    expect(findOpeningHoursProblems([day('00:00', '24:00')])).toEqual([]);
  });

  it('rejects overlaps, zero-length periods and too many periods per day', () => {
    expect(findOpeningHoursProblems([day('08:00', '14:00'), day('13:00', '18:00')])).toEqual(['Monday: opening periods overlap']);
    expect(findOpeningHoursProblems([day('22:00', '02:00'), day('23:00', '23:30')])).toEqual(['Monday: opening periods overlap']);
    expect(findOpeningHoursProblems([day('09:00', '09:00')])).toEqual(['Monday: opening and closing times must differ']);
    expect(
      findOpeningHoursProblems([day('06:00', '07:00'), day('08:00', '09:00'), day('10:00', '11:00'), day('12:00', '13:00')]),
    ).toEqual(['Monday has more than 3 opening periods']);
  });

  it('sorts by weekday then time and compares regardless of order', () => {
    const periods = [day('13:00', '18:00', 'sunday'), day('08:00', '12:00', 'monday'), day('07:00', '08:00', 'sunday')];
    expect(sortPeriods(periods).map((p) => `${p.day} ${p.opens}`)).toEqual(['monday 08:00', 'sunday 07:00', 'sunday 13:00']);
    expect(periodsEqual(periods, sortPeriods(periods))).toBe(true);
    expect(periodsEqual(periods, periods.slice(1))).toBe(false);
  });
});

describe('phone numbers (NANP)', () => {
  it.each(['416-555-0123', '(416) 555-0123', '+1 416 555 0123', '1.416.555.0123'])('normalises %p to E.164', (input) => {
    expect(normalizeNanpPhone(input)).toEqual({ valid: true, e164: '+14165550123' });
  });

  it('rejects invalid numbers and formats for display', () => {
    expect(normalizeNanpPhone('123-555-0123').valid).toBe(false);
    expect(normalizeNanpPhone('416-555-012').valid).toBe(false);
    expect(normalizeNanpPhone('call 4165550123').valid).toBe(false);
    expect(formatNanpPhone('+14165550123')).toBe('(416) 555-0123');
    expect(formatNanpPhone('+442071838750')).toBe('+442071838750');
  });
});

describe('geo helpers', () => {
  it('computes great-circle distances', () => {
    const toronto = { latitude: 43.6532, longitude: -79.3832 };
    const montreal = { latitude: 45.5019, longitude: -73.5674 };
    expect(distanceKm(toronto, montreal)).toBeGreaterThan(500);
    expect(distanceKm(toronto, montreal)).toBeLessThan(510);
    expect(distanceKm(toronto, toronto)).toBe(0);
  });

  it('converts between lat/lng and GeoJSON order', () => {
    expect(toGeoPoint({ latitude: 43.65, longitude: -79.38 })).toEqual({ type: 'Point', coordinates: [-79.38, 43.65] });
    expect(fromGeoCoordinates([-79.38, 43.65])).toEqual({ latitude: 43.65, longitude: -79.38 });
  });
});

describe('regex helpers', () => {
  it('escapes user input so it matches literally', () => {
    expect(escapeRegExp('a.b*(c)')).toBe('a\\.b\\*\\(c\\)');
    expect(containsPattern('frills (west)').test('No Frills (West) Store')).toBe(true);
    expect(containsPattern('.*').test('anything')).toBe(false);
  });
});

describe('audit diffs', () => {
  it('keeps only changed fields as previous/next pairs', () => {
    const before = toSnapshot({ name: 'A', enabled: false, at: new Date('2026-01-01T00:00:00Z'), nested: { x: 1 } });
    const after = toSnapshot({ name: 'A', enabled: true, at: new Date('2026-01-01T00:00:00Z'), nested: { x: 2 } });
    expect(diffSnapshots(before, after)).toEqual({
      previous: { enabled: false, nested: { x: 1 } },
      next: { enabled: true, nested: { x: 2 } },
    });
    expect(diffSnapshots(before, before)).toBeNull();
  });
});

async function pngBuffer(width = 40, height = 20): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 4, background: { r: 0, g: 128, b: 0, alpha: 1 } } }).png().toBuffer();
}

describe('logo images', () => {
  it('detects PNG, JPEG and WebP by signature and rejects everything else', async () => {
    expect(detectImageType(await pngBuffer())).toBe('png');
    expect(detectImageType(await sharp(await pngBuffer()).jpeg().toBuffer())).toBe('jpeg');
    expect(detectImageType(await sharp(await pngBuffer()).webp().toBuffer())).toBe('webp');
    expect(detectImageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).toBeNull();
    expect(detectImageType(Buffer.from('GIF89a'))).toBeNull();
  });

  it('re-encodes to WebP within 512x512 and strips metadata', async () => {
    const large = await sharp({ create: { width: 1200, height: 600, channels: 3, background: '#ffffff' } })
      .jpeg()
      .withMetadata({ exif: { IFD0: { Copyright: 'secret-gps-and-camera-data' } } })
      .toBuffer();
    const result = await processLogoImage(large);
    expect(result).toMatchObject({ contentType: 'image/webp', width: 512, height: 256 });
    expect(detectImageType(result.data)).toBe('webp');
    expect(result.data.includes(Buffer.from('secret-gps-and-camera-data'))).toBe(false);
  });

  it('never enlarges small logos', async () => {
    const result = await processLogoImage(await pngBuffer(40, 20));
    expect(result).toMatchObject({ width: 40, height: 20 });
  });

  it('rejects unsupported types (415) and corrupt images (400)', async () => {
    await expect(processLogoImage(Buffer.from('not an image'))).rejects.toMatchObject({ statusCode: 415 });
    const truncated = (await pngBuffer()).subarray(0, 30);
    await expect(processLogoImage(truncated)).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('media storage', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'dealshub-storage-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('only accepts server-generated keys', () => {
    const key = newMediaKey('retailer-logos', 'webp');
    expect(isValidMediaKey(key)).toBe(true);
    expect(isValidMediaKey('retailer-logos/../../etc/passwd')).toBe(false);
    expect(isValidMediaKey('other/123.webp')).toBe(false);
  });

  it('writes, serves paths for and deletes local files', async () => {
    const storage = new LocalStorageDriver(dir, '/api/v1/media');
    const key = newMediaKey('retailer-logos', 'webp');
    await storage.put(key, Buffer.from('image-bytes'), 'image/webp');
    expect(await readFile(storage.absolutePath(key), 'utf8')).toBe('image-bytes');
    expect(storage.publicUrl(key)).toBe(`/api/v1/media/${key}`);
    await storage.delete(key);
    await expect(stat(storage.absolutePath(key))).rejects.toThrow();
    await expect(storage.delete(key)).resolves.toBeUndefined();
    expect(() => storage.absolutePath('../escape.webp')).toThrow(/Invalid media key/);
  });

  it('sends put/delete commands to S3 with immutable caching', async () => {
    const send = jest.fn().mockResolvedValue({});
    const storage = new S3StorageDriver({ send } as unknown as S3Client, 'dealshub-media', 'https://media.example.com');
    const key = newMediaKey('retailer-logos', 'webp');
    await storage.put(key, Buffer.from('x'), 'image/webp');
    await storage.delete(key);
    expect(send.mock.calls[0]![0].input).toMatchObject({
      Bucket: 'dealshub-media',
      Key: key,
      ContentType: 'image/webp',
      CacheControl: 'public, max-age=31536000, immutable',
    });
    expect(send.mock.calls[1]![0].input).toEqual({ Bucket: 'dealshub-media', Key: key });
    expect(storage.publicUrl(key)).toBe(`https://media.example.com/${key}`);
  });

  it('builds the configured driver', () => {
    const base = { MONGODB_URI: 'mongodb://localhost/x', JWT_ACCESS_SECRET: 'x'.repeat(32) };
    expect(createStorageDriver(parseEnv({ ...base, LOCAL_STORAGE_DIR: dir })).name).toBe('local');
    const s3 = createStorageDriver(
      parseEnv({
        ...base,
        STORAGE_DRIVER: 's3',
        S3_BUCKET: 'bucket',
        S3_REGION: 'ca-central-1',
        MEDIA_PUBLIC_BASE_URL: 'https://cdn.example.com/',
      }),
    );
    expect(s3.name).toBe('s3');
    expect(s3.publicUrl('retailer-logos/x.webp')).toBe('https://cdn.example.com/retailer-logos/x.webp');
  });
});
