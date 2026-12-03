import { describe, expect, it } from "vitest";
import { canControlSecurity } from "@/lib/device-access";

describe("security controls require an Owner and a connected device", () => {
  it("allows an Owner to control a connected system", () => {
    expect(canControlSecurity(true, true)).toBe(true);
  });

  it("blocks an Owner while no device is connected", () => {
    expect(canControlSecurity(true, false)).toBe(false);
  });

  it("keeps connected system controls unavailable to Viewers", () => {
    expect(canControlSecurity(false, true)).toBe(false);
  });
});