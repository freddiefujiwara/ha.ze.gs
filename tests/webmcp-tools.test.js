import { afterEach, describe, expect, it, vi } from "vitest";
import { buildWebMcpTools, readStatusCells } from "../src/webmcp-tools.js";

const PANEL_HTML = `
  <div class="header-buttons"><a href="#" data-api="[]">Go Out</a></div>
  <p id="AirCondition">cool</p>
  <p id="Date">Dec 19 08:30</p>
  <p id="Temperature">21C</p>
  <p id="Humid">45%</p>
  <table class="stack-table">
    <tbody>
      <tr>
        <td>Living</td>
        <td>
          <a href="#" data-api='["switchbot-command","-d","device:living","-c","turnOn"]'>On</a>
          <a href="#" data-api='["switchbot-command","-d","device:living","-c","turnOff"]'>Off</a>
          <input type="range" min="1" max="100" value="60" />
        </td>
      </tr>
      <tr>
        <td>Voice Change</td>
        <td>
          <a href="#" data-api='["google-home-speaker-wrapper-change-voice","edge"]' aria-disabled="true">Edge</a>
          <a href="#" data-api='["google-home-speaker-wrapper-change-voice","gtts"]'>GTTS</a>
        </td>
      </tr>
      <tr>
        <td>Voice</td>
        <td><textarea id="voicetext"></textarea><a href="#">Nest Wifi</a><a href="#"></a></td>
      </tr>
      <tr>
        <td>Alarm</td>
        <td><a href="https://example.com/" data-external>example.com</a></td>
      </tr>
      <tr><td>Broken row</td></tr>
    </tbody>
  </table>
`;

const buildDoc = (html = PANEL_HTML) => {
  const doc = window.document.implementation.createHTMLDocument("test");
  doc.body.innerHTML = html;
  return doc;
};

const memoryStorage = (token) => ({ getItem: vi.fn(() => token) });

const toolByName = (tools, name) => tools.find((tool) => tool.name === name);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("buildWebMcpTools", () => {
  it("builds read-only tools with schemas", () => {
    const tools = buildWebMcpTools({ doc: buildDoc(), fetcher: vi.fn() });
    expect(tools.map(({ name }) => name)).toEqual(["get_home_status", "list_devices", "get_speaker_voice"]);
    tools.forEach((tool) => {
      expect(tool.annotations.readOnlyHint).toBe(true);
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.description.length).toBeGreaterThan(20);
    });
  });

  it("works with no arguments", () => {
    expect(buildWebMcpTools()).toHaveLength(3);
  });
});

describe("get_home_status", () => {
  it("returns the status cards the page shows", async () => {
    const tool = toolByName(buildWebMcpTools({ doc: buildDoc(), fetcher: vi.fn() }), "get_home_status");
    expect(await tool.execute()).toEqual({
      airCondition: "cool",
      date: "Dec 19 08:30",
      temperature: "21C",
      humidity: "45%",
    });
  });

  it("prefers innerText and handles empty cells", () => {
    const doc = buildDoc();
    doc.getElementById("AirCondition").innerText = "hot";
    doc.getElementById("Date").textContent = "";
    expect(readStatusCells(doc)).toMatchObject({ airCondition: "hot", date: "" });
  });

  it("reloads the status first when refresh is true", async () => {
    const doc = buildDoc();
    const fetchLatest = vi.fn(async () => {
      doc.getElementById("AirCondition").textContent = "dry";
      return { AirCondition: "dry" };
    });
    const tool = toolByName(buildWebMcpTools({ doc, fetcher: vi.fn(), instance: { fetchLatest } }), "get_home_status");
    expect(await tool.execute({ refresh: true })).toMatchObject({ airCondition: "dry", refreshed: true });
    fetchLatest.mockResolvedValueOnce(null);
    expect(await tool.execute({ refresh: true })).toMatchObject({ refreshed: false });
  });

  it("returns an error when the reload fails or the panel is not ready", async () => {
    const doc = buildDoc();
    const failing = { fetchLatest: vi.fn().mockRejectedValueOnce(new Error("offline")).mockRejectedValueOnce("nope") };
    const tool = toolByName(buildWebMcpTools({ doc, fetcher: vi.fn(), instance: failing }), "get_home_status");
    expect(await tool.execute({ refresh: true })).toEqual({ error: "Could not reload the status: offline" });
    expect(await tool.execute({ refresh: true })).toEqual({ error: "Could not reload the status: nope" });
    const noInstance = toolByName(buildWebMcpTools({ doc, fetcher: vi.fn() }), "get_home_status");
    expect(await noInstance.execute({ refresh: true })).toEqual({
      error: "The panel is not ready, so the status cannot be reloaded.",
    });
  });

  it("returns an error when the page has no status cards", async () => {
    const tool = toolByName(buildWebMcpTools({ doc: buildDoc("<p></p>"), fetcher: vi.fn() }), "get_home_status");
    expect(await tool.execute({})).toEqual({ error: "This page has no status cards." });
  });
});

