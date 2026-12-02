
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

  if (!result.ok) {
    console.error("Telegram API error:", result);
  }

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

  if (existing) {
    return existing;
  }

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

  const code = randomBytes(6).toString("hex");

  const { data, error } = await supabase
    .from("partners")
    .insert({
      user_id: userId,
      referrer_partner_id: referrerPartnerId,
      referral_code: code,
    })
    .select("*")
    .single();

  if (error) throw error;

  return data;
}

async function showDashboard(chatId, partner) {
  const { count: directSales } = await supabase
    .from("purchases")
    .select("id", { count: "exact", head: true })
    .eq("direct_partner_id", partner.id)
    .eq("status", "paid");

  const { count: teamCount } = await supabase
    .from("partners")
    .select("id", { count: "exact", head: true })
    .eq("referrer_partner_id", partner.id);

  const { data: directCommissions } = await supabase
    .from("partner_commissions")
    .select("direct_commission")
    .eq("direct_partner_id", partner.id)
    .eq("status", "accrued");

  const { data: subCommissions } = await supabase
    .from("partner_commissions")
    .select("subpartner_commission")
    .eq("subpartner_id", partner.id)
    .eq("status", "accrued");

  const directBalance = (directCommissions || []).reduce(
    (sum, item) => sum + Number(item.direct_commission || 0),
    0
  );

  const subBalance = (subCommissions || []).reduce(
    (sum, item) => sum + Number(item.subpartner_commission || 0),
    0
  );

  const balance = directBalance + subBalance;

  await sendMessage(
    chatId,
    `👤 <b>МОЙ КАБИНЕТ SPEKTOR</b>\n\n` +
      `💰 Начислено к выплате: <b>${balance.toFixed(2)} ₽</b>\n` +
      `🛒 Продаж: <b>${directSales || 0}</b>\n` +
      `👥 Приглашённых партнёров: <b>${teamCount || 0}</b>\n\n` +
      `Выбери нужный раздел:`,
    [
      [
        { text: "🔗 Мои ссылки", callback_data: "links" },
        { text: "👥 Моя команда", callback_data: "team" },
      ],
      [
        { text: "💰 Мой баланс", callback_data: "balance" },
      ],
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
      `🛒 <b>Для покупателей:</b>\n` +
      `<code>${buyerLink}</code>\n\n` +
      `👥 <b>Для приглашения партнёров:</b>\n` +
      `<code>${partnerLink}</code>\n\n` +
      `Покупатели переходят в магазин по первой ссылке.\n` +
      `Новые партнёры регистрируются по второй.`,
    [[{ text: "Назад", callback_data: "dashboard" }]]
  );
}

async function showTeam(chatId, partner) {
  const { data, error } = await supabase
    .from("partners")
    .select("id, user_id, referral_code, created_at")
    .eq("referrer_partner_id", partner.id)
    .order("created_at", { ascending: false });

  if (error) throw error;

  if (!data || data.length === 0) {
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

  const lines = data.map((partnerItem, index) => {
    const user = (users || []).find(
      (item) => item.id === partnerItem.user_id
    );

    const name = user?.first_name || user?.username || "Партнёр";

    return `${index + 1}. ${name}`;
  });

  await sendMessage(
    chatId,
    `👥 <b>МОЯ КОМАНДА</b>\n\n${lines.join("\n")}`,
    [[{ text: "Назад", callback_data: "dashboard" }]]
  );
}

async function showBalance(chatId, partner) {
  const { data: direct } = await supabase
    .from("partner_commissions")
    .select("direct_commission, status")
    .eq("direct_partner_id", partner.id);

  const { data: sub } = await supabase
    .from("partner_commissions")
    .select("subpartner_commission, status")
    .eq("subpartner_id", partner.id);

  const rows = [
    ...(direct || []).map((item) => ({
      amount: Number(item.direct_commission || 0),
      status: item.status,
    })),
    ...(sub || []).map((item) => ({
      amount: Number(item.subpartner_commission || 0),
      status: item.status,
    })),
  ];

  const accrued = rows
    .filter((item) => item.status === "accrued")
    .reduce((sum, item) => sum + item.amount, 0);

  const paid = rows
    .filter((item) => item.status === "paid")
    .reduce((sum, item) => sum + item.amount, 0);

  await sendMessage(
    chatId,
    `💰 <b>МОЙ БАЛАНС</b>\n\n` +
      `Ожидает выплаты: <b>${accrued.toFixed(2)} ₽</b>\n` +
      `Уже выплачено: <b>${paid.toFixed(2)} ₽</b>\n` +
      `Всего начислено: <b>${(accrued + paid).toFixed(2)} ₽</b>`,
    [[{ text: "Назад", callback_data: "dashboard" }]]
  );
}

async function handleStart(message) {
  const from = message.from;
  const chatId = message.chat.id;
  const parts = (message.text || "").trim().split(/\s+/);

  const startParameter = parts[1] || "";
  const referralCode = startParameter.startsWith("p_")
    ? startParameter.slice(2)
    : null;

  const userId = await getOrCreateUser(from);
  const partner = await registerPartner(userId, referralCode);

  if (String(from.id) === ADMIN_ID) {
    await sendMessage(
      chatId,
      `🛠 <b>ПАНЕЛЬ АДМИНИСТРАТОРА SPEKTOR</b>\n\n` +
        `Партнёрская система подключена.\n` +
        `Раздел управления заказами и выплатами будет добавлен следующим этапом.`,
      [[{ text: "Мой партнёрский кабинет", callback_data: "dashboard" }]]
    );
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
    await sendMessage(
      chatId,
      "🛠 Административный раздел будет подключён следующим этапом."
    );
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

  if (!chatId || !telegramId) return;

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

  switch (callback.data) {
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
    if (!BOT_TOKEN || !process.env.NEXT_PUBLIC_SUPABASE_URL ||
        !process.env.SUPABASE_SECRET_KEY) {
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
