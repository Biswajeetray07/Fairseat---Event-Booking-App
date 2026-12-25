import { beforeEach, describe, expect, it, vi } from "vitest";

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const success = (data: unknown) => answer(200, { success: true, data });
const failure = (status: number, code?: string) =>
  answer(status, { success: false, error: { message: "Not possible", code } });

describe("api", () => {
  const fetchMock = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>();
  let lib: typeof import("./api");

  /** The paths that were asked for, with the access token that was sent along. */
  const requests = () =>
    fetchMock.mock.calls.map(([url, init]) => {
      const token = (init.headers as Record<string, string>).Authorization;
      return token ? `${url.pathname} ${token}` : url.pathname;
    });

  beforeEach(async () => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    // Forgets who is signed in
    vi.resetModules();
    lib = await import("./api");
  });

  it("returns the data, and turns an error answer into an ApiError", async () => {
    fetchMock.mockResolvedValueOnce(success({ id: 1 }));
    expect(await lib.api("/api/events")).toEqual({ id: 1 });

    fetchMock.mockResolvedValueOnce(failure(409, "SEAT_TAKEN"));
    await expect(lib.api("/api/events")).rejects.toMatchObject({
      status: 409,
      code: "SEAT_TAKEN",
      message: "Not possible",
    });
  });

  it("uses status 0 when the server cannot be reached", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(lib.api("/api/events")).rejects.toMatchObject({ status: 0 });
  });

  it("gets one new token for all requests whose token has run out, and sends them again", async () => {
    lib.setAccessToken("old", "user-1");
    fetchMock.mockImplementation(async (url, init) => {
      if (url.pathname === "/api/auth/refresh") {
        return success({ accessToken: "new", userId: "user-1" });
      }
      const { Authorization } = init.headers as Record<string, string>;
      return Authorization === "Bearer new" ? success("ok") : failure(401);
    });

    const answers = await Promise.all([
      lib.api("/api/tickets", { auth: true }),
      lib.api("/api/bookings", { auth: true }),
    ]);
    expect(answers).toEqual(["ok", "ok"]);
    expect(requests().filter((path) => path === "/api/auth/refresh")).toHaveLength(1);
    expect(requests()).toContain("/api/tickets Bearer new");
    expect(requests()).toContain("/api/bookings Bearer new");
  });

  it("tells the app when the sign in is over", async () => {
    const onEnd = vi.fn();
    lib.onSessionEnd(onEnd);
    fetchMock.mockImplementation(async () => failure(401));
    await expect(lib.api("/api/tickets", { auth: true })).rejects.toMatchObject({ status: 401 });
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it("sends nothing for another account that signed in in another tab", async () => {
    const onChange = vi.fn();
    lib.onAccountChange(onChange);
    lib.setAccessToken("old", "user-1");
    fetchMock.mockResolvedValueOnce(failure(401));
    fetchMock.mockResolvedValueOnce(success({ accessToken: "new", userId: "user-2" }));

    await expect(
      lib.api("/api/bookings", { method: "POST", body: {}, auth: true }),
    ).rejects.toMatchObject({ code: "ACCOUNT_CHANGED" });
    expect(onChange).toHaveBeenCalledOnce();
    expect(requests()).toEqual(["/api/bookings Bearer old", "/api/auth/refresh"]);
  });
});
