import { describe, it, expect } from "vitest";
import { textureLimitExcess } from "../domain/imageExport/textureLimit";

describe("textureLimitExcess (GitHub issue #1150)", () => {
  it("is null when both sides fit", () => {
    expect(textureLimitExcess(4096, 2048, 4096)).toBeNull();
  });

  it("names the size and the limit when a side is above it", () => {
    expect(textureLimitExcess(32768, 16384, 16384)).toEqual({ width: 32768, height: 16384, limit: 16384 });
    expect(textureLimitExcess(100, 5000.2, 4096)).toEqual({ width: 100, height: 5001, limit: 4096 });
  });

  it("is null when the limit is unknown", () => {
    expect(textureLimitExcess(99999, 99999, null)).toBeNull();
  });
});
