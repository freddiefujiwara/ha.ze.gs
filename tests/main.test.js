import { afterEach, describe, expect, it, vi } from "vitest";

describe("main entry", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    document.body.innerHTML = "";
    delete window.api;
    delete window.youtubePlay;
  });

  it("mounts App.vue and bootstraps browser wiring", async () => {
    vi.resetModules();
    vi.useFakeTimers();
    const fetcher = vi.fn().mockResolvedValue({
      ok: true,
      text: vi
        .fn()
        .mockResolvedValue(
          '__statusCallback&&__statusCallback({"conditions":[{"Date":"now"}],"status":"cool"});',
        ),
    });
    vi.stubGlobal("fetch", fetcher);
    document.body.innerHTML = '<div id="app"></div>';

    await import("../src/main.js");
    await vi.advanceTimersByTimeAsync(0);

    expect(document.querySelector("h1")?.textContent).toBe("ha.ze.gs");
    const labels = [...document.querySelectorAll("a")].map(
      (link) => link.textContent.trim(),
    );
    expect(labels).toContain("Go Out");
    expect(labels).toContain("CarArrives");
    expect(document.getElementById("youtube_url")).not.toBeNull();
    expect(document.getElementById("voicetext")).not.toBeNull();
    expect(document.getElementById("api_token")).not.toBeNull();
    expect(document.getElementById("notification-container")).not.toBeNull();
    expect(typeof window.api).toBe("function");
    expect(typeof window.youtubePlay).toBe("function");
  });
});
