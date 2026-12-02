
import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY
);

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const WEBHOOK_SECRET = process.env.TELEGRAM_WEBHOOK_SECRET;

const LOGO_URL =
  "https://spektor.onrender.com/courses/58436AA0-2DCE-4060-A6F0-9A6E1CC46E8A.png";

const CATALOG_URL = "https://spektor.onrender.com/courses/catalog.jpg";
const STORE_URL = "https://spektor.onrender.com";
const SUPPORT_URL = "https://t.me/spektor_mng";
const PRIVACY_URL = "https://spektor.onrender.com/privacy";
const TERMS_URL = "https://spektor.onrender.com/terms";

// Привязка Telegram-каналов к курсам
const CHANNEL_COURSES = {
  "-1003985783822": "chatting"
};

const menuText =
  "<b>SPEKTOR — store полезных знаний в разных нишах 🧠</b>\n\n" +
  "Мы собрали материалы из открытых и закрытых источников и объединили их в одном месте\n\n" +
  "<i>Все знания и материалы доступны в формате закрытых Telegram-каналов</i>\n\n" +
  "Выбирайте интересующее направление и получайте доступ к новым возможностям\n\n" +
  "<b>Выберите нужный раздел:</b>";

const menuButtons = {
  inline_keyboard: [
    [{ text: "Открыть магазин 🛍️", web_app: { url: STORE_URL }, style: "success" }],
    [{ text: "Каталог курсов 🗂️", callback_data: "catalog" }],
    [{ text: "Мои курсы 👤", callback_data: "my_courses" }],
    [{ text: "Корзина 🛒", callback_data: "my_orders" }],
    [{ text: "Информация ℹ️", callback_data: "info" }],
    [{ text: "Поддержка ❗️", url: SUPPORT_URL }]
  ]
};

