/**
 * @jest-environment node
 */
import { getAvailableCityPaths, resetAvailableCityPathsCache } from "@/features/location/available-city-paths";
import { canada, ontario, toronto } from "../fixtures/locations";

const tree = [{ ...canada, regions: [{ ...ontario, cities: [toronto] }] }];

function mockFetchOnce(impl: () => Promise<Partial<Response>>) {
  return jest.spyOn(globalThis, "fetch").mockImplementation(impl as never);
}

describe("getAvailableCityPaths", () => {
  beforeEach(() => resetAvailableCityPathsCache());
  afterEach(() => jest.restoreAllMocks());

  it("builds city paths from the location tree and caches them", async () => {
    const fetchSpy = mockFetchOnce(async () => ({ ok: true, status: 200, json: async () => ({ success: true, data: tree }) }));

    const paths = await getAvailableCityPaths();
    await getAvailableCityPaths();

    expect([...(paths ?? [])]).toEqual(["/ca/ontario/toronto"]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("fails open (null) when the API cannot be reached", async () => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    mockFetchOnce(async () => Promise.reject(new TypeError("fetch failed")));

    await expect(getAvailableCityPaths()).resolves.toBeNull();
  });
});
