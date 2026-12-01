import { createClient } from "@supabase/supabase-js";

export async function POST(request) {
  try {
    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    const secret = process.env.TELEGRAM_WEBHOOK_SECRET;

    if (!botToken || !secret) {
      return Response.json({ error: "Server configuration error" }, { status: 500 });
    }

    const webhookSecret = request.headers.get("x-telegram-bot-api-secret-token");

    if (webhookSecret !== secret) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const update = await request.json();
    const message = update.message;

    if (!message?.chat?.id || !message?.text) {
      return Response.json({ ok: true });
    }

    const chatId = message.chat.id;
    const text = message.text.trim();

    const sendMessage = async (text, replyMarkup) => {
      const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          ...(replyMarkup ? { reply_markup: replyMarkup } : {})
        })
      });

      if (!response.ok) {
        console.error("Telegram sendMessage error:", await response.text());
      }
    };

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SECRET_KEY
    );

    if (text === "/start" || text === "Меню") {
      await sendMessage(
        "SPEKTOR\n\nОбразование, навыки и новые возможности.\n\nВыберите нужный раздел:",
        {
          inline_keyboard: [
            [{ text: "Открыть магазин", web_app: { url: "https://spektor.onrender.com" } }],
            [{ text: "Каталог курсов", callback_data: "catalog" }],
            [{ text: "Мои заявки", callback_data: "my_orders" }],
            [{ text: "Поддержка", url: "https://t.me/spektor_mng" }]
          ]
        }
      );
    } else {
      await sendMessage("Используйте меню SPEKTOR командой /start.");
    }

    return Response.json({ ok: true });
  } catch (error) {
    console.error("Telegram webhook error:", error);
    return Response.json({ ok: true });
  }
}