const telegram = async (method, body) => {
  const response = await fetch(
    `https://api.telegram.org/bot${BOT_TOKEN}/${method}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    }
  );

  const result = await response.json();

  if (!result.ok) {
    console.error(`Telegram ${method} error:`, result);
  }

  return result;
};

const escapeHTML = (value = "") =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

const formatRubles = (value) => {
  const amount = Number(value);

  if (!Number.isFinite(amount)) {
    return escapeHTML(value);
  }

  return (
    new Intl.NumberFormat("ru-RU", {
      maximumFractionDigits: 2
    }).format(amount) + " ₽"
  );
};

const deletePreviousMessage = async (chatId, messageId) => {
  if (!chatId || !messageId) return;

  await telegram("deleteMessage", {
    chat_id: chatId,
    message_id: messageId
  });
};

const sendScreen = async (chatId, oldMessageId, text, replyMarkup) => {
  await deletePreviousMessage(chatId, oldMessageId);

  return telegram("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    reply_markup: replyMarkup
  });
};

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

const sendInfo = async (chatId, oldMessageId) =>
  sendScreen(
    chatId,
    oldMessageId,
    "<b>ИНФОРМАЦИЯ</b>\n\nЗдесь вы можете ознакомиться с документами SPEKTOR",
    {
      inline_keyboard: [
        [{ text: "Политика конфиденциальности", url: PRIVACY_URL }],
        [{ text: "Пользовательское соглашение", url: TERMS_URL }],
        [{ text: "Назад в меню", callback_data: "menu" }]
      ]
    }
  );

const getCourseImage = (slug) => {
  const images = {
    chatting: "chatting.jpg",
    goods: "goods.jpg",
    p2p: "p2p.jpg",
    ubt: "ubt.jpg"
  };

  return `https://spektor.onrender.com/courses/${images[slug] || "chatting.jpg"}`;
};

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

const isCourseComingSoon = (course, slug) => {
  if (slug === "p2p" || slug === "ubt") return true;

  const status = String(course.status || "").trim().toLowerCase();

  return (
    course.is_active === false ||
    status.includes("скоро") ||
    status.includes("разработ")
  );
};

const getOrCreateUser = async (telegramUser) => {
  if (!telegramUser?.id) {
    throw new Error("Telegram user ID is missing");
  }

  const { data, error } = await supabase
    .from("users")
    .upsert(
      {
        telegram_id: telegramUser.id,
        first_name: telegramUser.first_name || "",
        username: telegramUser.username || null
      },
      { onConflict: "telegram_id" }
    )
    .select("id, telegram_id")
    .single();

  if (error) {
    console.error("Supabase user error:", error);
    throw new Error("Не удалось определить пользователя");
  }

  return data;
};

// Проверка, оплачен ли конкретный курс пользователем
const hasPaidCourse = async (telegramId, courseSlug) => {
  const { data: user, error: userError } = await supabase
    .from("users")
    .select("id")
    .eq("telegram_id", telegramId)
    .maybeSingle();

  if (userError) {
    console.error("Paid course user lookup error:", userError);
    throw new Error("Не удалось проверить пользователя");
  }

  if (!user) return false;

  const course = await getCourse(courseSlug);

  if (!course) return false;

  const { data: purchase, error: purchaseError } = await supabase
    .from("purchases")
    .select("id")
    .eq("user_id", user.id)
    .eq("course_id", course.id)
    .eq("status", "paid")
    .limit(1)
    .maybeSingle();

  if (purchaseError) {
    console.error("Paid course purchase lookup error:", purchaseError);
    throw new Error("Не удалось проверить оплату");
  }

  return Boolean(purchase);
};

// Одобрение сохранённой заявки на вступление
const approveJoinRequest = async (telegramId, chatId) => {
  const result = await telegram("approveChatJoinRequest", {
    chat_id: chatId,
    user_id: telegramId
  });

  if (!result.ok) {
    return false;
  }

  const { error } = await supabase
    .from("channel_join_requests")
    .delete()
    .eq("telegram_id", telegramId)
    .eq("chat_id", chatId);

  if (error) {
    console.error("Join request cleanup error:", error);
  }

  return true;
};

// Обработка новой заявки на вступление в канал
const handleChatJoinRequest = async (joinRequest) => {
  const chatId = joinRequest.chat?.id;
  const telegramId = joinRequest.from?.id;

  if (!chatId || !telegramId) {
    console.error("Join request is missing chat or user ID");
    return;
  }

  const courseSlug = CHANNEL_COURSES[String(chatId)];

  // Не обрабатываем каналы, которые не подключены к SPEKTOR
  if (!courseSlug) {
    console.log("Join request from an unconfigured channel:", chatId);
    return;
  }

  // Сохраняем заявку, чтобы одобрить её после оплаты
  const { error: saveError } = await supabase
    .from("channel_join_requests")
    .upsert(
      {
        telegram_id: telegramId,
        chat_id: chatId,
        course_slug: courseSlug
      },
      {
        onConflict: "telegram_id,chat_id"
      }
    );

  if (saveError) {
    console.error("Join request save error:", saveError);
    throw new Error("Не удалось сохранить заявку на вступление");
  }

  // Проверяем наличие оплаченного курса
  const isPaid = await hasPaidCourse(telegramId, courseSlug);

  if (!isPaid) {
    console.log(
      `Join request is waiting for payment: user ${telegramId}, course ${courseSlug}`
    );

    // Не одобряем и не отклоняем заявку
    return;
  }

  // Если курс оплачен, одобряем вступление
  await approveJoinRequest(telegramId, chatId);
};

// Вызывается после подтверждения оплаты.
// Одобряет все сохранённые заявки пользователя на оплаченный курс.
const approvePendingJoinRequests = async (telegramId, courseSlug) => {
  const { data: requests, error } = await supabase
    .from("channel_join_requests")
    .select("telegram_id, chat_id")
    .eq("telegram_id", telegramId)
    .eq("course_slug", courseSlug);

  if (error) {
    console.error("Pending join requests lookup error:", error);
    throw new Error("Не удалось найти ожидающие заявки");
  }

  if (!requests || requests.length === 0) {
    return;
  }

  for (const joinRequest of requests) {
    await approveJoinRequest(
      joinRequest.telegram_id,
      joinRequest.chat_id
    );
  }
};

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
    return sendScreen(chatId, oldMessageId, "Каталог пока пуст", {
      inline_keyboard: [
        [{ text: "В главное меню", callback_data: "menu" }]
      ]
    });
  }

  const buttons = courses.map((course) => [
    {
      text: `${course.title || course.name || course.slug} ${
        course.status ? `· ${course.status}` : ""
      }`,
      callback_data: `course:${course.slug}`
    }
  ]);

  buttons.push([{ text: "В главное меню", callback_data: "menu" }]);

  await deletePreviousMessage(chatId, oldMessageId);

  return telegram("sendPhoto", {
    chat_id: chatId,
    photo: CATALOG_URL,
    caption: "<b>КАТАЛОГ SPEKTOR</b>\n\nВыберите интересующее направление:",
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: buttons }
  });
};

