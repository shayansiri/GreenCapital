import { describe, expect, it } from "vitest";
import { browserLabel, deviceKind, deviceLabel, parseUserAgent } from "@/lib/device";

describe("user agent summary", () => {
  it("names common browsers, systems and device types", () => {
    expect(parseUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36")).toEqual({
      browser: "Chrome 129",
      os: "Windows 10/11",
      type: "desktop",
    });
    expect(parseUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1")).toEqual({
      browser: "Safari 17",
      os: "iOS 17",
      type: "mobile",
    });
    expect(parseUserAgent("Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36")).toMatchObject({
      browser: "Samsung Internet 25",
      os: "Android 14",
      type: "mobile",
    });
    expect(parseUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36 Edg/128.0.0.0").browser).toBe("Edge 128");
    expect(parseUserAgent("Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:131.0) Gecko/20100101 Firefox/131.0")).toEqual({ browser: "Firefox 131", os: "Linux", type: "desktop" });
    expect(parseUserAgent("Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36").type).toBe("tablet");
  });

  it("copes with nothing to go on", () => {
    expect(deviceLabel(null)).toBe("نامشخص · نامشخص · نامشخص");
    expect(deviceLabel("curl/8.5.0")).toBe("نامشخص · نامشخص · نامشخص");
  });
});

describe("kind of device", () => {
  const WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36";
  const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";
  const PHONE = "Mozilla/5.0 (Linux; Android 14; SM-A525F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";
  const DESKTOP_MODE = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

  it("tells a phone, a tablet, a laptop and a computer apart", () => {
    expect(deviceKind(PHONE)).toBe("mobile");
    expect(deviceKind("Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36")).toBe("tablet");
    expect(deviceKind(WIN)).toBe("computer");
    expect(deviceKind(WIN, { platform: "Win32" })).toBe("computer");
    expect(deviceKind(WIN, { platform: "Win32", battery: true })).toBe("laptop");
    expect(deviceKind(MAC, { platform: "MacIntel", touch: 0, battery: true })).toBe("laptop");
  });

  it("sees through an iPad or a phone asking for the desktop site", () => {
    expect(deviceKind(MAC, { platform: "MacIntel", touch: 5 })).toBe("tablet");
    expect(deviceKind(DESKTOP_MODE, { platform: "Linux armv8l", touch: 5 })).toBe("mobile");
    expect(deviceKind(DESKTOP_MODE, { platform: "Linux x86_64", touch: 0 })).toBe("computer");
  });

  it("goes by the profile alone, and says so when there is nothing to go on", () => {
    expect(deviceKind(null, { platform: "iPhone" })).toBe("mobile");
    expect(deviceKind(null, { platform: "Win32", battery: true })).toBe("laptop");
    expect(deviceKind("curl/8.5.0")).toBe("unknown");
    expect(deviceKind(null)).toBe("unknown");
    expect(browserLabel(WIN)).toBe("Chrome 129 · Windows 10/11");
  });
});
