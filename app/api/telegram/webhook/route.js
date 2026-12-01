
import { createClient } from "@supabase/supabase-js";

export async function POST(request) {
  try {
    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    const secret = process.env.TELEGRAM_WEBHOOK_SECRET;

    if (!botToken || !secret) {
      return Response.json(
        { error: "Server configuration error" },
        { status: 500 }
      );
    }

    const webhookSecret = request.headers.get(
      "x-telegram-bot-api-secret-token"
    );

    if (webhookSecret !== secret) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const update = await request.json();

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SECRET_KEY
    );

    const telegramRequest = async (method, body) => {
      const response = await fetch(
        `https://api.telegram.org/bot${botToken}/${method}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body)
        }
      );

      const result = await response.json();

      if (!result.ok) {
        console.error("Telegram API error:", result);
      }

      return result;
    };

    const menuText =
      "SPEKTOR\n\nОбразование, навыки и новые возможности.\n\nВыберите нужный раздел:";

    const menuButtons = {
      inline_keyboard: [
        [
          {
            text: "Открыть магазин",
            web_app: { url: "https://spektor.onrender.com" }
          }
        ],
        [{ text: "Каталог курсов", callback_data: "catalog" }],
        [{ text: "Мои заявки", callback_data: "my_orders" }],
        [{ text: "Поддержка", url: "https://t.me/spektor_mng" }]
      ]
    };

    // Обработка нажатий на кнопки
    if (update.callback_query) {
      const callback = update.callback_query;
      const chatId = callback.message?.chat?.id;
      const messageId = callback.message?.message_id;
      const action = callback.data;

      await telegramRequest("answerCallbackQuery", {
        callback_query_id: callback.id
      });

      if (!chatId || !messageId) {
        return Response.json({ ok: true });
      }

      // Возврат в главное меню
      if (action === "menu") {
        await telegramRequest("editMessageText", {
          chat_id: chatId,
          message_id: messageId,
          text: menuText,
          reply_markup: menuButtons
        });

        return Response.json({ ok: true });
      }

      // Каталог курсов
      if (action === "catalog") {
        const { data: courses, error } = await supabase
          .from("courses")
          .select("id, slug, title, description, price")
          .eq("is_active", true)
          .order("id", { ascending: true });

        if (error) {
          console.error("Courses database error:", error);

          await telegramRequest("editMessageText", {
            chat_id: chatId,
            message_id: messageId,
            text: "Не удалось загрузить каталог. Попробуйте позже.",
            reply_markup: {
              inline_keyboard: [
                [{ text: "В главное меню", callback_data: "menu" }]
              ]
            }
          });

          return Response.json({ ok: true });
        }

        if (!courses || courses.length === 0) {
          await telegramRequest("editMessageText", {
            chat_id: chatId,
            message_id: messageId,
            text: "Сейчас нет доступных курсов.\n\nЗагляните позже!",
            reply_markup: {
              inline_keyboard: [
                [{ text: "В главное меню", callback_data: "menu" }]
              ]
            }
          });

          return Response.json({ ok: true });
        }

        const courseList = courses.map((course, index) => {
          const price =
            course.price !== null && course.price !== undefined
              ? `${new Intl.NumberFormat("ru-RU").format(Number(course.price))} ₽`
              : "Цена уточняется";

          const description = course.description
            ? String(course.description).slice(0, 400)
            : "Описание скоро появится.";

          return `${index + 1}. ${course.title}\n${description}\nЦена: ${price}`;
        });

        const catalogText =
          "КАТАЛОГ КУРСОВ\n\n" + courseList.join("\n\n");

        await telegramRequest("editMessageText", {
          chat_id: chatId,
          message_id: messageId,
          text: catalogText,
          reply_markup: {
            inline_keyboard: [
              [{ text: "В главное меню", callback_data: "menu" }]
            ]
          }
        });

        return Response.json({ ok: true });
      }

      if (action === "my_orders") {
        await telegramRequest("sendMessage", {
          chat_id: chatId,
          text: "Раздел «Мои заявки» пока находится в разработке."
        });

        return Response.json({ ok: true });
      }

      return Response.json({ ok: true });
    }

    // Обработка обычных сообщений
    const message = update.message;

    if (!message?.chat?.id || !message?.text) {
      return Response.json({ ok: true });
    }

    const chatId = message.chat.id;
    const text = message.text.trim();

    if (text === "/start" || text === "Меню") {
      await telegramRequest("sendMessage", {
        chat_id: chatId,
        text: menuText,
        reply_markup: menuButtons
      });
    } else {
      await telegramRequest("sendMessage", {
        chat_id: chatId,
        text: "Используйте меню SPEKTOR командой /start."
      });
    }

    return Response.json({ ok: true });

  } catch (error) {
    console.error("Telegram webhook error:", error);
    return Response.json({ ok: true });
  }
}