const getChattingDescription = () =>
  "<b>ЧАТТИНГ 💬</b>\n\n" +
  "<i>Практический курс для тех, кто хочет освоить профессию чаттера с нуля</i>\n\n" +
  "Ты узнаешь, как устроена работа на <b>OnlyFans</b>, научишься общаться с мемберами, выстраивать эффективные переписки, работать с платным контентом, проводить рассылки и увеличивать продажи\n\n" +
  "В курсе разобраны <b>основные инструменты чаттера, рабочие процессы, поиск вакансий и особенности заработка</b>. Обучение подойдёт даже тем, кто раньше не сталкивался с этой сферой\n\n" +
  "<b>Всё необходимое для старта в профессии чаттера в одном обучении</b>\n\n" +
  "<b>Стоимость: 35$ ≈ 2 875 ₽</b>";

const sendCourse = async (chatId, oldMessageId, slug) => {
  const course = await getCourse(slug);

  if (!course) {
    return sendScreen(chatId, oldMessageId, "Не удалось найти этот курс", {
      inline_keyboard: [
        [{ text: "Назад к курсам", callback_data: "catalog" }],
        [{ text: "В главное меню", callback_data: "menu" }]
      ]
    });
  }

  const comingSoon = isCourseComingSoon(course, slug);
  let caption;

  if (slug === "chatting") {
    caption = getChattingDescription();
  } else {
    const title = escapeHTML(course.title || course.name || slug);
    const subtitle = escapeHTML(course.subtitle || "");
    const description = escapeHTML(course.description || "");
    const price =
      course.price !== null && course.price !== undefined
        ? `\n\n<b>Стоимость:</b> ${formatRubles(course.price)}`
        : "";

    caption =
      `<b>${title}</b>\n` +
      (subtitle ? `${subtitle}\n\n` : "\n") +
      description +
      price;
  }

  const courseButtons = comingSoon
    ? [
        [{ text: "Курс в разработке", callback_data: "course_status", style: "success" }],
        [{ text: "Назад к курсам", callback_data: "catalog" }],
        [{ text: "В главное меню", callback_data: "menu" }]
      ]
    : [
        [{ text: "Купить курс", callback_data: `buy:${slug}`, style: "success" }],
        [{ text: "Назад к курсам", callback_data: "catalog" }],
        [{ text: "В главное меню", callback_data: "menu" }]
      ];

  await deletePreviousMessage(chatId, oldMessageId);

  return telegram("sendPhoto", {
    chat_id: chatId,
    photo: getCourseImage(slug),
    caption,
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: courseButtons }
  });
};

