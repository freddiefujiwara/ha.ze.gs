import { API_BASE_URL } from "./constants.js";

const VOICE_COMMAND = "google-home-speaker-wrapper-change-voice";

/**
 * @param {Document} doc
 * @returns {Array<{ link: HTMLAnchorElement, mode: string }>}
 */
export const voiceChangeLinks = (doc) =>
  [...doc.querySelectorAll("a[data-api]")].flatMap((link) => {
    try {
      const [command, mode] = JSON.parse(link.dataset.api);
      return command === VOICE_COMMAND && typeof mode === "string" ? [{ link, mode }] : [];
    } catch {
      return [];
    }
  });

/**
 * @param {Document} doc
 * @param {string | null} currentMode
 */
export const markCurrentVoice = (doc, currentMode) => {
  voiceChangeLinks(doc).forEach(({ link, mode }) => {
    const isCurrent = mode === currentMode;
    link.classList.toggle("is-disabled", isCurrent);
    if (isCurrent) link.setAttribute("aria-disabled", "true");
    else link.removeAttribute("aria-disabled");
  });
};

/**
 * @param {Document} doc
 * @param {typeof fetch} fetcher
 * @param {{ apiBaseUrl?: string }} [options]
 * @returns {Promise<string | null>}
 */
export const fetchCurrentVoice = async (doc, fetcher, { apiBaseUrl = API_BASE_URL } = {}) => {
  try {
    const response = await fetcher(`${apiBaseUrl}/speaker-voice.json`);
    if (!response.ok) return null;
    const { voice } = await response.json();
    return typeof voice === "string" ? voice : null;
  } catch {
    return null;
  }
};

/**
 * @param {Document} doc
 * @param {typeof fetch} fetcher
 * @param {{ apiBaseUrl?: string }} [options]
 */
export const initSpeakerVoice = async (doc, fetcher, options) => {
  markCurrentVoice(doc, await fetchCurrentVoice(doc, fetcher, options));
};