describe("list_devices", () => {
  it("lists devices, their buttons and the token state", async () => {
    const tools = buildWebMcpTools({ doc: buildDoc(), fetcher: vi.fn(), storage: memoryStorage("secret") });
    const result = await toolByName(tools, "list_devices").execute();
    expect(result).toEqual({
      total: 4,
      devices: [
        { device: "Living", actions: ["On", "Off"], brightnessSlider: { min: 1, max: 100, value: 60 } },
        { device: "Voice Change", actions: ["Edge", "GTTS"], currentAction: "Edge" },
        { device: "Voice", actions: ["Nest Wifi"], takesText: true },
        { device: "Alarm", actions: [] },
      ],
      shortcuts: ["Go Out"],
      apiTokenSet: true,
    });
    expect(JSON.stringify(result)).not.toContain("secret");
  });

  it("filters by name and limits the list", async () => {
    const tool = toolByName(buildWebMcpTools({ doc: buildDoc(), fetcher: vi.fn(), storage: memoryStorage(null) }), "list_devices");
    const filtered = await tool.execute({ query: " voice ", limit: 1 });
    expect(filtered.total).toBe(2);
    expect(filtered.devices.map(({ device }) => device)).toEqual(["Voice Change"]);
    expect(filtered.apiTokenSet).toBe(false);
    expect((await tool.execute({ limit: 500 })).devices).toHaveLength(4);
    expect((await tool.execute({ limit: 0 })).devices).toHaveLength(1);
  });

  it("returns an error when there is no device table", async () => {
    const tool = toolByName(buildWebMcpTools({ doc: buildDoc("<p></p>"), fetcher: vi.fn() }), "list_devices");
    expect(await tool.execute({})).toEqual({ error: "No device table is shown on this page." });
  });
});

describe("get_speaker_voice", () => {
  it("returns the current voice and the choices", async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ voice: "gtts" }) });
    const tool = toolByName(buildWebMcpTools({ doc: buildDoc(), fetcher }), "get_speaker_voice");
    expect(await tool.execute()).toEqual({ current: "gtts", available: ["edge", "gtts"] });
    expect(fetcher).toHaveBeenCalledWith("https://home.example/speaker-voice.json");
  });

  it("returns an error when the server cannot be read", async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: false });
    const tool = toolByName(buildWebMcpTools({ doc: buildDoc(), fetcher }), "get_speaker_voice");
    expect(await tool.execute({})).toEqual({
      error: "Could not read the current voice from the home server.",
      available: ["edge", "gtts"],
    });
  });
});

describe("token state changes", () => {
  // There is no sign-in or session on this panel: the only credential is
  // the API token in browser storage, reported as a boolean. These tests
  // pin that the tools always read the current token state and never
  // return the token value itself.
  it("reflects token removal and replacement instead of a stale state", async () => {
    let token = "first-fixture-token";
    const storage = { getItem: vi.fn(() => token) };
    const tool = toolByName(buildWebMcpTools({ doc: buildDoc(), fetcher: vi.fn(), storage }), "list_devices");

    const withToken = await tool.execute({});
    expect(withToken.apiTokenSet).toBe(true);
    expect(JSON.stringify(withToken)).not.toContain("first-fixture-token");

    token = null;
    expect((await tool.execute({})).apiTokenSet).toBe(false);

    token = "second-fixture-token";
    const replaced = await tool.execute({});
    expect(replaced.apiTokenSet).toBe(true);
    expect(JSON.stringify(replaced)).not.toContain("second-fixture-token");
    expect(JSON.stringify(replaced)).not.toContain("first-fixture-token");
  });

  it("reports no token when storage is unavailable", async () => {
    const storage = {
      getItem: vi.fn(() => {
        throw new Error("storage blocked");
      }),
    };
    const result = await toolByName(buildWebMcpTools({ doc: buildDoc(), fetcher: vi.fn(), storage }), "list_devices").execute({});
    expect(result.apiTokenSet).toBe(false);
    expect(result.total).toBe(4);
  });

  it("never includes the token or device ids in any tool output or request", async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ voice: "gtts" }) });
    const storage = { getItem: vi.fn(() => "fixture-token-value") };
    const tools = buildWebMcpTools({ doc: buildDoc(), fetcher, storage });
    for (const tool of tools) {
      const result = await tool.execute({});
      expect(JSON.stringify(result)).not.toContain("fixture-token-value");
      expect(JSON.stringify(result)).not.toContain("device:living");
    }
    expect(JSON.stringify(fetcher.mock.calls)).not.toContain("fixture-token-value");
  });

  it("lists device labels without a token but exposes no credential", async () => {
    const tools = buildWebMcpTools({ doc: buildDoc(), fetcher: vi.fn(), storage: memoryStorage(null) });
    const listed = await toolByName(tools, "list_devices").execute({});
    expect(listed.total).toBe(4);
    expect(listed.apiTokenSet).toBe(false);
    expect(JSON.stringify(listed)).not.toContain("device:living");
  });
});

describe("startup registration", () => {
  it("registers the tools when the browser supports WebMCP", async () => {
    const registered = [];
    const doc = window.document;
    doc.body.innerHTML = `
      <textarea id="voicetext"></textarea>
      <a id="speak" href="#">Nest Wifi</a>
      <a id="speak_tatami" href="#">Tatami</a>
      <textarea id="youtube_url"></textarea>
      <div id="AirCondition"></div><div id="Date"></div><div id="Temperature"></div><div id="Humid"></div>
    `;
    Object.defineProperty(doc, "modelContext", {
      configurable: true,
      value: { registerTool: (tool, { signal }) => registered.push({ name: tool.name, signal }) },
    });
    const fetcher = vi.fn().mockResolvedValue({ ok: false, text: async () => "", json: async () => ({}) });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { bootstrapBrowser } = await import("../src/app.js");
    bootstrapBrowser(doc, fetcher);
    expect(registered.map(({ name }) => name)).toEqual(["get_home_status", "list_devices", "get_speaker_voice"]);
    expect(registered[0].signal.aborted).toBe(false);
    delete doc.modelContext;
  });
});
