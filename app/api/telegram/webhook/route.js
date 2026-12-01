
import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY
);

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const WEBHOOK_SECRET = process.env.TELEGRAM_WEBHOOK_SECRET;

const LOGO_URL =
  "https://spektor.onrender.com/courses/58436AA0-2DCE-4060-A6F0-9A6E1CC46E8A.png";

const STORE_URL = "https://spektor.onrender.com";
const SUPPORT_URL = "https://t.me/spektor_mng";

const menuText =
  "<b>SPEKTOR — store полезных знаний в разных нишах 🧠</b>\n\n" +
  "Мы собрали материалы из открытых и закрытых источников и объединили их в одном месте\n\n" +
  "<i>Все знания и материалы доступны в формате закрытых Telegram-каналов</i>\n\n" +
  "Выбирайте интересующее направление и получайте доступ к новым возможностям\n\n" +
  "<b>Выберите нужный раздел:</b>";

const menuButtons = {
  inline_keyboard: [
    [
      {
        text: "Открыть магазин",
        web_app: { url: STORE_URL },
        style: "primary"
      }
    ],
    [
      {
        text: "Каталог курсов",
        callback_data: "catalog"
      }
    ],
    [
      {
        text: "Мои заявки",
        callback_data: "my_orders"
      }
    ],
    [
      {
        text: "Поддержка",
        url: SUPPORT_URL
      }
    ]
  ]
};