// Создание покупки
const createPurchase = async (telegramUser, slug) => {
  const course = await getCourse(slug);

  if (!course) throw new Error("Курс не найден");

  if (isCourseComingSoon(course, slug)) {
    throw new Error("Этот курс пока недоступен");
  }

  const user = await getOrCreateUser(telegramUser);

  const { data: existing, error: existingError } = await supabase
    .from("purchases")
    .select("id, status")
    .eq("user_id", user.id)
    .eq("course_id", course.id)
    .in("status", ["pending", "paid"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existingError) {
    console.error("Purchase check error:", existingError);
    throw new Error("Не удалось проверить существующую покупку");
  }

  if (existing) {
    return {
      existing: true,
      status: existing.status
    };
  }

  const { data: purchase, error: purchaseError } = await supabase
    .from("purchases")
    .insert({
      user_id: user.id,
      course_id: course.id,
      amount: course.price,
      status: "pending"
    })
    .select("id, amount, status")
    .single();

  if (purchaseError) {
    console.error("Purchase creation error:", purchaseError);
    throw new Error("Не удалось создать покупку");
  }

  return {
    existing: false,
    status: purchase.status,
    purchase
  };
};

// Покупка курса через бота
const handleBuy = async (chatId, oldMessageId, telegramUser, slug) => {
  try {
    const result = await createPurchase(telegramUser, slug);

    if (result.status === "paid") {
      return sendScreen(
        chatId,
        oldMessageId,
        "<b>КУРС УЖЕ ПРИОБРЕТЁН</b>\n\nЭтот курс уже оплачен и доступен в разделе «Мои курсы».",
        {
          inline_keyboard: [
            [{ text: "Мои курсы 👤", callback_data: "my_courses" }],
            [{ text: "В главное меню", callback_data: "menu" }]
          ]
        }
      );
    }

    if (result.existing) {
      return sendScreen(
        chatId,
        oldMessageId,
        "<b>ПОКУПКА УЖЕ В КОРЗИНЕ</b>\n\nЭтот курс уже добавлен в корзину и ожидает оплаты.",
        {
          inline_keyboard: [
            [{ text: "Открыть корзину 🛒", callback_data: "my_orders" }],
            [{ text: "В главное меню", callback_data: "menu" }]
          ]
        }
      );
    }

    return sendScreen(
      chatId,
      oldMessageId,
      "<b>КУРС ДОБАВЛЕН В КОРЗИНУ</b>\n\nПокупка создана и ожидает оплаты. Вы можете посмотреть её в корзине.",
      {
        inline_keyboard: [
          [{ text: "Открыть корзину 🛒", callback_data: "my_orders" }],
          [{ text: "В главное меню", callback_data: "menu" }]
        ]
      }
    );
  } catch (error) {
    console.error("Buy handler error:", error);

    return sendScreen(
      chatId,
      oldMessageId,
      `<b>НЕ УДАЛОСЬ ДОБАВИТЬ В КОРЗИНУ</b>\n\n${escapeHTML(error.message || "Попробуйте позже")}`,
      {
        inline_keyboard: [
          [{ text: "Назад к курсу", callback_data: `course:${slug}` }],
          [{ text: "В главное меню", callback_data: "menu" }]
        ]
      }
    );
  }
};

// Отмена покупки
const cancelPurchase = async (chatId, oldMessageId, telegramUser, purchaseId) => {
  try {
    const user = await getOrCreateUser(telegramUser);

    const { data: purchase, error } = await supabase
      .from("purchases")
      .update({ status: "cancelled" })
      .eq("id", purchaseId)
      .eq("user_id", user.id)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();

    if (error) {
      console.error("Cancel purchase error:", error);
      throw new Error("Не удалось удалить покупку из корзины");
    }

    if (!purchase) {
      return sendScreen(
        chatId,
        oldMessageId,
        "<b>НЕ УДАЛОСЬ ОТМЕНИТЬ ПОКУПКУ</b>\n\nВозможно, она уже отменена или оплата уже подтверждена.",
        {
          inline_keyboard: [
            [{ text: "Открыть корзину 🛒", callback_data: "my_orders" }],
            [{ text: "В главное меню", callback_data: "menu" }]
          ]
        }
      );
    }

    return sendScreen(
      chatId,
      oldMessageId,
      "<b>ПОКУПКА УДАЛЕНА ИЗ КОРЗИНЫ</b>\n\nЕсли захотите приобрести этот курс позже, сможете добавить его снова.",
      {
        inline_keyboard: [
          [{ text: "Корзина 🛒", callback_data: "my_orders" }],
          [{ text: "Каталог курсов 🗂️", callback_data: "catalog" }],
          [{ text: "В главное меню", callback_data: "menu" }]
        ]
      }
    );
  } catch (error) {
    console.error("Cancel handler error:", error);

    return sendScreen(
      chatId,
      oldMessageId,
      "<b>ОШИБКА</b>\n\nНе удалось удалить покупку из корзины. Попробуйте позже.",
      {
        inline_keyboard: [
          [{ text: "Корзина 🛒", callback_data: "my_orders" }],
          [{ text: "В главное меню", callback_data: "menu" }]
        ]
      }
    );
  }
};

// Корзина: только покупки, ожидающие оплаты
const sendMyOrders = async (chatId, oldMessageId, telegramUser) => {
  try {
    const user = await getOrCreateUser(telegramUser);

    const { data: purchases, error } = await supabase
      .from("purchases")
      .select("id, amount, status, courses!purchases_course_id_fkey(title, slug)")
      .eq("user_id", user.id)
      .eq("status", "pending")
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Cart loading error:", error);
      throw new Error("Не удалось загрузить корзину");
    }

    if (!purchases || purchases.length === 0) {
      return sendScreen(
        chatId,
        oldMessageId,
        "<b>КОРЗИНА 🛒</b>\n\nВаша корзина пока пуста.\n\nВыберите курс в каталоге, чтобы добавить его сюда.",
        {
          inline_keyboard: [
            [{ text: "Каталог курсов 🗂️", callback_data: "catalog" }],
            [{ text: "Мои курсы 👤", callback_data: "my_courses" }],
            [{ text: "В главное меню", callback_data: "menu" }]
          ]
        }
      );
    }

    let text = "<b>КОРЗИНА 🛒</b>\n\n";

    for (const purchase of purchases) {
      const courseTitle = purchase.courses?.title || "Курс";

      text +=
        `<b>${escapeHTML(courseTitle)}</b>\n` +
        "Статус: <b>ОЖИДАЕТ ОПЛАТЫ</b>\n";

      if (purchase.amount !== null && purchase.amount !== undefined) {
        text += `Стоимость: <b>${formatRubles(purchase.amount)}</b>\n`;
      }

      text += "\n";
    }

    const buttons = [];

    for (const purchase of purchases) {
      buttons.push([
        {
          text: `Удалить: ${purchase.courses?.title || "курс"}`,
          callback_data: `cancel:${purchase.id}`
        }
      ]);
    }

    buttons.push([{ text: "Каталог курсов 🗂️", callback_data: "catalog" }]);
    buttons.push([{ text: "Мои курсы 👤", callback_data: "my_courses" }]);
    buttons.push([{ text: "В главное меню", callback_data: "menu" }]);

    return sendScreen(chatId, oldMessageId, text, {
      inline_keyboard: buttons
    });
  } catch (error) {
    console.error("Cart handler error:", error);

    return sendScreen(
      chatId,
      oldMessageId,
      "<b>НЕ УДАЛОСЬ ЗАГРУЗИТЬ КОРЗИНУ</b>\n\nПопробуйте немного позже.",
      {
        inline_keyboard: [
          [{ text: "Повторить", callback_data: "my_orders" }],
          [{ text: "В главное меню", callback_data: "menu" }]
        ]
      }
    );
  }
};

