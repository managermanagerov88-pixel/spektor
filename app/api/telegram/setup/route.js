
export async function GET(request) {
  try {
    const setupKey = process.env.TELEGRAM_SETUP_KEY;
    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;

    if (!setupKey || !botToken || !webhookSecret) {
      return Response.json(
        { error: "Server configuration error" },
        { status: 500 }
      );
    }

    const requestKey = new URL(request.url).searchParams.get("key");

    if ((requestKey || "").trim() !== setupKey.trim()) {
      return Response.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const response = await fetch(
      `https://api.telegram.org/bot${botToken}/setWebhook`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          url: "https://spektor.onrender.com/api/telegram/webhook",
          secret_token: webhookSecret,
          allowed_updates: [
            "message",
            "callback_query",
            "chat_join_request"
          ]
        })
      }
    );

    const result = await response.json();

    return Response.json(result);

  } catch (error) {
    console.error("Webhook setup error:", error);

    return Response.json(
      { error: "Setup failed" },
      { status: 500 }
    );
  }
}
