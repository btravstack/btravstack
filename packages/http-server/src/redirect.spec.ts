import { describe, expect, it } from "vitest";

import { returnTo } from "./redirect.js";

describe("returnTo", () => {
  it("reads the second character past what a URL parser drops", () => {
    // GIVEN paths whose second slash hides behind a tab, a line feed or a carriage return
    const hidden = ["/\t/evil.example", "/\n\\evil.example", "/\r\t/evil.example"];

    // WHEN each is checked, beside a path that merely contains one
    const answered = [...hidden, "/orders\t/1"].map(returnTo);

    // THEN the protocol-relative ones fall back to the root and the path survives
    expect(answered).toEqual(["/", "/", "/", "/orders\t/1"]);
  });
});
