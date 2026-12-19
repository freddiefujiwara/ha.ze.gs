import { describe, expect, it, vi } from "vitest";
import { getModelContext, registerWebMcpTools } from "../src/webmcp.js";

const fakeModelContext = () => {
  const calls = [];
  return { calls, registerTool: vi.fn((tool, options) => void calls.push({ tool, options })) };
};

const tools = [
  { name: "one", execute: async () => ({}) },
  { name: "two", execute: async () => ({}) },
];

describe("getModelContext", () => {
  it("returns null when WebMCP is not supported", () => {
    expect(getModelContext({})).toBeNull();
    expect(getModelContext(null)).toBeNull();
    expect(getModelContext({ document: { modelContext: {} } })).toBeNull();
  });

  it("prefers document.modelContext over navigator.modelContext", () => {
    const fromDocument = fakeModelContext();
    const fromNavigator = fakeModelContext();
    expect(getModelContext({ document: { modelContext: fromDocument }, navigator: { modelContext: fromNavigator } })).toBe(
      fromDocument,
    );
    expect(getModelContext({ navigator: { modelContext: fromNavigator } })).toBe(fromNavigator);
  });

  it("reads globalThis by default", () => {
    expect(getModelContext()).toBeNull();
  });
});

describe("registerWebMcpTools", () => {
  it("does nothing when WebMCP is not supported", () => {
    expect(registerWebMcpTools(tools, { scope: {} })).toBeNull();
    expect(registerWebMcpTools(tools)).toBeNull();
  });

  it("registers every tool with one abort signal", () => {
    const modelContext = fakeModelContext();
    const controller = registerWebMcpTools(tools, { scope: { document: { modelContext } } });
    expect(modelContext.calls.map(({ tool }) => tool.name)).toEqual(["one", "two"]);
    expect(modelContext.calls.every(({ options }) => options.signal === controller.signal)).toBe(true);
    expect(controller.signal.aborted).toBe(false);
    controller.abort();
    expect(modelContext.calls[0].options.signal.aborted).toBe(true);
  });

  it("aborts when the caller's signal aborts", () => {
    const modelContext = fakeModelContext();
    const outer = new AbortController();
    const controller = registerWebMcpTools(tools, { scope: { navigator: { modelContext } }, signal: outer.signal });
    outer.abort();
    expect(controller.signal.aborted).toBe(true);
  });

  it("starts aborted when the caller's signal is already aborted", () => {
    const modelContext = fakeModelContext();
    const outer = new AbortController();
    outer.abort();
    const controller = registerWebMcpTools(tools, { scope: { document: { modelContext } }, signal: outer.signal });
    expect(controller.signal.aborted).toBe(true);
  });

  it("keeps going when one registration throws or rejects", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const modelContext = {
      registerTool: vi
        .fn()
        .mockImplementationOnce(() => {
          throw new Error("bad");
        })
        .mockImplementationOnce(() => Promise.reject(new Error("later"))),
    };
    registerWebMcpTools(tools, { scope: { document: { modelContext } } });
    await Promise.resolve();
    expect(modelContext.registerTool).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith("[webmcp] could not register", "one", expect.any(Error));
    expect(warn).toHaveBeenCalledWith("[webmcp] could not register", "two", expect.any(Error));
    warn.mockRestore();
  });
});