// Мои курсы: только оплаченные
const sendMyCourses = async (chatId, oldMessageId, telegramUser) => {
  try {
    const user = await getOrCreateUser(telegramUser);

    const { data: purchases, error } = await supabase
      .from("purchases")
      .select("id, courses!purchases_course_id_fkey(title, slug)")
      .eq("user_id", user.id)
      .eq("status", "paid")
      .order("created_at", { ascending: false });

    if (error) {
      console.error("My courses error:", error);
      throw new Error("Не удалось загрузить курсы");
    }

    if (!purchases || purchases.length === 0) {
      return sendScreen(
        chatId,
        oldMessageId,
        "<b>МОИ КУРСЫ 👤</b>\n\nУ вас пока нет оплаченных курсов.\n\nПосле подтверждения оплаты они появятся здесь.",
        {
          inline_keyboard: [
            [{ text: "Каталог курсов 🗂️", callback_data: "catalog" }],
            [{ text: "Корзина 🛒", callback_data: "my_orders" }],
            [{ text: "В главное меню", callback_data: "menu" }]
          ]
        }
      );
    }

    let text = "<b>МОИ КУРСЫ 👤</b>\n\n";
    const buttons = [];

    for (const purchase of purchases) {
      const title = purchase.courses?.title || "Курс";
      const slug = purchase.courses?.slug;

      text += `• <b>${escapeHTML(title)}</b>\n\n`;

      if (slug) {
        buttons.push([
          {
            text: `Открыть: ${title}`,
            web_app: {
              url: `${STORE_URL}/courses/${slug}`
            }
          }
        ]);
      }
    }

    buttons.push([{ text: "Каталог курсов 🗂️", callback_data: "catalog" }]);
    buttons.push([{ text: "Корзина 🛒", callback_data: "my_orders" }]);
    buttons.push([{ text: "В главное меню", callback_data: "menu" }]);

    return sendScreen(chatId, oldMessageId, text, {
      inline_keyboard: buttons
    });
  } catch (error) {
    console.error("My courses handler error:", error);

    return sendScreen(
      chatId,
      oldMessageId,
      "<b>НЕ УДАЛОСЬ ЗАГРУЗИТЬ КУРСЫ</b>\n\nПопробуйте немного позже.",
      {
        inline_keyboard: [
          [{ text: "Повторить", callback_data: "my_courses" }],
          [{ text: "В главное меню", callback_data: "menu" }]
        ]
      }
    );
  }
};

