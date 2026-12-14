import { describe, expect, it, vi } from "vitest";
import {
  fetchCurrentVoice,
  initSpeakerVoice,
  markCurrentVoice,
  voiceChangeLinks,
} from "../src/speaker-voice.js";

const setupDoc = () => {
  document.body.innerHTML = `
    <a href="#" data-api='["google-home-speaker-wrapper-change-voice","edge"]'>Edge</a>
    <a href="#" data-api='["google-home-speaker-wrapper-change-voice","gtts"]'>GTTS</a>
    <a href="#" data-api='["dirigera-command","on","tatami"]'>On</a>
    <a href="#" data-api='not json'>Broken</a>
    <a href="#" data-api='["google-home-speaker-wrapper-change-voice",42]'>Numeric</a>`;
  return document;
};

describe("voiceChangeLinks", () => {
  it("collects only voice change links with a string mode", () => {
    const links = voiceChangeLinks(setupDoc());
    expect(links.map(({ mode }) => mode)).toEqual(["edge", "gtts"]);
  });
});

describe("markCurrentVoice", () => {
  it("disables only the current voice link", () => {
    const doc = setupDoc();
    markCurrentVoice(doc, "edge");
    const [edge, gtts] = voiceChangeLinks(doc).map(({ link }) => link);
    expect(edge.classList.contains("is-disabled")).toBe(true);
    expect(edge.getAttribute("aria-disabled")).toBe("true");
    expect(gtts.classList.contains("is-disabled")).toBe(false);
    expect(gtts.hasAttribute("aria-disabled")).toBe(false);
  });

  it("clears the disabled mark when the mode changes", () => {
    const doc = setupDoc();
    markCurrentVoice(doc, "edge");
    markCurrentVoice(doc, "gtts");
    const [edge, gtts] = voiceChangeLinks(doc).map(({ link }) => link);
    expect(edge.classList.contains("is-disabled")).toBe(false);
    expect(edge.hasAttribute("aria-disabled")).toBe(false);
    expect(gtts.classList.contains("is-disabled")).toBe(true);
  });

  it("marks nothing when the current mode is unknown", () => {
    const doc = setupDoc();
    markCurrentVoice(doc, null);
    expect(doc.querySelectorAll(".is-disabled")).toHaveLength(0);
  });
});

describe("fetchCurrentVoice", () => {
  it("reads the voice from speaker-voice.json", async () => {
    const fetcher = vi.fn(async () => ({ ok: true, json: async () => ({ voice: "edge" }) }));
    await expect(fetchCurrentVoice(setupDoc(), fetcher, { apiBaseUrl: "https://api.example" }))
      .resolves.toBe("edge");
    expect(fetcher).toHaveBeenCalledWith("https://api.example/speaker-voice.json");
  });

  it("returns null on a non-ok response", async () => {
    const fetcher = vi.fn(async () => ({ ok: false, json: async () => ({}) }));
    await expect(fetchCurrentVoice(setupDoc(), fetcher)).resolves.toBeNull();
  });

  it("returns null when voice is not a string", async () => {
    const fetcher = vi.fn(async () => ({ ok: true, json: async () => ({ voice: 42 }) }));
    await expect(fetchCurrentVoice(setupDoc(), fetcher)).resolves.toBeNull();
  });

  it("returns null when the fetch fails", async () => {
    const fetcher = vi.fn(async () => { throw new Error("offline"); });
    await expect(fetchCurrentVoice(setupDoc(), fetcher)).resolves.toBeNull();
  });
});

describe("initSpeakerVoice", () => {
  it("marks the fetched current voice", async () => {
    const doc = setupDoc();
    const fetcher = vi.fn(async () => ({ ok: true, json: async () => ({ voice: "gtts" }) }));
    await initSpeakerVoice(doc, fetcher);
    const [edge, gtts] = voiceChangeLinks(doc).map(({ link }) => link);
    expect(edge.classList.contains("is-disabled")).toBe(false);
    expect(gtts.classList.contains("is-disabled")).toBe(true);
  });
});
