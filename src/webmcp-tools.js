import { getApiToken } from "./token.js";
import { fetchCurrentVoice, voiceChangeLinks } from "./speaker-voice.js";

// Read-only WebMCP tools for this panel. They only report what the page
// already shows or reads; none of them turns a device on or off.

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const STATUS_CELLS = { airCondition: "AirCondition", date: "Date", temperature: "Temperature", humidity: "Humid" };
const READ_ONLY = { readOnlyHint: true };

const cellText = (element) => String(element.innerText || element.textContent || "").trim();

const clampLimit = (value) => {
  const number = Number.isInteger(value) ? value : DEFAULT_LIMIT;
  return Math.min(Math.max(number, 1), MAX_LIMIT);
};

const actionLabels = (container) =>
  [...container.querySelectorAll("a:not([data-external])")].map((link) => cellText(link)).filter(Boolean);

/**
 * @param {HTMLTableRowElement} row
 * @returns {Record<string, unknown> | null}
 */
const describeRow = (row) => {
  const [nameCell, actionCell] = row.querySelectorAll("td");
  if (!nameCell || !actionCell) return null;
  const device = { device: cellText(nameCell), actions: actionLabels(actionCell) };
  const current = actionCell.querySelector('a[aria-disabled="true"]');
  if (current) device.currentAction = cellText(current);
  const slider = actionCell.querySelector('input[type="range"]');
  if (slider) device.brightnessSlider = { min: Number(slider.min), max: Number(slider.max), value: Number(slider.value) };
  if (actionCell.querySelector("textarea")) device.takesText = true;
  return device;
};

/**
 * Reads the status cards (A/C mode, time, temperature, humidity) as the page shows them.
 * @param {Document} doc
 * @returns {Record<string, string> | null}
 */
export const readStatusCells = (doc) => {
  const entries = Object.entries(STATUS_CELLS).map(([key, id]) => [key, doc.getElementById(id)]);
  if (entries.some(([, element]) => !element)) return null;
  return Object.fromEntries(entries.map(([key, element]) => [key, cellText(element)]));
};

/**
 * @param {{
 *   doc: Document,
 *   fetcher: typeof fetch,
 *   instance?: { fetchLatest?: (signal?: AbortSignal) => Promise<unknown> } | null,
 *   storage?: Storage
 * }} params
 * @returns {Array<Record<string, unknown>>}
 */
export const buildWebMcpTools = ({ doc, fetcher, instance = null, storage } = {}) => [
  {
    name: "get_home_status",
    description:
      "Get the home status cards shown on the panel: air conditioner mode, time of the reading, room temperature and humidity. Set refresh to true to reload them from the status sheet first.",
    inputSchema: {
      type: "object",
      properties: {
        refresh: { type: "boolean", description: "Reload the latest reading before answering. Default false." },
      },
    },
    annotations: READ_ONLY,
    execute: async ({ refresh = false } = {}) => {
      let refreshed = false;
      if (refresh) {
        if (!instance?.fetchLatest) return { error: "The panel is not ready, so the status cannot be reloaded." };
        try {
          refreshed = Boolean(await instance.fetchLatest());
        } catch (error) {
          return { error: `Could not reload the status: ${error?.message ?? error}` };
        }
      }
      const status = readStatusCells(doc);
      if (!status) return { error: "This page has no status cards." };
      return refresh ? { ...status, refreshed } : status;
    },
  },
  {
    name: "list_devices",
    description:
      "List the devices on the home control panel and the buttons each one has (On/Off, Cool/Hot, volume and so on). Lists only; it does not press anything. brightnessSlider.value is the slider position on this page, not a reading from the light.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Only devices whose name contains this text (case-insensitive).", maxLength: 50 },
        limit: { type: "integer", description: "Max devices to return. Default 20.", minimum: 1, maximum: MAX_LIMIT },
      },
    },
    annotations: READ_ONLY,
    execute: async ({ query = "", limit } = {}) => {
      const rows = [...doc.querySelectorAll("table.stack-table tbody tr")].map(describeRow).filter(Boolean);
      if (!rows.length) return { error: "No device table is shown on this page." };
      const needle = String(query).trim().toLowerCase();
      const matches = needle ? rows.filter(({ device }) => device.toLowerCase().includes(needle)) : rows;
      const shortcuts = [...doc.querySelectorAll(".header-buttons a")].map((link) => cellText(link)).filter(Boolean);
      return {
        total: matches.length,
        devices: matches.slice(0, clampLimit(limit)),
        shortcuts,
        apiTokenSet: Boolean(getApiToken(storage)),
      };
    },
  },
  {
    name: "get_speaker_voice",
    description:
      "Get which voice engine the home speakers currently use for spoken announcements, and the engines the panel can switch between.",
    inputSchema: { type: "object", properties: {} },
    annotations: READ_ONLY,
    execute: async () => {
      const available = voiceChangeLinks(doc).map(({ mode }) => mode);
      const current = await fetchCurrentVoice(doc, fetcher);
      if (current === null) return { error: "Could not read the current voice from the home server.", available };
      return { current, available };
    },
  },
];