const telegram = async (method, body) => {
  const response = await fetch(
    `https://api.telegram.org/bot${BOT_TOKEN}/${method}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body)
    }
  );

  const result = await response.json();

  if (!result.ok) {
    console.error(`Telegram ${method} error:`, result);
  }

  return result;
};

const escapeHTML = (value = "") => {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
};

const deletePreviousMessage = async (chatId, messageId) => {
  if (!chatId || !messageId) return;

  await telegram("deleteMessage", {
    chat_id: chatId,
    message_id: messageId
  });
};

const sendScreen = async (
  chatId,
  oldMessageId,
  text,
  replyMarkup
) => {
  await deletePreviousMessage(chatId, oldMessageId);

  return telegram("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    reply_markup: replyMarkup
  });
};

// Главное меню с логотипом
const sendMainMenu = async (chatId, oldMessageId = null) => {
  await deletePreviousMessage(chatId, oldMessageId);

  return telegram("sendPhoto", {
    chat_id: chatId,
    photo: LOGO_URL,
    caption: menuText,
    parse_mode: "HTML",
    reply_markup: menuButtons
  });
};

// Изображения курсов
const getCourseImage = (slug) => {
  const images = {
    chatting: "chatting.jpg",
    goods: "goods.jpg",
    p2p: "p2p.jpg",
    ubt: "ubt.jpg"
  };

  const filename = images[slug] || "chatting.jpg";

  return `https://spektor.onrender.com/courses/${filename}`;
};

// Получение курса из базы
const getCourse = async (slug) => {
  const { data, error } = await supabase
    .from("courses")
    .select("*")
    .eq("slug", slug)
    .maybeSingle();

  if (error) {
    console.error("Supabase course error:", error);
    return null;
  }

  return data;
};

// Отправка каталога
const sendCatalog = async (chatId, oldMessageId) => {
  const { data: courses, error } = await supabase
    .from("courses")
    .select("*");

  if (error) {
    console.error("Supabase catalog error:", error);

    return sendScreen(
      chatId,
      oldMessageId,
      "Не удалось загрузить каталог. Попробуйте позже",
      {
        inline_keyboard: [
          [{ text: "В главное меню", callback_data: "menu" }]
        ]
      }
    );
  }

  if (!courses || courses.length === 0) {
    return sendScreen(
      chatId,
      oldMessageId,
      "Каталог пока пуст",
      {
        inline_keyboard: [
          [{ text: "В главное меню", callback_data: "menu" }]
        ]
      }
    );
  }

  const buttons = courses.map((course) => [
    {
      text: `${course.title || course.name || course.slug} ${
        course.status ? `· ${course.status}` : ""
      }`,
      callback_data: `course:${course.slug}`
    }
  ]);

  buttons.push([
    { text: "В главное меню", callback_data: "menu" }
  ]);

  return sendScreen(
    chatId,
    oldMessageId,
    "<b>КАТАЛОГ SPEKTOR</b>\n\nВыберите интересующее направление:",
    {
      inline_keyboard: buttons
    }
  );
};

// Отправка страницы курса
const sendCourse = async (chatId, oldMessageId, slug) => {
  const course = await getCourse(slug);

  if (!course) {
    return sendScreen(
      chatId,
      oldMessageId,
      "Не удалось найти этот курс",
      {
        inline_keyboard: [
          [{ text: "Назад к курсам", callback_data: "catalog" }],
          [{ text: "В главное меню", callback_data: "menu" }]
        ]
      }
    );
  }

  const title = escapeHTML(course.title || course.name || slug);
  const subtitle = escapeHTML(course.subtitle || "");
  const description = escapeHTML(course.description || "");
  const price = course.price
    ? `\n\n<b>Стоимость:</b> ${escapeHTML(course.price)}`
    : "";

  const caption =
    `<b>${title}</b>\n` +
    (subtitle ? `${subtitle}\n\n` : "\n") +
    description +
    price;

  await deletePreviousMessage(chatId, oldMessageId);

  return telegram("sendPhoto", {
    chat_id: chatId,
    photo: getCourseImage(slug),
    caption,
    parse_mode: "HTML",
    reply_markup: {
      inline_keyboard: [
        [
          {
            text: "Купить курс",
            callback_data: `buy:${slug}`
          }
        ],
        [
          {
            text: "Назад к курсам",
            callback_data: "catalog"
          }
        ],
        [
          {
            text: "В главное меню",
            callback_data: "menu"
          }
        ]
      ]
    }
  });
};

export async function POST(request) {
  try {
    if (!BOT_TOKEN || !WEBHOOK_SECRET) {
      console.error("Telegram environment variables are missing");

      return Response.json(
        { error: "Server configuration error" },
        { status: 500 }
      );
    }

    const receivedSecret = request.headers.get(
      "x-telegram-bot-api-secret-token"
    );

    if (receivedSecret !== WEBHOOK_SECRET) {
      return Response.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const update = await request.json();

    // Обычные сообщения пользователя
    if (update.message) {
      const message = update.message;
      const chatId = message.chat.id;
      const messageText = message.text || "";

      if (
        messageText === "/start" ||
        messageText === "Меню" ||
        messageText.startsWith("/start ")
      ) {
        await sendMainMenu(chatId);
      }

      return Response.json({ ok: true });
    }

    // Нажатия на кнопки
    if (update.callback_query) {
      const callback = update.callback_query;
      const chatId = callback.message?.chat?.id;
      const oldMessageId = callback.message?.message_id;
      const data = callback.data || "";

      await telegram("answerCallbackQuery", {
        callback_query_id: callback.id
      });

      if (!chatId) {
        return Response.json({ ok: true });
      }

      // Главное меню
      if (data === "menu") {
        await sendMainMenu(chatId, oldMessageId);
      }

      // Каталог курсов
      else if (data === "catalog") {
        await sendCatalog(chatId, oldMessageId);
      }

      // Страница конкретного курса
      else if (data.startsWith("course:")) {
        const slug = data.replace("course:", "");
        await sendCourse(chatId, oldMessageId, slug);
      }

      // Покупка курса
      else if (data.startsWith("buy:")) {
        const slug = data.replace("buy:", "");

        await sendScreen(
          chatId,
          oldMessageId,
          "Оформление заявки на курс скоро будет доступно.\n\nСледите за обновлениями SPEKTOR",
          {
            inline_keyboard: [
              [
                {
                  text: "Назад к курсу",
                  callback_data: `course:${slug}`
                }
              ],
              [
                {
                  text: "В главное меню",
                  callback_data: "menu"
                }
              ]
            ]
          }
        );
      }

      // Мои заявки
      else if (data === "my_orders") {
        await sendScreen(
          chatId,
          oldMessageId,
          "Раздел «Мои заявки» скоро будет доступен",
          {
            inline_keyboard: [
              [
                {
                  text: "В главное меню",
                  callback_data: "menu"
                }
              ]
            ]
          }
        );
      }

      return Response.json({ ok: true });
    }

    return Response.json({ ok: true });
  } catch (error) {
    console.error("Telegram webhook error:", error);

    return Response.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