// Основной webhook
export async function POST(request) {
  try {
    if (
      !BOT_TOKEN ||
      !WEBHOOK_SECRET ||
      !process.env.NEXT_PUBLIC_SUPABASE_URL ||
      !process.env.SUPABASE_SECRET_KEY
    ) {
      console.error("Environment variables are missing");

      return Response.json(
        { error: "Server configuration error" },
        { status: 500 }
      );
    }

    const receivedSecret = request.headers.get(
      "x-telegram-bot-api-secret-token"
    );

    if (receivedSecret !== WEBHOOK_SECRET) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const update = await request.json();

    // Заявка на вступление в закрытый канал
    if (update.chat_join_request) {
      await handleChatJoinRequest(update.chat_join_request);

      return Response.json({ ok: true });
    }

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

    if (update.callback_query) {
      const callback = update.callback_query;
      const chatId = callback.message?.chat?.id;
      const oldMessageId = callback.message?.message_id;
      const telegramUser = callback.from;
      const data = callback.data || "";

      await telegram("answerCallbackQuery", {
        callback_query_id: callback.id
      });

      if (!chatId) {
        return Response.json({ ok: true });
      }

      if (data === "menu") {
        await sendMainMenu(chatId, oldMessageId);
      } else if (data === "info") {
        await sendInfo(chatId, oldMessageId);
      } else if (data === "catalog") {
        await sendCatalog(chatId, oldMessageId);
      } else if (data === "my_orders") {
        await sendMyOrders(chatId, oldMessageId, telegramUser);
      } else if (data === "my_courses") {
        await sendMyCourses(chatId, oldMessageId, telegramUser);
      } else if (data.startsWith("course:")) {
        const slug = data.replace("course:", "");
        await sendCourse(chatId, oldMessageId, slug);
      } else if (data === "course_status") {
        // Информационная кнопка
      } else if (data.startsWith("buy:")) {
        const slug = data.replace("buy:", "");
        await handleBuy(chatId, oldMessageId, telegramUser, slug);
      } else if (data.startsWith("cancel:")) {
        const purchaseId = data.replace("cancel:", "");
        await cancelPurchase(chatId, oldMessageId, telegramUser, purchaseId);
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
