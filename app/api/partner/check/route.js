
export const runtime = "nodejs";

export async function GET() {
  try {
    const token = process.env.PARTNER_BOT_TOKEN;

    if (!token) {
      return Response.json({
        success: false,
        stage: "render",
        message: "PARTNER_BOT_TOKEN не найден в Render"
      });
    }

    const response = await fetch(
      `https://api.telegram.org/bot${token}/getMe`,
      { cache: "no-store" }
    );

    const result = await response.json();

    return Response.json({
      success: result.ok === true,
      http_status: response.status,
      telegram_ok: result.ok,
      bot_username: result.result?.username || null,
      bot_id: result.result?.id || null,
      error_code: result.error_code || null,
      description: result.description || null
    });

  } catch (error) {
    return Response.json({
      success: false,
      stage: "server",
      message: error.message
    });
  }
}
