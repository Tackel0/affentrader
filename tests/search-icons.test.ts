import { afterEach, expect, it, vi } from "vitest";
import { requestListIcon } from "@/lib/market/listIcons";

afterEach(() => vi.unstubAllGlobals());

it("limits concurrent list icons across searches and watchlists, drops stale rows and shares requests", () => {
  const images: { src: string; onload(): void; onerror(): void }[] = [];
  vi.stubGlobal("Image", class {
    src = "";
    onload = vi.fn();
    onerror = vi.fn();
    constructor() { images.push(this); }
  });
  const stale = vi.fn(), visible = vi.fn();
  const cancel = ["a", "b", "c", "d", "e"].map(url => requestListIcon(url, stale));
  expect(images.map(image => image.src)).toEqual(["a", "b", "c"]);
  for (const remove of cancel) remove();
  requestListIcon("a", visible);
  requestListIcon("f", visible);
  expect(images).toHaveLength(3);
  images[1].onerror();
  expect(images.map(image => image.src)).toEqual(["a", "b", "c", "f"]);
  images[0].onload();
  images[2].onload();
  images[3].onerror();
  expect(visible.mock.calls).toEqual([[true], [false]]);
  expect(stale).not.toHaveBeenCalled();
});
