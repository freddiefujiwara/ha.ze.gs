import { DATA_API_DELAY_MS, ERROR_MESSAGES, STATUS_BACKOFF_MS, STATUS_INTERVAL_MS } from "./constants.js";
import {
  apiUrl,
  buildCarArrivalArgs,
  buildStatusUrl,
  initApp,
  parseApiCommands,
  parseYouTubeId,
  replaceHostTokens,
  resolveHost,
} from "./logic.js";
import { reportError } from "./notify.js";
import { initSpeakerVoice, markCurrentVoice, voiceChangeLinks } from "./speaker-voice.js";
import { bindTokenSettings, withApiToken } from "./token.js";
import { registerWebMcpTools } from "./webmcp.js";
import { buildWebMcpTools } from "./webmcp-tools.js";

/**
 * @param {Document} doc
 * @param {string} selector
 * @param {(link: HTMLAnchorElement) => Promise<void>} handler
 */
export const bindLinkClicks = (doc, selector, handler) => {
  doc.querySelectorAll(selector).forEach((link) =>
    link.addEventListener("click", async (event) => {
      event.preventDefault();
      await handler(link);
    }),
  );
};

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @param {Document} doc
 * @param {(signal?: AbortSignal) => Promise<unknown>} fetchLatest
 * @param {{ onSchedule?: (delayMs: number) => void }} [options]
 * @returns {() => void}
 */
export const scheduleLatestFetch = (doc, fetchLatest, { onSchedule } = {}) => {
  let timerId;
  let controller;
  const schedule = (delayMs) => ((timerId = setTimeout(run, delayMs)), onSchedule?.(delayMs));
  const nextDelay = (error) =>
    error?.name === "AbortError" ? STATUS_INTERVAL_MS : STATUS_INTERVAL_MS + STATUS_BACKOFF_MS;
  const run = async () => {
    controller?.abort();
    controller = new AbortController();
    try {
      await fetchLatest(controller.signal);
      schedule(STATUS_INTERVAL_MS);
    } catch (error) {
      if (error?.name !== "AbortError") reportError(doc, ERROR_MESSAGES.FETCH_STATUS, error);
      schedule(nextDelay(error));
    }
  };
  run();
  return () => clearTimeout(timerId);
};

const handleDataApi = async (doc, fetcher, dataApi) => {
  try {
    const apiCommands = parseApiCommands(dataApi);
    for (let index = 0; index < apiCommands.length; index += 1) {
      await fetcher(apiUrl(replaceHostTokens(apiCommands[index])));
      if (DATA_API_DELAY_MS > 0 && index < apiCommands.length - 1) await delay(DATA_API_DELAY_MS);
    }
  } catch (error) {
    reportError(doc, ERROR_MESSAGES.EXEC_COMMANDS, error);
  }
};

/**
 * @param {Document} doc
 * @param {typeof fetch} fetcher
 * @param {{
 *   youtubePlay: (host: string, volume?: string | number) => Promise<Response> | null,
 *   elements: {
 *     youtubeUrl: HTMLInputElement,
 *     speak: HTMLElement,
 *     speakTatami: HTMLElement,
 *     voicetext: HTMLInputElement
 *   }
 * }} instance
 */
export const wireEvents = (doc, fetcher, instance) => {
  const { elements } = instance;

  elements.youtubeUrl.addEventListener("blur", () => {
    if (elements.youtubeUrl.value && !parseYouTubeId(elements.youtubeUrl.value)) {
      reportError(doc, ERROR_MESSAGES.INVALID_URL, elements.youtubeUrl.value);
      elements.youtubeUrl.value = "";
    }
  });

  bindLinkClicks(doc, "a[data-api], a[data-status-action], a[data-message-key]", async (link) => {
    if (link.dataset.api) await handleDataApi(doc, fetcher, link.dataset.api);
    const voiceLink = voiceChangeLinks(doc).find(({ link: candidate }) => candidate === link);
    if (voiceLink) markCurrentVoice(doc, voiceLink.mode);
    if (link.dataset.messageKey === "car-arrival") await fetcher(apiUrl(buildCarArrivalArgs()));
    if (link.dataset.statusAction) await fetcher(buildStatusUrl({ s: "status", t: link.dataset.statusAction }));
  });

  doc.querySelectorAll("input[data-level-target], input[data-level-command]").forEach((input) => {
    input.addEventListener("change", async () => {
      const args = input.dataset.levelCommand
        ? [...JSON.parse(input.dataset.levelCommand), input.value]
        : ["dirigera-command", "level", input.dataset.levelTarget, input.value];
      await handleDataApi(doc, fetcher, JSON.stringify(args));
    });
  });

  bindLinkClicks(doc, "a[data-youtube-host], a[data-youtube-key]", async (link) => {
    const host = link.dataset.youtubeHost ?? resolveHost(link.dataset.youtubeKey);
    if (!host) return;
    const volume = link.dataset.youtubeVol;
    if (await instance.youtubePlay(host, volume)) elements.youtubeUrl.value = "";
  });

  [elements.speak, elements.speakTatami].forEach((link) => {
    link.addEventListener("click", async (event) => {
      event.preventDefault();
      if (!link.dataset.url) return;
      try {
        const response = await fetcher(link.dataset.url);
        if (response.ok) elements.voicetext.value = "";
      } catch (error) {
        reportError(doc, ERROR_MESSAGES.SEND_VOICE, error);
      }
    });
  });
};

/**
 * @param {Document} [doc]
 * @param {typeof fetch} [fetcher]
 * @returns {ReturnType<typeof initApp> | null}
 */
export const start = (doc = document, fetcher = fetch) => {
  const instance = initApp(doc, fetcher);
  if (!instance) return null;
  doc.querySelectorAll("a:not([data-external])").forEach((link) => link.setAttribute("href", "#"));
  scheduleLatestFetch(doc, instance.fetchLatest);
  initSpeakerVoice(doc, fetcher);
  wireEvents(doc, fetcher, instance);
  return instance;
};

export const bootstrapBrowser = (doc = document, fetcher = fetch) => {
  if (typeof window === "undefined") return null;
  const authedFetcher = withApiToken(fetcher);
  const instance = start(doc, authedFetcher);
  bindTokenSettings(doc);
  registerWebMcpTools(buildWebMcpTools({ doc, fetcher: authedFetcher, instance }));
  window.api = (args) => {
    authedFetcher(apiUrl(args));
  };
  window.youtubePlay = (host) => instance?.youtubePlay(host);
  return instance;
};
