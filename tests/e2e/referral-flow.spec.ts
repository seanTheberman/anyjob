import { expect, test } from "@playwright/test";
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());
const buyer = "00000000-0000-4000-8000-000000000001";
const seller = "00000000-0000-4000-8000-000000000002";
const freelancer = "00000000-0000-4000-8000-000000000003";
const conversationId = "00000000-0000-4000-8000-000000000004";

for (const role of ["buyer", "seller"] as const) {
  test(`${role} recommends a public profile; failed send retains note and retries once`, async ({ page, context, baseURL }) => {
    const userId = role === "buyer" ? buyer : seller;
    const user = { id: userId, email: "qa@example.invalid", aud: "authenticated", role: "authenticated", user_metadata: { first_name: "QA", role: role === "buyer" ? "client" : "provider" }, app_metadata: {}, created_at: new Date().toISOString() };
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: userId, aud: "authenticated", exp: 4102444800 })}.qa-only`;
    const host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname.split(".")[0];
    await context.addCookies([{ name: `sb-${host}-auth-token`, value: `base64-${encode({ access_token: token, refresh_token: "qa-only", expires_at: 4102444800, expires_in: 3600, token_type: "bearer", user })}`, url: baseURL! }]);
    const conversation = { id: conversationId, client_id: buyer, provider_id: seller, is_active: true, created_at: new Date().toISOString(),
      client: { id: buyer, first_name: "QA Buyer", last_name: "" }, provider: { id: seller, first_name: "QA Seller", last_name: "" } };
    const messages: any[] = [];
    const sends: any[] = [];
    await page.routeWebSocket("**/*.supabase.co/**", socket => socket.close());
    await page.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      const reply = (body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
      if (url.pathname.endsWith("/auth/v1/user")) return reply(user);
      if (url.origin !== new URL(baseURL!).origin) return route.abort();
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (url.pathname === "/api/auth/session") return reply({ user: { id: userId, role: user.user_metadata.role, displayName: "QA" } });
      if (url.pathname === "/api/notifications") return reply({ notifications: [], unreadCount: 0 });
      if (url.pathname === "/api/providers") return reply({ providers: [{ id: freelancer, name: "QA Recommended Freelancer" }, { id: seller, name: "Current participant" }] });
      if (url.pathname === "/api/chat") {
        if (request.method() === "POST") {
          const input = request.postDataJSON(); sends.push(input);
          if (sends.length === 1) return reply({ error: "Temporary send failure. Please retry." }, 503);
          const message = { id: input.message_id, conversation_id: conversationId, sender_id: userId, content: input.content, created_at: new Date().toISOString(), is_read: false };
          if (!messages.some(row => row.id === message.id)) messages.push(message);
          return reply({ message });
        }
        return reply(url.searchParams.get("action") === "conversations" ? { conversations: [conversation] } : { conversation, messages });
      }
      return reply({ blocks: [], blocked: false, notice: null });
    });
    await page.goto(role === "buyer" ? `/dashboard/mail?conversation=${conversationId}` : `/pro/messages?conversation=${conversationId}`);
    await page.getByRole("button", { name: "Refer", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("combobox", { name: "Freelancer", exact: true }).selectOption(freelancer);
    await dialog.getByLabel("Note (optional)").fill("They can help with this work.");
    await expect(dialog.getByRole("option", { name: "Current participant" })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Send recommendation" }).click();
    await expect(dialog.getByRole("alert")).toContainText("Temporary send failure");
    await expect(dialog.getByLabel("Note (optional)")).toHaveValue("They can help with this work.");
    await dialog.getByRole("button", { name: "Send recommendation" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("link", { name: "View freelancer profile" })).toHaveAttribute("href", `/providers/${freelancer}`);
    expect(sends).toHaveLength(2);
    expect(sends[0].message_id).toBe(sends[1].message_id);
    expect(messages).toHaveLength(1);
    expect(sends[1].conversation_id).toBe(conversationId);
    expect(sends[1].content).not.toContain("qa@example.invalid");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
    await page.goto(`${role === "buyer" ? "/dashboard/mail" : "/pro/messages"}?conversation=00000000-0000-4000-8000-000000000099`);
    await expect(page.getByText(/conversation.*unavailable/i)).toBeVisible();
    await expect(page.getByRole("button", { name: "Refer", exact: true })).toHaveCount(0);
  });
}
