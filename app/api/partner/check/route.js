
export const runtime = "nodejs";

export async function GET() {
  try {
    const token = process.env.PARTNER_BOT_TOKEN;

    if (!token) {
      return Response.json({ success: false, error: "Token missing" });
    }

    const response = await fetch(
      `https://api.telegram.org/bot${token}/setWebhook`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: "https://spektor.onrender.com/api/partner/webhook",
          allowed_updates: ["message", "callback_query"]
        }),
        cache: "no-store"
      }
    );

    const result = await response.json();

    return Response.json({
      success: result.ok === true,
      telegram: result
    });
  } catch (error) {
    return Response.json({
      success: false,
      error: error.message
    });
  }
}
