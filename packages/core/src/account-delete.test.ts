import { ObjectId } from "mongodb";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ collections: vi.fn(), getDb: vi.fn() }));
vi.mock("./db", () => mocks);

import { deleteAccount } from "./account";

const userId = "64b000000000000000000001";

describe("deleteAccount", () => {
  const eventsDeleteMany = vi.fn();
  const usersDeleteOne = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    const other = () => ({ deleteMany: vi.fn(), updateMany: vi.fn(), insertOne: vi.fn() });
    const named: Record<string, unknown> = {
      users: { findOne: async () => ({ _id: new ObjectId(userId) }), deleteOne: usersDeleteOne },
      subscriptions: {
        ...other(),
        find: () => ({
          toArray: async () => [
            { service: "cbc", enabled: true, config: { kindleEmail: "Jane.Doe@Kindle.com" } },
            { service: "bbc", enabled: true, config: { kindleEmail: "jane.doe@kindle.com" } },
          ],
        }),
      },
      deliveryEvents: { deleteMany: eventsDeleteMany },
    };
    mocks.collections.mockResolvedValue(new Proxy(named, {
      // `then` must stay undefined, or awaiting the proxy treats it as a promise.
      get: (t, key: string) => (key === "then" ? undefined : (t[key] ??= other())),
    }));
    mocks.getDb.mockResolvedValue({ collection: other });
  });

  it("deletes delivery events stored lowercase for a mixed-case Kindle address", async () => {
    await deleteAccount(userId, {}, new Date());
    expect(eventsDeleteMany).toHaveBeenCalledWith({ to: { $in: ["jane.doe@kindle.com"] } });
    expect(usersDeleteOne).toHaveBeenCalled();
  });
});
