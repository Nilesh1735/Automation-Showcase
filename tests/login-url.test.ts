import { describe, expect, it } from "vitest";
import { loginUrlFor, readLoginUrl } from "@/lib/meta/login-url";

describe("readLoginUrl", () => {
  it("reads the app and configuration from Meta's Login URL", () => {
    expect(
      readLoginUrl(
        " https://www.facebook.com/dialog/oauth?client_id=1438120711449733&config_id=3411167989074242&display=page&redirect_uri=https://yourdomain.com/auth/callback&response_type=code "
      )
    ).toEqual({ appId: "1438120711449733", configId: "3411167989074242" });
    expect(readLoginUrl("https://facebook.com/v23.0/dialog/oauth?client_id=12345678&config_id=98765432")).toEqual({
      appId: "12345678",
      configId: "98765432"
    });
  });

  it("takes a bare configuration ID", () => {
    expect(readLoginUrl("3411167989074242")).toEqual({ appId: null, configId: "3411167989074242" });
  });

  it("refuses other sites, other pages and URLs without a configuration", () => {
    expect(readLoginUrl("https://evil.example/dialog/oauth?client_id=1&config_id=3411167989074242")).toHaveProperty(
      "error"
    );
    expect(
      readLoginUrl("https://www.facebook.com.evil.example/dialog/oauth?config_id=3411167989074242")
    ).toHaveProperty("error");
    expect(readLoginUrl("http://www.facebook.com/dialog/oauth?client_id=12345678&config_id=98765432")).toHaveProperty(
      "error"
    );
    expect(readLoginUrl("https://www.facebook.com/settings?client_id=12345678&config_id=98765432")).toHaveProperty(
      "error"
    );
    expect(readLoginUrl("https://www.facebook.com/dialog/oauth?client_id=12345678")).toHaveProperty("error");
    expect(readLoginUrl("https://www.facebook.com/dialog/oauth?config_id=98765432")).toHaveProperty("error");
    expect(readLoginUrl("not a url")).toHaveProperty("error");
  });

  it("shows a saved one again", () => {
    expect(loginUrlFor("12345678", "98765432")).toBe(
      "https://www.facebook.com/dialog/oauth?client_id=12345678&config_id=98765432"
    );
  });
});
