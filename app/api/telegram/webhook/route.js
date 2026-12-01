
import { createClient } from "@supabase/supabase-js";

export async function POST(request) {
  try {
    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    const secret = process.env.TELEGRAM_WEBHOOK_SECRET;

    if (!botToken || !secret) {
      return Response.json({ error: "Server configuration error" }, { status: 500 });
    }

    if (request.headers.get("x-telegram-bot-api-secret-token") !== secret) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const update = await request.json();

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SECRET_KEY
    );

    const telegram = async (method, body) => {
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

    // Удаление предыдущего сообщения бота
    const deletePreviousMessage = async (chatId, messageId) => {
      if (!chatId || !messageId) return;

      await telegram("deleteMessage", {
        chat_id: chatId,
        message_id: messageId
      });
    };

    // Отправка нового текстового экрана
    const sendScreen = async (chatId, oldMessageId, text, replyMarkup) => {
      await deletePreviousMessage(chatId, oldMessageId);

      return telegram("sendMessage", {
        chat_id: chatId,
        text,
        reply_markup: replyMarkup
      });
    };

    // Приветственное описание SPEKTOR
    const menuText =
      "SPEKTOR — store полезных знаний в разных нишах 🧠\n\n" +
      "Мы собрали материалы из открытых и закрытых источников и объединили их в одном месте — в формате закрытых Telegram-каналов.\n\n" +
      "Выбирайте интересующее направление и получайте доступ к полезным знаниям и материалам.\n\n" +
      "Выберите нужный раздел:";

    const menuButtons = {
      inline_keyboard: [
        [{ text: "Открыть магазин", web_app: { url: "https://spektor.onrender.com" } }],
        [{ text: "Каталог курсов", callback_data: "catalog" }],
        [{ text: "Мои заявки", callback_data: "my_orders" }],
        [{ text: "Поддержка", url: "https://t.me/spektor_mng" }]
      ]
    };

    const mainMenuButton = {
      inline_keyboard: [
        [{ text: "В главное меню", callback_data: "menu" }]
      ]
    };

    // Нажатия на кнопки
    if (update.callback_query) {
      const callback = update.callback_query;
      const chatId = callback.message?.chat?.id;
      const oldMessageId = callback.message?.message_id;
      const action = callback.data;

      await telegram("answerCallbackQuery", {
        callback_query_id: callback.id
      });

      if (!chatId) {
        return Response.json({ ok: true });
      }

      // Главное меню
      if (action === "menu") {
        await sendScreen(chatId, oldMessageId, menuText, menuButtons);
        return Response.json({ ok: true });
      }

      // Список курсов
      if (action === "catalog") {
        const { data: courses, error } = await supabase
          .from("courses")
          .select("id, slug, title, description, price")
          .eq("is_active", true)
          .order("id", { ascending: true });

        if (error) {
          console.error("Courses error:", error);

          await sendScreen(
            chatId,
            oldMessageId,
            "Не удалось загрузить каталог. Попробуйте позже.",
            mainMenuButton
          );

          return Response.json({ ok: true });
        }

        if (!courses || courses.length === 0) {
          await sendScreen(
            chatId,
            oldMessageId,
            "Сейчас нет доступных курсов.",
            mainMenuButton
          );

          return Response.json({ ok: true });
        }

        const keyboard = courses.map((course) => [
          {
            text: course.title,
            callback_data: `course:${course.slug}`
          }
        ]);

        keyboard.push([
          { text: "В главное меню", callback_data: "menu" }
        ]);

        await sendScreen(
          chatId,
          oldMessageId,
          "КАТАЛОГ SPEKTOR\n\nВыберите интересующий вас курс:",
          { inline_keyboard: keyboard }
        );

        return Response.json({ ok: true });
      }

      // Карточка выбранного курса
      if (action?.startsWith("course:")) {
        const slug = action.slice("course:".length);

        const { data: course, error } = await supabase
          .from("courses")
          .select("slug, title, description, price")
          .eq("slug", slug)
          .eq("is_active", true)
          .maybeSingle();

        if (error || !course) {
          await sendScreen(
            chatId,
            oldMessageId,
            "Не удалось найти этот курс.",
            mainMenuButton
          );

          return Response.json({ ok: true });
        }

        const courseName = `${course.slug} ${course.title}`.toLowerCase();

        let image = "chatting.jpg";

        if (
          courseName.includes("goods") ||
          courseName.includes("tovarka") ||
          courseName.includes("товар")
        ) {
          image = "goods.jpg";
        } else if (courseName.includes("p2p")) {
          image = "p2p.jpg";
        } else if (
          courseName.includes("ubt") ||
          courseName.includes("убт")
        ) {
          image = "ubt.jpg";
        }

        const price =
          course.price !== null && course.price !== undefined
            ? `${new Intl.NumberFormat("ru-RU").format(Number(course.price))} ₽`
            : "Уточняется";

        const description = course.description
          ? String(course.description).slice(0, 750)
          : "Описание скоро появится.";

        const caption =
          `${course.title}\n\n${description}\n\nСтоимость: ${price}`;

        await deletePreviousMessage(chatId, oldMessageId);

        await telegram("sendPhoto", {
          chat_id: chatId,
          photo: `https://spektor.onrender.com/courses/${image}`,
          caption,
          reply_markup: {
            inline_keyboard: [
              [{ text: "Купить курс", callback_data: `buy:${course.slug}` }],
              [{ text: "Назад к курсам", callback_data: "catalog" }],
              [{ text: "В главное меню", callback_data: "menu" }]
            ]
          }
        });

        return Response.json({ ok: true });
      }

      // Временная обработка кнопки покупки
      if (action?.startsWith("buy:")) {
        await sendScreen(
          chatId,
          oldMessageId,
          "Оформление заявки на курс скоро будет доступно. Мы уже готовим этот раздел.",
          mainMenuButton
        );

        return Response.json({ ok: true });
      }

      // Мои заявки
      if (action === "my_orders") {
        await sendScreen(
          chatId,
          oldMessageId,
          "Раздел «Мои заявки» находится в разработке.",
          mainMenuButton
        );

        return Response.json({ ok: true });
      }

      return Response.json({ ok: true });
    }

    // Обычные сообщения
    const message = update.message;

    if (!message?.chat?.id || !message?.text) {
      return Response.json({ ok: true });
    }

    if (
      message.text.trim() === "/start" ||
      message.text.trim() === "Меню"
    ) {
      await telegram("sendMessage", {
        chat_id: message.chat.id,
        text: menuText,
        reply_markup: menuButtons
      });
    } else {
      await telegram("sendMessage", {
        chat_id: message.chat.id,
        text: "Используйте меню SPEKTOR командой /start."
      });
    }

    return Response.json({ ok: true });

  } catch (error) {
    console.error("Telegram webhook error:", error);
    return Response.json({ ok: true });
  }
}
