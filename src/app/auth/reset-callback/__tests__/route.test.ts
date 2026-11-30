import { describe, expect, it, vi, beforeEach } from "vitest";
import { GET } from "@/app/auth/reset-callback/route";

const mockVerifyOtp = vi.fn();
const mockExchange = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => ({
    auth: {
      verifyOtp: mockVerifyOtp,
      exchangeCodeForSession: mockExchange,
    },
  }),
}));

const ORIGIN = "https://elecora.vercel.app";

/**
 * The reset callback accepts two link formats and sends a failed
 * link to /forgot-password with an explanation, never silently to
 * /login:
 * - ?token_hash=...&type=recovery (current): the whole token is in
 *   the email, so the link works in any browser — verified with
 *   verifyOtp({ token_hash, type: "recovery" }).
 * - ?code=... (older PKCE links, kept for links sent before the
 *   template change): exchanged with exchangeCodeForSession().
 */
describe("reset callback", () => {
  beforeEach(() => {
    mockVerifyOtp.mockReset();
    mockExchange.mockReset();
  });

  it("a token_hash link verifies with verifyOtp and lands on /reset-password", async () => {
    mockVerifyOtp.mockResolvedValue({ error: null });
    const res = await GET(
      new Request(`${ORIGIN}/auth/reset-callback?token_hash=abc123&type=recovery`)
    );
    expect(mockVerifyOtp).toHaveBeenCalledWith({
      token_hash: "abc123",
      type: "recovery",
    });
    expect(mockExchange).not.toHaveBeenCalled();
    expect(res.headers.get("location")).toBe(`${ORIGIN}/reset-password`);
  });

  it("a failed token_hash verification lands on /forgot-password with link_invalid", async () => {
    mockVerifyOtp.mockResolvedValue({ error: new Error("Token has expired") });
    const res = await GET(
      new Request(`${ORIGIN}/auth/reset-callback?token_hash=stale&type=recovery`)
    );
    expect(res.headers.get("location")).toBe(
      `${ORIGIN}/forgot-password?error=link_invalid`
    );
  });

  it("an older ?code= link still exchanges and lands on /reset-password", async () => {
    mockExchange.mockResolvedValue({ error: null });
    const res = await GET(
      new Request(`${ORIGIN}/auth/reset-callback?code=pkce-code`)
    );
    expect(mockExchange).toHaveBeenCalledWith("pkce-code");
    expect(mockVerifyOtp).not.toHaveBeenCalled();
    expect(res.headers.get("location")).toBe(`${ORIGIN}/reset-password`);
  });

  it("a link with neither token_hash nor code lands on /forgot-password with link_invalid", async () => {
    const res = await GET(new Request(`${ORIGIN}/auth/reset-callback`));
    expect(mockVerifyOtp).not.toHaveBeenCalled();
    expect(mockExchange).not.toHaveBeenCalled();
    expect(res.headers.get("location")).toBe(
      `${ORIGIN}/forgot-password?error=link_invalid`
    );
  });
});
