import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useIsFetching } from "@tanstack/react-query";
import {
  useAgentContext,
  useSaveAgentContext,
  useSaveSkillContext,
  useSkillContext,
} from "./project-context";

function wrap() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

const context = (...paths: string[]) => ({
  documents: paths.map((path) => ({ path, type: "specs", tokens: 10, status: "ok" })),
  inherited: [],
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("context attachment hooks", () => {
  it("sends two quick saves one after the other and ends on the last list", async () => {
    const sent: string[][] = [];
    const release: Array<() => void> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) => {
        if (init?.method !== "PUT") return Promise.resolve(json(context()));
        const { paths } = JSON.parse(String(init.body)) as { paths: string[] };
        sent.push(paths);
        return new Promise<Response>((resolve) => release.push(() => resolve(json(context(...paths)))));
      }),
    );
    const { result } = renderHook(
      () => ({ saved: useAgentContext("ag1", "r1"), save: useSaveAgentContext("ag1", "r1") }),
      { wrapper: wrap() },
    );
    await waitFor(() => expect(result.current.saved.isSuccess).toBe(true));

    await act(async () => {
      result.current.save.mutate(["specs/a.md"]);
      result.current.save.mutate(["specs/a.md", "specs/b.md"]);
    });
    await waitFor(() => expect(sent.length).toBeGreaterThan(0));
    await act(async () => {});
    expect(sent).toEqual([["specs/a.md"]]);

    await act(async () => release[0]!());
    await waitFor(() => expect(sent).toEqual([["specs/a.md"], ["specs/a.md", "specs/b.md"]]));

    await act(async () => release[1]!());
    await waitFor(() =>
      expect(result.current.saved.data?.documents.map((d) => d.path)).toEqual(["specs/a.md", "specs/b.md"]),
    );
  });

  it("keeps the last saved list when a save fails and reports the error to the caller", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) =>
        init?.method === "PUT"
          ? json({ error: { code: "internal", message: "boom" } }, 500)
          : json(context("specs/a.md")),
      ),
    );
    const onSettled = vi.fn();
    const { result } = renderHook(
      () => ({ saved: useAgentContext("ag1", "r1"), save: useSaveAgentContext("ag1", "r1") }),
      { wrapper: wrap() },
    );
    await waitFor(() => expect(result.current.saved.isSuccess).toBe(true));

    act(() => result.current.save.mutate(["specs/a.md", "specs/b.md"], { onSettled }));
    await waitFor(() => expect(result.current.save.isError).toBe(true));

    expect(onSettled.mock.calls[0]![1]).toBeInstanceOf(Error);
    expect(result.current.saved.data?.documents.map((d) => d.path)).toEqual(["specs/a.md"]);
  });
});

const owners = [
  {
    owner: "agent",
    useContext: () => ({
      saved: useAgentContext("ag1", "r1"),
      save: useSaveAgentContext("ag1", "r1"),
    }),
  },
  {
    owner: "skill",
    useContext: () => ({
      saved: useSkillContext("sk1", "r1"),
      save: useSaveSkillContext("sk1", "r1"),
    }),
  },
];

describe.each(owners)("saving the $owner context while a read is in flight", ({ useContext }) => {
  it("keeps the saved list when an older refetch answers after the save", async () => {
    let gets = 0;
    let releaseOldGet = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        if (init?.method === "PUT") return Promise.resolve(json(context("specs/new.md")));
        gets += 1;
        if (gets === 1) return Promise.resolve(json(context("specs/old.md")));
        return new Promise<Response>((resolve) => {
          releaseOldGet = () => resolve(json(context("specs/old.md")));
        });
      }),
    );
    const { result } = renderHook(() => ({ ...useContext(), fetching: useIsFetching() }), {
      wrapper: wrap(),
    });
    const paths = () => result.current.saved.data?.documents.map((d) => d.path);
    await waitFor(() => expect(paths()).toEqual(["specs/old.md"]));

    act(() => {
      void result.current.saved.refetch();
    });
    await waitFor(() => expect(result.current.fetching).toBe(1));
    expect(gets).toBe(2);

    act(() => result.current.save.mutate(["specs/new.md"]));
    await waitFor(() => expect(result.current.save.isSuccess).toBe(true));
    await waitFor(() => expect(paths()).toEqual(["specs/new.md"]));

    await act(async () => releaseOldGet());
    await waitFor(() => expect(result.current.fetching).toBe(0));
    expect(paths()).toEqual(["specs/new.md"]);
  });

  it("reads the server's saved list again when a save fails before the first read answered", async () => {
    let gets = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        if (init?.method === "PUT") {
          return Promise.resolve(json({ error: { code: "internal", message: "boom" } }, 500));
        }
        gets += 1;
        if (gets === 1) return new Promise<Response>(() => {});
        return Promise.resolve(json(context("specs/server.md")));
      }),
    );
    const { result } = renderHook(useContext, { wrapper: wrap() });
    await waitFor(() => expect(gets).toBe(1));
    expect(result.current.saved.data).toBeUndefined();

    act(() => result.current.save.mutate(["specs/unsaved.md"]));
    await waitFor(() => expect(result.current.save.isError).toBe(true));

    await waitFor(() =>
      expect(result.current.saved.data?.documents.map((d) => d.path)).toEqual(["specs/server.md"]),
    );
  });

  it("settles a failed save and sends the queued one while the refetch is still open", async () => {
    let gets = 0;
    const sent: string[][] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        if (init?.method === "PUT") {
          sent.push((JSON.parse(String(init.body)) as { paths: string[] }).paths);
          return Promise.resolve(json({ error: { code: "internal", message: "boom" } }, 500));
        }
        gets += 1;
        if (gets === 1) return Promise.resolve(json(context("specs/old.md")));
        return new Promise<Response>(() => {});
      }),
    );
    const onSettled = vi.fn();
    const { result } = renderHook(() => ({ first: useContext(), second: useContext() }), {
      wrapper: wrap(),
    });
    await waitFor(() => expect(result.current.first.saved.data).toBeDefined());

    act(() => {
      result.current.first.save.mutate(["specs/a.md"], { onSettled });
      result.current.second.save.mutate(["specs/b.md"]);
    });

    await waitFor(() => expect(sent).toEqual([["specs/a.md"], ["specs/b.md"]]));
    await waitFor(() => expect(result.current.first.save.isError).toBe(true));
    expect(onSettled).toHaveBeenCalledTimes(1);
    expect(onSettled.mock.calls[0]![1]).toBeInstanceOf(Error);
    expect(gets).toBeGreaterThan(1);
  });
});
