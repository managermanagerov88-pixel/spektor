
import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY
);

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const PARTNER_BOT_TOKEN = process.env.PARTNER_BOT_TOKEN;
const WEBHOOK_SECRET = process.env.TELEGRAM_WEBHOOK_SECRET;

// Только этот Telegram ID может подтверждать оплату
const ADMIN_TELEGRAM_ID = 1125040535;

const LOGO_URL =
  "https://spektor.onrender.com/courses/58436AA0-2DCE-4060-A6F0-9A6E1CC46E8A.png";

const CATALOG_URL = "https://spektor.onrender.com/courses/catalog.jpg";
const STORE_URL = "https://spektor.onrender.com";
const SUPPORT_URL = "https://t.me/spektor_mng";
const PRIVACY_URL = "https://spektor.onrender.com/privacy";
const TERMS_URL = "https://spektor.onrender.com/terms";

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

// Отправка уведомлений через партнёрского бота
const sendPartnerNotification = async (telegramId, text) => {
  if (!PARTNER_BOT_TOKEN) {
    console.error("PARTNER_BOT_TOKEN is missing. Notification skipped.");
    return false;
  }

  if (!telegramId) return false;

  try {
    const response = await fetch(
      `https://api.telegram.org/bot${PARTNER_BOT_TOKEN}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: telegramId,
          text,
          parse_mode: "HTML"
        })
      }
    );

    const result = await response.json();

    if (!result.ok) {
      console.error(
        `Partner notification error for ${telegramId}:`,
        result
      );
      return false;
    }

    return true;
  } catch (error) {
    console.error("Partner notification request failed:", error);
    return false;
  }
};

const escapeHTML = (value = "") =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

const formatRubles = (value) => {
  const amount = Number(value);

  if (!Number.isFinite(amount)) return escapeHTML(value);

  return (
    new Intl.NumberFormat("ru-RU", {
      maximumFractionDigits: 2
    }).format(amount) + " ₽"
  );
};

const formatCommission = (value) => {
  const amount = Number(value);

  if (Number.isFinite(amount)) {
    return formatRubles(amount);
  }

  return escapeHTML(value ?? "0");
};

// Получение информации о партнёре для уведомлений
const getPartnerNotificationInfo = async (partnerId) => {
  if (!partnerId) return null;

  const { data: partner, error: partnerError } = await supabase
    .from("partners")
    .select("id, user_id")
    .eq("id", partnerId)
    .maybeSingle();

  if (partnerError) {
    console.error("Notification partner lookup error:", partnerError);
    return null;
  }

  if (!partner) return null;

  const { data: user, error: userError } = await supabase
    .from("users")
    .select("telegram_id, first_name, username")
    .eq("id", partner.user_id)
    .maybeSingle();

  if (userError) {
    console.error("Notification partner user lookup error:", userError);
    return null;
  }

  if (!user) return null;

  const name =
    user.first_name ||
    (user.username ? `@${user.username}` : `Партнёр #${partner.id}`);

  return {
    id: partner.id,
    telegramId: user.telegram_id,
    name
  };
};

// Уведомления о новой оплаченной продаже
const notifyPaidPurchase = async ({
  purchase,
  buyer,
  course,
  commissionResult
}) => {
  try {
    const directPartnerId = purchase.direct_partner_id || null;
    const subpartnerId = purchase.subpartner_id || null;

    const [directPartner, subpartner] = await Promise.all([
      getPartnerNotificationInfo(directPartnerId),
      getPartnerNotificationInfo(subpartnerId)
    ]);

    const buyerName =
      buyer.first_name ||
      (buyer.username ? `@${buyer.username}` : "Не указано");

    const courseName = escapeHTML(course.title || course.slug);
    const saleAmount = formatRubles(purchase.amount);

    const directCommission =
      commissionResult.result === "paid_with_commissions"
        ? formatCommission(commissionResult.direct_commission)
        : formatRubles(0);

    const subpartnerCommission =
      commissionResult.result === "paid_with_commissions"
        ? formatCommission(commissionResult.subpartner_commission)
        : formatRubles(0);

    const directName = directPartner
      ? escapeHTML(directPartner.name)
      : directPartnerId
        ? `Партнёр #${escapeHTML(directPartnerId)}`
        : "Нет";

    const subpartnerName = subpartner
      ? escapeHTML(subpartner.name)
      : subpartnerId
        ? `Партнёр #${escapeHTML(subpartnerId)}`
        : "Нет";

    // Один Telegram ID может занимать несколько ролей.
    // В таком случае все уведомления объединяются в одно сообщение.
    const notifications = new Map();

    const addNotification = (telegramId, message) => {
      if (!telegramId) return;

      const key = String(telegramId);

      if (!notifications.has(key)) {
        notifications.set(key, []);
      }

      notifications.get(key).push(message);
    };

    // Уведомление прямому партнёру
    if (
      directPartner?.telegramId &&
      commissionResult.result === "paid_with_commissions" &&
      Number(commissionResult.direct_commission) > 0
    ) {
      addNotification(
        directPartner.telegramId,
        "<b>У ВАС НОВАЯ ПРОДАЖА</b>\n\n" +
          `Курс: <b>${courseName}</b>\n` +
          `Сумма продажи: <b>${saleAmount}</b>\n` +
          `Ваша комиссия: <b>${directCommission}</b>`
      );
    }

    // Уведомление субпартнёру
    if (
      subpartner?.telegramId &&
      commissionResult.result === "paid_with_commissions" &&
      Number(commissionResult.subpartner_commission) > 0
    ) {
      addNotification(
        subpartner.telegramId,
        "<b>ПРОДАЖА В ВАШЕЙ КОМАНДЕ</b>\n\n" +
          `Партнёр: <b>${escapeHTML(directPartner?.name || "Не определён")}</b>\n` +
          `Курс: <b>${courseName}</b>\n` +
          `Сумма продажи: <b>${saleAmount}</b>\n` +
          `Ваша комиссия: <b>${subpartnerCommission}</b>`
      );
    }

    // Уведомление администратору
    const adminMessage =
      "<b>НОВАЯ ОПЛАЧЕННАЯ ПРОДАЖА</b>\n\n" +
      `Покупатель: <b>${escapeHTML(buyerName)}</b>\n` +
      `Telegram ID покупателя: ${buyer.telegram_id}\n` +
      `Курс: <b>${courseName}</b>\n` +
      `Сумма продажи: <b>${saleAmount}</b>\n\n` +
      "<b>ПАРТНЁРСКАЯ СТРУКТУРА</b>\n" +
      `Прямой партнёр: <b>${directName}</b>\n` +
      `Комиссия прямого партнёра: <b>${directCommission}</b>\n` +
      `Субпартнёр: <b>${subpartnerName}</b>\n` +
      `Комиссия субпартнёра: <b>${subpartnerCommission}</b>`;

    addNotification(ADMIN_TELEGRAM_ID, adminMessage);

    // Отправляем одно сообщение каждому уникальному Telegram ID
    for (const [telegramId, messages] of notifications.entries()) {
      const combinedMessage = messages.join("\n\n━━━━━━━━━━━━━━\n\n");

      await sendPartnerNotification(telegramId, combinedMessage);
    }
  } catch (error) {
    // Ошибка уведомления не отменяет уже подтверждённую оплату
    console.error("Paid purchase notification error:", error);
  }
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

// Создание пользователя и сохранение реферальной привязки
const getOrCreateUser = async (telegramUser, referralCode = null) => {
  if (!telegramUser?.id) {
    throw new Error("Telegram user ID is missing");
  }

  const { data: user, error } = await supabase
    .from("users")
    .upsert(
      {
        telegram_id: telegramUser.id,
        first_name: telegramUser.first_name || "",
        username: telegramUser.username || null
      },
      { onConflict: "telegram_id" }
    )
    .select("id, telegram_id, referred_by_partner_id")
    .single();

  if (error) {
    console.error("Supabase user error:", error);
    throw new Error("Не удалось определить пользователя");
  }

  // Первоначальная партнёрская привязка не перезаписывается
  if (referralCode && !user.referred_by_partner_id) {
    const { data: partner, error: partnerError } = await supabase
      .from("partners")
      .select("id, user_id")
      .eq("referral_code", referralCode)
      .eq("is_active", true)
      .maybeSingle();

    if (partnerError) {
      console.error("Referral partner lookup error:", partnerError);
    } else if (
      partner &&
      Number(partner.user_id) !== Number(user.id)
    ) {
      const { error: referralError } = await supabase
        .from("users")
        .update({ referred_by_partner_id: partner.id })
        .eq("id", user.id)
        .is("referred_by_partner_id", null);

      if (referralError) {
        console.error("Referral save error:", referralError);
      }
    }
  }

  return user;
};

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

const approveJoinRequest = async (telegramId, chatId) => {
  const result = await telegram("approveChatJoinRequest", {
    chat_id: chatId,
    user_id: telegramId
  });

  if (!result.ok) return false;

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

const handleChatJoinRequest = async (joinRequest) => {
  const chatId = joinRequest.chat?.id;
  const telegramId = joinRequest.from?.id;

  if (!chatId || !telegramId) {
    console.error("Join request is missing chat or user ID");
    return;
  }

  const courseSlug = CHANNEL_COURSES[String(chatId)];
  if (!courseSlug) return;

  const { error: saveError } = await supabase
    .from("channel_join_requests")
    .upsert(
      {
        telegram_id: telegramId,
        chat_id: chatId,
        course_slug: courseSlug
      },
      { onConflict: "telegram_id,chat_id" }
    );

  if (saveError) {
    console.error("Join request save error:", saveError);
    throw new Error("Не удалось сохранить заявку на вступление");
  }

  const isPaid = await hasPaidCourse(telegramId, courseSlug);

  if (!isPaid) {
    console.log(
      `Join request waiting for payment: ${telegramId}, ${courseSlug}`
    );
    return;
  }

  await approveJoinRequest(telegramId, chatId);
};

// Одобрение всех сохранённых заявок пользователя на курс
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

  let approved = 0;
  let failed = 0;

  for (const joinRequest of requests || []) {
    const success = await approveJoinRequest(
      joinRequest.telegram_id,
      joinRequest.chat_id
    );

    if (success) approved++;
    else failed++;
  }

  return {
    total: (requests || []).length,
    approved,
    failed
  };
};

// Ручное подтверждение оплаты администратором
// Начисление партнёрских комиссий выполняется SQL-функцией Supabase
const confirmPurchase = async (chatId, telegramUser, purchaseId) => {
  if (Number(telegramUser?.id) !== ADMIN_TELEGRAM_ID) {
    return telegram("sendMessage", {
      chat_id: chatId,
      text: "У вас нет доступа к этой команде."
    });
  }

  const id = Number(purchaseId);

  if (!Number.isSafeInteger(id) || id <= 0) {
    return telegram("sendMessage", {
      chat_id: chatId,
      text: "Укажите корректный ID покупки.\n\nПример:\n/paid 123"
    });
  }

  const { data: purchase, error: purchaseError } = await supabase
    .from("purchases")
    .select("id, user_id, course_id, amount, status, direct_partner_id, subpartner_id")
    .eq("id", id)
    .maybeSingle();

  if (purchaseError) {
    console.error("Admin purchase lookup error:", purchaseError);

    return telegram("sendMessage", {
      chat_id: chatId,
      text: "Не удалось проверить покупку. Проверьте журнал Render."
    });
  }

  if (!purchase) {
    return telegram("sendMessage", {
      chat_id: chatId,
      text: "Покупка с таким ID не найдена."
    });
  }

  if (purchase.status === "paid") {
    return telegram("sendMessage", {
      chat_id: chatId,
      text: "Эта покупка уже отмечена как оплаченная."
    });
  }

  if (purchase.status !== "pending") {
    return telegram("sendMessage", {
      chat_id: chatId,
      text: `Нельзя подтвердить покупку со статусом: ${purchase.status}`
    });
  }

  const { data: user, error: userError } = await supabase
    .from("users")
    .select("telegram_id, first_name, username")
    .eq("id", purchase.user_id)
    .maybeSingle();

  if (userError || !user) {
    console.error("Admin purchase user lookup error:", userError);

    return telegram("sendMessage", {
      chat_id: chatId,
      text: "Не удалось найти покупателя."
    });
  }

  const { data: course, error: courseError } = await supabase
    .from("courses")
    .select("slug, title")
    .eq("id", purchase.course_id)
    .maybeSingle();

  if (courseError || !course) {
    console.error("Admin purchase course lookup error:", courseError);

    return telegram("sendMessage", {
      chat_id: chatId,
      text: "Не удалось найти курс покупки."
    });
  }

  // ВАЖНО: статус и комиссии меняются одной SQL-функцией.
  // Если начисление не удалось, покупка не будет подтверждена.
  const { data: commissionResult, error: commissionError } =
    await supabase.rpc("confirm_purchase_with_commissions", {
      p_purchase_id: id
    });

  if (commissionError) {
    console.error("Purchase commission RPC error:", commissionError);

    return telegram("sendMessage", {
      chat_id: chatId,
      text:
        "Не удалось подтвердить оплату и начислить партнёрские комиссии.\n\n" +
        "Покупка не была выдана автоматически. Проверьте журнал Render и Supabase."
    });
  }

  if (commissionResult?.result === "not_found") {
    return telegram("sendMessage", {
      chat_id: chatId,
      text: "Покупка с таким ID не найдена."
    });
  }

  if (commissionResult?.result === "already_paid") {
    return telegram("sendMessage", {
      chat_id: chatId,
      text: "Эта покупка уже отмечена как оплаченная."
    });
  }

  if (commissionResult?.result === "invalid_status") {
    return telegram("sendMessage", {
      chat_id: chatId,
      text: `Нельзя подтвердить покупку со статусом: ${commissionResult.status}`
    });
  }

  if (
    commissionResult?.result !== "paid_without_partner" &&
    commissionResult?.result !== "paid_with_commissions"
  ) {
    console.error("Unexpected commission RPC result:", commissionResult);

    return telegram("sendMessage", {
      chat_id: chatId,
      text: "Получен неизвестный результат подтверждения оплаты. Проверьте журнал Render."
    });
  }

  let joinResult = { total: 0, approved: 0, failed: 0 };

  try {
    joinResult = await approvePendingJoinRequests(
      user.telegram_id,
      course.slug
    );
  } catch (error) {
    console.error("Auto approval after payment error:", error);
  }

  // Уведомления отправляются только после нового успешного подтверждения.
  // Повторная команда /paid не приведёт к повторным уведомлениям.
  await notifyPaidPurchase({
    purchase,
    buyer: user,
    course,
    commissionResult
  });

  let resultText =
    `<b>ОПЛАТА ПОДТВЕРЖДЕНА</b>\n\n` +
    `Покупка: ${id}\n` +
    `Курс: ${escapeHTML(course.title || course.slug)}\n` +
    `Сумма покупки: ${escapeHTML(purchase.amount)}\n` +
    `Telegram ID покупателя: ${user.telegram_id}\n\n`;

  if (commissionResult.result === "paid_without_partner") {
    resultText +=
      "<b>ПАРТНЁРСКИЕ НАЧИСЛЕНИЯ</b>\n" +
      "Покупка оформлена без реферального партнёра.\n";
  } else {
    resultText +=
      `<b>ПАРТНЁРСКИЕ НАЧИСЛЕНИЯ</b>\n\n` +
      `Прибыль SPEKTOR (90%): ${commissionResult.profit}\n\n` +
      `<b>ПРЯМОЙ ПАРТНЁР</b>\n` +
      `Количество оплаченных продаж: ${commissionResult.sales_count}\n` +
      `Ставка: ${commissionResult.direct_rate}%\n` +
      `Начислено: ${commissionResult.direct_commission}\n\n` +
      `<b>СУБПАРТНЁР</b>\n` +
      `Начислено: ${commissionResult.subpartner_commission}\n`;
  }

  resultText += "\n";

  if (joinResult.approved > 0) {
    resultText += `Заявка на вступление одобрена: ${joinResult.approved}`;
  } else if (joinResult.failed > 0) {
    resultText +=
      "Оплата подтверждена, но Telegram не принял одобрение заявки. Проверьте права бота и наличие активной заявки.";
  } else {
    resultText +=
      "Оплата подтверждена. Сохранённых заявок на вступление пока нет.";
  }

  return telegram("sendMessage", {
    chat_id: chatId,
    text: resultText,
    parse_mode: "HTML"
  });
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

// Создание покупки с фиксацией партнёра и субпартнёра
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

  const { data: currentUser, error: userError } = await supabase
    .from("users")
    .select("referred_by_partner_id")
    .eq("id", user.id)
    .single();

  if (userError) {
    console.error("Referral user lookup error:", userError);
    throw new Error("Не удалось определить партнёра");
  }

  const directPartnerId =
    currentUser.referred_by_partner_id || null;

  let subpartnerId = null;

  if (directPartnerId) {
    const { data: directPartner, error: directPartnerError } =
      await supabase
        .from("partners")
        .select("referrer_partner_id")
        .eq("id", directPartnerId)
        .maybeSingle();

    if (directPartnerError) {
      console.error("Subpartner lookup error:", directPartnerError);
      throw new Error("Не удалось определить субпартнёра");
    }

    subpartnerId =
      directPartner?.referrer_partner_id || null;
  }

  const { data: purchase, error: purchaseError } = await supabase
    .from("purchases")
    .insert({
      user_id: user.id,
      course_id: course.id,
      amount: course.price,
      status: "pending",
      direct_partner_id: directPartnerId,
      subpartner_id: subpartnerId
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

    if (update.chat_join_request) {
      await handleChatJoinRequest(update.chat_join_request);
      return Response.json({ ok: true });
    }

    if (update.message) {
      const message = update.message;
      const chatId = message.chat.id;
      const messageText = message.text || "";
      const telegramUser = message.from;

      // Команда администратора: /paid ID_ПОКУПКИ
      if (messageText.startsWith("/paid")) {
        const parts = messageText.trim().split(/\s+/);
        const purchaseId = parts[1] || null;

        await confirmPurchase(chatId, telegramUser, purchaseId);

        return Response.json({ ok: true });
      }

      // Старт и обработка партнёрской ссылки
      if (messageText.startsWith("/start")) {
        const parts = messageText.trim().split(/\s+/);
        const startParameter = parts[1] || "";

        const referralMatch = startParameter.match(
          /^c_([a-zA-Z0-9]+)$/
        );

        const referralCode = referralMatch
          ? referralMatch[1]
          : null;

        try {
          await getOrCreateUser(telegramUser, referralCode);
        } catch (error) {
          console.error("Start user registration error:", error);
        }

        await sendMainMenu(chatId);

        return Response.json({ ok: true });
      }

      if (messageText === "Меню") {
        await sendMainMenu(chatId);
        return Response.json({ ok: true });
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

      if (!chatId) return Response.json({ ok: true });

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
