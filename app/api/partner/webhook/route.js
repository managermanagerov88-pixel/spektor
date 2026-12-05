
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "crypto";

export const runtime = "nodejs";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  }
);

const BOT_TOKEN = process.env.PARTNER_BOT_TOKEN;
const ADMIN_ID = "1125040535";
const STORE_BOT = "spektor_store_bot";
const PARTNER_BOT = "spektor_partners_bot";

async function telegram(method, body) {
  const response = await fetch(
    `https://api.telegram.org/bot${BOT_TOKEN}/${method}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }
  );

  const result = await response.json();

  if (!result.ok) console.error("Telegram API error:", result);

  return result;
}

async function sendMessage(chatId, text, keyboard = null) {
  return telegram("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    ...(keyboard
      ? { reply_markup: { inline_keyboard: keyboard } }
      : {}),
  });
}

async function answerCallback(callbackId) {
  return telegram("answerCallbackQuery", {
    callback_query_id: callbackId,
  });
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function money(value) {
  return `${Number(value || 0).toFixed(2)} ₽`;
}

function statusName(status) {
  const names = {
    pending: "Ожидает оплаты",
    paid: "Оплачен",
    cancelled: "Отменён",
    refunded: "Возвращён",
  };

  return names[status] || status || "Неизвестен";
}

function getCommissionLevel(sales) {
  if (sales <= 5) {
    return {
      rate: 25,
      next: 6,
      label: "25%",
    };
  }

  if (sales <= 20) {
    return {
      rate: 35,
      next: 21,
      label: "35%",
    };
  }

  if (sales <= 35) {
    return {
      rate: 40,
      next: 36,
      label: "40%",
    };
  }

  return {
    rate: 45,
    next: null,
    label: "45%",
  };
}

async function getOrCreateUser(from) {
  const { data, error } = await supabase
    .from("users")
    .upsert(
      {
        telegram_id: from.id,
        first_name: from.first_name || "",
        username: from.username || null,
      },
      { onConflict: "telegram_id" }
    )
    .select("id")
    .single();

  if (error) throw error;

  return data.id;
}

async function getPartner(userId) {
  const { data, error } = await supabase
    .from("partners")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw error;

  return data;
}

async function registerPartner(userId, referralCode = null) {
  const existing = await getPartner(userId);

  if (existing) return existing;

  let referrerPartnerId = null;

  if (referralCode) {
    const { data: inviter, error } = await supabase
      .from("partners")
      .select("id, user_id")
      .eq("referral_code", referralCode)
      .eq("is_active", true)
      .maybeSingle();

    if (error) throw error;

    if (inviter && inviter.user_id !== userId) {
      referrerPartnerId = inviter.id;
    }
  }

  const { data, error } = await supabase
    .from("partners")
    .insert({
      user_id: userId,
      referrer_partner_id: referrerPartnerId,
      referral_code: randomBytes(6).toString("hex"),
    })
    .select("*")
    .single();

  if (error) throw error;

  return data;
}

// -------------------- ПАРТНЁРСКИЙ КАБИНЕТ --------------------

async function showDashboard(chatId, partner) {
  const [
    salesResult,
    teamResult,
    directResult,
    subResult,
  ] = await Promise.all([
    supabase
      .from("purchases")
      .select("id", { count: "exact", head: true })
      .eq("direct_partner_id", partner.id)
      .eq("status", "paid"),

    supabase
      .from("partners")
      .select("id", { count: "exact", head: true })
      .eq("referrer_partner_id", partner.id),

    supabase
      .from("partner_commissions")
      .select("direct_commission")
      .eq("direct_partner_id", partner.id)
      .eq("status", "accrued"),

    supabase
      .from("partner_commissions")
      .select("subpartner_commission")
      .eq("subpartner_id", partner.id)
      .eq("status", "accrued"),
  ]);

  if (salesResult.error) throw salesResult.error;
  if (teamResult.error) throw teamResult.error;
  if (directResult.error) throw directResult.error;
  if (subResult.error) throw subResult.error;

  const directSales = salesResult.count || 0;
  const teamCount = teamResult.count || 0;

  const directBalance = (directResult.data || []).reduce(
    (sum, item) => sum + Number(item.direct_commission || 0),
    0
  );

  const subBalance = (subResult.data || []).reduce(
    (sum, item) => sum + Number(item.subpartner_commission || 0),
    0
  );

  const balance = directBalance + subBalance;
  const level = getCommissionLevel(directSales);

  let progressText;

  if (level.next === null) {
    progressText = "Максимальная ставка достигнута";
  } else {
    const remaining = level.next - directSales;
    progressText = `До ставки ${level.next === 6 ? "35%" : level.next === 21 ? "40%" : "45%"} осталось продаж: <b>${remaining}</b>`;
  }

  await sendMessage(
    chatId,
    `👤 <b>МОЙ КАБИНЕТ SPEKTOR</b>\n\n` +
      `💰 <b>БАЛАНС</b>\n` +
      `К выплате: <b>${money(balance)}</b>\n\n` +
      `📊 <b>ПАРТНЁРСКАЯ СТАТИСТИКА</b>\n` +
      `Оплаченных прямых продаж: <b>${directSales}</b>\n` +
      `Текущая ставка: <b>${level.label}</b>\n` +
      `${progressText}\n` +
      `Приглашённых партнёров: <b>${teamCount}</b>\n\n` +
      `💵 <b>НАЧИСЛЕНИЯ</b>\n` +
      `От прямых продаж: <b>${money(directBalance)}</b>\n` +
      `От субпартнёров: <b>${money(subBalance)}</b>\n\n` +
      `Выбери нужный раздел:`,
    [
      [
        { text: "🔗 Мои ссылки", callback_data: "links" },
        { text: "👥 Моя команда", callback_data: "team" },
      ],
      [{ text: "💰 Мой баланс", callback_data: "balance" }],
    ]
  );
}

async function showLinks(chatId, partner) {
  const buyerLink =
    `https://t.me/${STORE_BOT}?start=c_${partner.referral_code}`;

  const partnerLink =
    `https://t.me/${PARTNER_BOT}?start=p_${partner.referral_code}`;

  await sendMessage(
    chatId,
    `🔗 <b>ТВОИ ПАРТНЁРСКИЕ ССЫЛКИ</b>\n\n` +
      `🛒 <b>Для покупателей:</b>\n<code>${buyerLink}</code>\n\n` +
      `👥 <b>Для партнёров:</b>\n<code>${partnerLink}</code>\n\n` +
      `Покупатели переходят в магазин по первой ссылке.\n` +
      `Новые партнёры регистрируются по второй.`,
    [[{ text: "Назад", callback_data: "dashboard" }]]
  );
}

async function showTeam(chatId, partner) {
  const { data, error } = await supabase
    .from("partners")
    .select("id, user_id, created_at")
    .eq("referrer_partner_id", partner.id)
    .order("created_at", { ascending: false });

  if (error) throw error;

  if (!data?.length) {
    await sendMessage(
      chatId,
      "👥 Пока у тебя нет приглашённых партнёров.",
      [[{ text: "Назад", callback_data: "dashboard" }]]
    );
    return;
  }

  const userIds = data.map((item) => item.user_id);

  const { data: users, error: usersError } = await supabase
    .from("users")
    .select("id, first_name, username")
    .in("id", userIds);

  if (usersError) throw usersError;

  const lines = data.map((item, index) => {
    const user = (users || []).find((u) => u.id === item.user_id);
    return `${index + 1}. ${escapeHtml(
      user?.first_name || user?.username || "Партнёр"
    )}`;
  });

  await sendMessage(
    chatId,
    `👥 <b>МОЯ КОМАНДА</b>\n\n${lines.join("\n")}`,
    [[{ text: "Назад", callback_data: "dashboard" }]]
  );
}

async function showBalance(chatId, partner) {
  const { data: direct, error: directError } = await supabase
    .from("partner_commissions")
    .select("direct_commission, status")
    .eq("direct_partner_id", partner.id);

  if (directError) throw directError;

  const { data: sub, error: subError } = await supabase
    .from("partner_commissions")
    .select("subpartner_commission, status")
    .eq("subpartner_id", partner.id);

  if (subError) throw subError;

  const rows = [
    ...(direct || []).map((item) => ({
      amount: Number(item.direct_commission || 0),
      status: item.status,
      type: "direct",
    })),
    ...(sub || []).map((item) => ({
      amount: Number(item.subpartner_commission || 0),
      status: item.status,
      type: "sub",
    })),
  ];

  const accrued = rows
    .filter((item) => item.status === "accrued")
    .reduce((sum, item) => sum + item.amount, 0);

  const paid = rows
    .filter((item) => item.status === "paid")
    .reduce((sum, item) => sum + item.amount, 0);

  const directTotal = rows
    .filter((item) => item.type === "direct")
    .reduce((sum, item) => sum + item.amount, 0);

  const subTotal = rows
    .filter((item) => item.type === "sub")
    .reduce((sum, item) => sum + item.amount, 0);

  await sendMessage(
    chatId,
    `💰 <b>МОЙ БАЛАНС</b>\n\n` +
      `⏳ Ожидает выплаты: <b>${money(accrued)}</b>\n` +
      `✅ Уже выплачено: <b>${money(paid)}</b>\n` +
      `📈 Всего начислено: <b>${money(accrued + paid)}</b>\n\n` +
      `💵 От прямых продаж: <b>${money(directTotal)}</b>\n` +
      `🤝 От субпартнёров: <b>${money(subTotal)}</b>`,
    [[{ text: "Назад", callback_data: "dashboard" }]]
  );
}

// -------------------- АДМИН-ПАНЕЛЬ --------------------

async function showAdminMenu(chatId) {
  await sendMessage(
    chatId,
    `🛠 <b>АДМИНИСТРАТОР SPEKTOR</b>\n\n` +
      `Управление заказами и партнёрской системой.`,
    [
      [{ text: "📦 Все заказы", callback_data: "admin_orders_all" }],
      [
        { text: "🕒 Ожидают оплаты", callback_data: "admin_orders_pending" },
        { text: "✅ Оплаченные", callback_data: "admin_orders_paid" },
      ],
      [{ text: "❌ Отменённые", callback_data: "admin_orders_cancelled" }],
      [{ text: "👤 Мой партнёрский кабинет", callback_data: "dashboard" }],
    ]
  );
}

async function getOrderPeople(orders) {
  const userIds = [...new Set(orders.map((o) => o.user_id).filter(Boolean))];
  const courseIds = [...new Set(orders.map((o) => o.course_id).filter(Boolean))];
  const partnerIds = [...new Set(
    orders.flatMap((o) => [o.direct_partner_id, o.subpartner_id]).filter(Boolean)
  )];

  const [usersResult, coursesResult, partnersResult] = await Promise.all([
    userIds.length
      ? supabase.from("users").select("id, telegram_id, first_name, username").in("id", userIds)
      : Promise.resolve({ data: [] }),
    courseIds.length
      ? supabase.from("courses").select("id, title, slug").in("id", courseIds)
      : Promise.resolve({ data: [] }),
    partnerIds.length
      ? supabase.from("partners").select("id, user_id").in("id", partnerIds)
      : Promise.resolve({ data: [] }),
  ]);

  if (usersResult.error) throw usersResult.error;
  if (coursesResult.error) throw coursesResult.error;
  if (partnersResult.error) throw partnersResult.error;

  const partnerUserIds = (partnersResult.data || []).map((p) => p.user_id);

  const partnerUsersResult = partnerUserIds.length
    ? await supabase
        .from("users")
        .select("id, first_name, username")
        .in("id", partnerUserIds)
    : { data: [] };

  if (partnerUsersResult.error) throw partnerUsersResult.error;

  return {
    users: usersResult.data || [],
    courses: coursesResult.data || [],
    partners: partnersResult.data || [],
    partnerUsers: partnerUsersResult.data || [],
  };
}

function getPersonName(user) {
  if (!user) return "Не указан";

  return user.first_name || (
    user.username ? `@${user.username}` : "Без имени"
  );
}

async function showAdminOrders(chatId, status = "all") {
  let query = supabase
    .from("purchases")
    .select("id, user_id, course_id, amount, status, created_at, direct_partner_id, subpartner_id")
    .order("created_at", { ascending: false })
    .limit(10);

  if (status !== "all") {
    query = query.eq("status", status);
  }

  const { data: orders, error } = await query;

  if (error) throw error;

  const titles = {
    all: "ВСЕ ЗАКАЗЫ",
    pending: "ОЖИДАЮТ ОПЛАТЫ",
    paid: "ОПЛАЧЕННЫЕ ЗАКАЗЫ",
    cancelled: "ОТМЕНЁННЫЕ ЗАКАЗЫ",
  };

  if (!orders?.length) {
    await sendMessage(
      chatId,
      `📦 <b>${titles[status]}</b>\n\nЗаказов в этой категории пока нет.`,
      [[{ text: "Назад в админ-панель", callback_data: "admin_menu" }]]
    );
    return;
  }

  const people = await getOrderPeople(orders);

  const buttons = orders.map((order) => {
    const course = people.courses.find((c) => c.id === order.course_id);
    const label =
      `#${order.id} · ${course?.title || "Курс"} · ${money(order.amount)}`;

    return [{
      text: label.slice(0, 60),
      callback_data: `admin_order_${order.id}`,
    }];
  });

  await sendMessage(
    chatId,
    `📦 <b>${titles[status]}</b>\n\n` +
      `Показаны последние ${orders.length} заказов.\n` +
      `Нажми на заказ, чтобы открыть подробности.`,
    [
      ...buttons,
      [{ text: "Назад в админ-панель", callback_data: "admin_menu" }],
    ]
  );
}

async function showAdminOrder(chatId, orderId) {
  const { data: order, error } = await supabase
    .from("purchases")
    .select("id, user_id, course_id, amount, status, created_at, direct_partner_id, subpartner_id")
    .eq("id", orderId)
    .maybeSingle();

  if (error) throw error;

  if (!order) {
    await sendMessage(chatId, "Заказ не найден.");
    return;
  }

  const people = await getOrderPeople([order]);

  const buyer = people.users.find((u) => u.id === order.user_id);
  const course = people.courses.find((c) => c.id === order.course_id);

  const sellerPartner = people.partners.find(
    (p) => p.id === order.direct_partner_id
  );

  const inviterPartner = people.partners.find(
    (p) => p.id === order.subpartner_id
  );

  const sellerUser = sellerPartner
    ? people.partnerUsers.find((u) => u.id === sellerPartner.user_id)
    : null;

  const inviterUser = inviterPartner
    ? people.partnerUsers.find((u) => u.id === inviterPartner.user_id)
    : null;

  const date = order.created_at
    ? new Date(order.created_at).toLocaleString("ru-RU", {
        timeZone: "Europe/Moscow",
      })
    : "Не указана";

  const buyerName = getPersonName(buyer);
  const sellerName = getPersonName(sellerUser);
  const inviterName = getPersonName(inviterUser);

  await sendMessage(
    chatId,
    `📄 <b>ЗАКАЗ #${order.id}</b>\n\n` +
      `📚 Курс: <b>${escapeHtml(course?.title || "Не найден")}</b>\n` +
      `💵 Сумма: <b>${money(order.amount)}</b>\n` +
      `📌 Статус: <b>${escapeHtml(statusName(order.status))}</b>\n` +
      `📅 Дата: <b>${escapeHtml(date)}</b>\n\n` +
      `👤 <b>ПОКУПАТЕЛЬ</b>\n` +
      `Имя: ${escapeHtml(buyerName)}\n` +
      `Username: ${buyer?.username ? "@" + escapeHtml(buyer.username) : "Нет"}\n` +
      `Telegram ID: <code>${buyer?.telegram_id || "Не указан"}</code>\n\n` +
      `🤝 <b>ПАРТНЁРЫ</b>\n` +
      `Продавец: ${escapeHtml(sellerName)}\n` +
      `Пригласивший партнёра: ${escapeHtml(inviterName)}\n`,
    [
      [{ text: "Назад к заказам", callback_data: "admin_orders_all" }],
      [{ text: "В админ-панель", callback_data: "admin_menu" }],
    ]
  );
}

// -------------------- ОБРАБОТКА TELEGRAM --------------------

async function handleStart(message) {
  const from = message.from;
  const chatId = message.chat.id;
  const parts = (message.text || "").trim().split(/\s+/);

  const startParameter = parts[1] || "";
  const referralCode = startParameter.startsWith("p_")
    ? startParameter.slice(2)
    : null;

  const userId = await getOrCreateUser(from);
  await registerPartner(userId, referralCode);

  if (String(from.id) === ADMIN_ID) {
    await showAdminMenu(chatId);
    return;
  }

  await sendMessage(
    chatId,
    `👋 <b>ДОБРО ПОЖАЛОВАТЬ В SPEKTOR PARTNERS</b>\n\n` +
      `Твой партнёрский кабинет создан.\n` +
      `Здесь ты сможешь получать ссылки, приглашать покупателей и партнёров, а также отслеживать начисления.`,
    [[{ text: "Открыть мой кабинет", callback_data: "dashboard" }]]
  );
}

async function handleMessage(message) {
  if (!message?.from || !message?.chat) return;

  const chatId = message.chat.id;
  const text = (message.text || "").trim();

  if (text.startsWith("/start")) {
    await handleStart(message);
    return;
  }

  if (text === "/admin" && String(message.from.id) === ADMIN_ID) {
    await showAdminMenu(chatId);
    return;
  }

  await sendMessage(
    chatId,
    "Используй команду /start, чтобы открыть партнёрский кабинет."
  );
}

async function handleCallback(callback) {
  await answerCallback(callback.id);

  const chatId = callback.message?.chat?.id;
  const telegramId = callback.from?.id;
  const action = callback.data || "";

  if (!chatId || !telegramId) return;

  if (String(telegramId) === ADMIN_ID) {
    if (action === "admin_menu") {
      await showAdminMenu(chatId);
      return;
    }

    if (action === "admin_orders_all") {
      await showAdminOrders(chatId, "all");
      return;
    }

    if (action === "admin_orders_pending") {
      await showAdminOrders(chatId, "pending");
      return;
    }

    if (action === "admin_orders_paid") {
      await showAdminOrders(chatId, "paid");
      return;
    }

    if (action === "admin_orders_cancelled") {
      await showAdminOrders(chatId, "cancelled");
      return;
    }

    if (action.startsWith("admin_order_")) {
      const orderId = Number(action.replace("admin_order_", ""));

      if (Number.isInteger(orderId) && orderId > 0) {
        await showAdminOrder(chatId, orderId);
      }

      return;
    }
  }

  const { data: user, error: userError } = await supabase
    .from("users")
    .select("id")
    .eq("telegram_id", telegramId)
    .maybeSingle();

  if (userError) throw userError;

  if (!user) {
    await sendMessage(chatId, "Сначала отправь команду /start.");
    return;
  }

  const partner = await getPartner(user.id);

  if (!partner || !partner.is_active) {
    await sendMessage(chatId, "Партнёрский профиль не найден или отключён.");
    return;
  }

  switch (action) {
    case "dashboard":
      await showDashboard(chatId, partner);
      break;

    case "links":
      await showLinks(chatId, partner);
      break;

    case "team":
      await showTeam(chatId, partner);
      break;

    case "balance":
      await showBalance(chatId, partner);
      break;
  }
}

export async function POST(request) {
  try {
    if (
      !BOT_TOKEN ||
      !process.env.NEXT_PUBLIC_SUPABASE_URL ||
      !process.env.SUPABASE_SECRET_KEY
    ) {
      console.error("Partner bot environment variables are missing.");
      return Response.json({ ok: false }, { status: 500 });
    }

    const update = await request.json();

    if (update.message) {
      await handleMessage(update.message);
    }

    if (update.callback_query) {
      await handleCallback(update.callback_query);
    }

    return Response.json({ ok: true });
  } catch (error) {
    console.error("Partner webhook error:", error);

    return Response.json(
      { ok: false, error: "Internal server error" },
      { status: 500 }
    );
  }
}
