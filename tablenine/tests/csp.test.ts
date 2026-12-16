import { describe, expect, it } from "vitest";
import { contentSecurityPolicy } from "../src/lib/csp";

const policy = (path: string, frameAncestors = "", dev = false) =>
  contentSecurityPolicy({ nonce: "abc123", path, frameAncestors, dev });

describe("contentSecurityPolicy", () => {
  it("allows scripts only with this request's nonce", () => {
    const csp = policy("/");
    expect(csp).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("upgrade-insecure-requests");
  });

  it("lets only the listed https sites frame the diner pages", () => {
    const csp = policy("/t/abc", "https://automation.agentninestudio.com http://bad.example javascript:x");
    expect(csp).toContain("frame-ancestors 'self' https://automation.agentninestudio.com;");
  });

  it("never lets the staff portal be framed", () => {
    expect(policy("/admin/orders", "https://automation.agentninestudio.com")).toContain("frame-ancestors 'none'");
  });

  it("allows Razorpay Checkout and Supabase live updates", () => {
    const csp = policy("/t/abc");
    expect(csp).toContain("frame-src https://api.razorpay.com https://checkout.razorpay.com");
    expect(csp).toContain("wss://*.supabase.co");
  });

  it("adds unsafe-eval only in development", () => {
    expect(policy("/", "", true)).toContain("'unsafe-eval'");
  });

  it("allows Cloudflare Turnstile only when it is on", () => {
    expect(policy("/t/abc")).not.toContain("challenges.cloudflare.com");
    const csp = contentSecurityPolicy({
      nonce: "abc123",
      path: "/t/abc",
      frameAncestors: "",
      dev: false,
      turnstile: true
    });
    expect(csp).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic' https://challenges.cloudflare.com");
    expect(csp).toContain(
      "frame-src https://api.razorpay.com https://checkout.razorpay.com https://challenges.cloudflare.com"
    );
  });
});
