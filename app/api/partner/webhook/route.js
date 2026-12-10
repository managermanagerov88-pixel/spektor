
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
const PARTNER_AVATAR_URL =
  "https://spektor.onrender.com/spektor_partners.png";
const SUPPORT_URL = "https://t.me/spektor_mng";

// -------------------- TELEGRAM --------------------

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

async function deletePreviousMessage(chatId) {
  const { data: previousMessage, error } = await supabase
    .from("partner_bot_messages")
    .select("message_id")
    .eq("chat_id", chatId)
    .maybeSingle();

  if (error) {
    console.error("Could not read previous message:", error);
  }

  if (previousMessage?.message_id) {
    try {
      await telegram("deleteMessage", {
        chat_id: chatId,
        message_id: previousMessage.message_id,
      });
    } catch (error) {
      console.error("Could not delete previous message:", error);
    }
  }
}

async function saveMessageId(chatId, messageId) {
  const { error } = await supabase
    .from("partner_bot_messages")
    .upsert(
      {
        chat_id: chatId,
        message_id: messageId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "chat_id" }
    );

  if (error) {
    console.error("Could not save message ID:", error);
  }
}

async function sendMessage(chatId, text, keyboard = null) {
  await deletePreviousMessage(chatId);

  const result = await telegram("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    ...(keyboard
      ? { reply_markup: { inline_keyboard: keyboard } }
      : {}),
  });

  if (result?.ok && result.result?.message_id) {
    await saveMessageId(chatId, result.result.message_id);
  }

  return result;
}

async function sendPhotoMessage(chatId, photo, caption, keyboard = null) {
  await deletePreviousMessage(chatId);

  const result = await telegram("sendPhoto", {
    chat_id: chatId,
    photo,
    caption,
    parse_mode: "HTML",
    ...(keyboard
      ? { reply_markup: { inline_keyboard: keyboard } }
      : {}),
  });

  if (result?.ok && result.result?.message_id) {
    await saveMessageId(chatId, result.result.message_id);
  }

  return result;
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

function commissionStatusName(status) {
  const names = {
    accrued: "⏳ Ожидает выплаты",
    paid: "✅ Выплачено",
  };

  return names[status] || status || "Неизвестен";
}

function getCommissionLevel(sales) {
  if (sales <= 5) {
    return { rate: 25, next: 6, label: "25%" };
  }

  if (sales <= 20) {
    return { rate: 35, next: 21, label: "35%" };
  }

  if (sales <= 35) {
    return { rate: 40, next: 36, label: "40%" };
  }

  return { rate: 45, next: null, label: "45%" };
}

function getProgressText(sales, level) {
  if (level.next === null) {
    return "Максимальная ставка достигнута";
  }

  const nextRate =
    level.next === 6 ? "35%" :
    level.next === 21 ? "40%" : "45%";

  return `До ставки ${nextRate} осталось продаж: <b>${level.next - sales}</b>`;
}

function getPersonName(user) {
  if (!user) return "Не указан";

  return user.first_name || (
    user.username ? `@${user.username}` : "Без имени"
  );
}

function formatDate(value) {
  if (!value) return "Не указана";

  return new Date(value).toLocaleString("ru-RU", {
    timeZone: "Europe/Moscow",
  });
}

// -------------------- ПРИВЕТСТВИЕ И УСЛОВИЯ --------------------

function getWelcomeKeyboard() {
  return [
    [
      {
        text: "Открыть кабинет",
        callback_data: "dashboard",
        style: "success",
      },
    ],
    [
      {
        text: "Условия сотрудничества",
        callback_data: "terms_welcome",
      },
    ],
    [
      {
        text: "Поддержка",
        url: SUPPORT_URL,
      },
    ],
  ];
}

function getWelcomeText() {
  return (
    `<b>SPEKTOR PARTNERS</b> 💰\n\n` +
    `Стань партнёром SPEKTOR\n` +
    `Продвигай наши продукты, приглашай покупателей и развивай собственную команду\n\n` +
    `<i>Все инструменты для сотрудничества собраны в одном месте</i>`
  );
}

async function showWelcome(chatId, withPhoto = false) {
  const text = getWelcomeText();
  const keyboard = getWelcomeKeyboard();

  if (withPhoto) {
    const result = await sendPhotoMessage(
      chatId,
      PARTNER_AVATAR_URL,
      text,
      keyboard
    );

    if (!result?.ok) {
      await sendMessage(chatId, text, keyboard);
    }

    return;
  }

  await sendMessage(chatId, text, keyboard);
}

async function showTerms(chatId, backAction = "welcome_new") {
  const text =
    `<b>УСЛОВИЯ СОТРУДНИЧЕСТВА SPEKTOR</b>\n\n` +

    `<b>1. Как работает партнёрская программа</b>\n` +
    `Ты получаешь персональную ссылку для покупателей. ` +
    `Когда человек переходит по ней и совершает покупку, продажа закрепляется за тобой\n\n` +

    `<b>2. Комиссия с прямых продаж</b>\n` +
    `Размер комиссии зависит от количества твоих реальных оплаченных продаж:\n\n` +
    `• 1–5 продаж — <b>25%</b>\n` +
    `• 6–20 продаж — <b>35%</b>\n` +
    `• 21–35 продаж — <b>40%</b>\n` +
    `• 36 и более — <b>45%</b>\n\n` +

    `Процент рассчитывается от партнёрской базы SPEKTOR, которая составляет <b>90% стоимости курса</b>\n\n` +

    `<b>3. Дополнительный доход от команды</b>\n` +
    `Ты можешь приглашать других партнёров по своей персональной ссылке\n\n` +
    `Если приглашённый тобой партнёр совершает продажи, тебе начисляется дополнительная комиссия — <b>10% от партнёрской базы SPEKTOR</b> по этим продажам\n\n` +

    `<b>4. Важное правило по комиссиям</b>\n` +
    `Комиссия прямого партнёра не уменьшается из-за наличия пригласившего его партнёра\n\n` +
    `Прямой партнёр получает свою комиссию по установленной ставке, а пригласивший его партнёр дополнительно получает 10% от партнёрской базы SPEKTOR\n\n` +

    `<b>5. Когда учитывается продажа</b>\n` +
    `В статистику и расчёт уровня комиссии попадают только реальные оплаченные покупки. Тестовые и неоплаченные заказы не учитываются\n\n` +

    `<b>6. Начисления и выплаты</b>\n` +
    `Начисления отображаются в личном кабинете. Порядок и сроки выплат будут опубликованы отдельно\n\n` +

    `<b>7. Персональные ссылки</b>\n` +
    `Используй ссылку для покупателей, чтобы привлекать клиентов, и отдельную ссылку для приглашения новых партнёров\n\n` +

    `<i>Участие в партнёрской программе не гарантирует определённое количество продаж или дохода. Результат зависит от привлечения покупателей и фактических оплат</i>`;

  await sendMessage(
    chatId,
    text,
    [
      [{ text: "Открыть кабинет", callback_data: "dashboard", style: "success" }],
      [{ text: "Назад", callback_data: backAction }],
    ]
  );
}

// -------------------- ПОЛЬЗОВАТЕЛИ И ПАРТНЁРЫ --------------------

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

// -------------------- КОШЕЛЁК ДЛЯ ВЫПЛАТ --------------------

function getWalletNetworkName(network) {
  if (network === "TRC20") return "USDT TRC20";
  if (network === "TON") return "USDT TON";
  return "Не выбрана";
}

async function showWallet(chatId, partner) {
  const hasWallet =
    Boolean(partner.payout_wallet_address) &&
    Boolean(partner.payout_wallet_network);

  const text = hasWallet
    ? (
        `👛 <b>КОШЕЛЁК ДЛЯ ВЫПЛАТ</b>\n\n` +
        `Сеть: <b>${getWalletNetworkName(partner.payout_wallet_network)}</b>\n\n` +
        `Адрес:\n<code>${escapeHtml(partner.payout_wallet_address)}</code>\n\n` +
        `<i>Проверь адрес и сеть. При выплате средства будут отправляться именно на эти реквизиты.</i>`
      )
    : (
        `👛 <b>КОШЕЛЁК ДЛЯ ВЫПЛАТ</b>\n\n` +
        `Кошелёк пока не настроен.\n\n` +
        `Укажи адрес, на который в дальнейшем хочешь получать выплаты в USDT.\n\n` +
        `Сначала выбери сеть, затем отправь адрес кошелька.`
      );

  await sendMessage(
    chatId,
    text,
    [
      [{
        text: hasWallet ? "Изменить кошелёк" : "Добавить кошелёк",
        callback_data: "wallet_set",
        style: "success",
      }],
      [{ text: "Назад в кабинет", callback_data: "dashboard" }],
    ]
  );
}

async function showWalletNetworks(chatId) {
  await sendMessage(
    chatId,
    `🌐 <b>ВЫБОР СЕТИ</b>\n\n` +
      `Выбери сеть, в которой находится твой USDT.\n\n` +
      `• <b>TRC20</b> — сеть TRON\n` +
      `• <b>TON</b> — сеть TON\n\n` +
      `<i>Важно: адреса и сети несовместимы. Выбирай сеть, поддерживаемую твоим кошельком.</i>`,
    [
      [{ text: "USDT TRC20", callback_data: "wallet_network_trc20" }],
      [{ text: "USDT TON", callback_data: "wallet_network_ton" }],
      [{ text: "Отмена", callback_data: "wallet_cancel" }],
    ]
  );
}

async function startWalletAddressInput(chatId, partner, network) {
  const { error } = await supabase
    .from("partners")
    .update({
      payout_wallet_pending_network: network,
    })
    .eq("id", partner.id);

  if (error) throw error;

  await sendMessage(
    chatId,
    `✉️ <b>АДРЕС КОШЕЛЬКА</b>\n\n` +
      `Выбрана сеть: <b>${getWalletNetworkName(network)}</b>\n\n` +
      `Теперь отправь следующим сообщением адрес своего USDT-кошелька.\n\n` +
      `<i>Скопируй адрес непосредственно из приложения своего кошелька. Не отправляй seed-фразу, пароль или приватный ключ.</i>`,
    [[{ text: "Отмена", callback_data: "wallet_cancel" }]]
  );
}

function isValidWalletAddress(address, network) {
  if (!address || /\s/.test(address)) return false;

  if (network === "TRC20") {
    return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address);
  }

  if (network === "TON") {
    const friendlyAddress = /^[A-Za-z0-9_-]{48}$/.test(address);
    const rawAddress = /^0:[0-9a-fA-F]{64}$/.test(address);

    return friendlyAddress || rawAddress;
  }

  return false;
}

async function handleWalletAddress(message, partner) {
  const chatId = message.chat.id;
  const address = (message.text || "").trim();
  const network = partner.payout_wallet_pending_network;

  if (!network) return false;

  if (!isValidWalletAddress(address, network)) {
    await sendMessage(
      chatId,
      `⚠️ <b>АДРЕС НЕ ПРОШЁЛ ПРОВЕРКУ</b>\n\n` +
        `Похоже, адрес не соответствует формату сети <b>${getWalletNetworkName(network)}</b>.\n\n` +
        `Проверь адрес и отправь его ещё раз. Не добавляй пробелы или пояснения.`,
      [[{ text: "Отмена", callback_data: "wallet_cancel" }]]
    );

    return true;
  }

  const { data, error } = await supabase
    .from("partners")
    .update({
      payout_wallet_address: address,
      payout_wallet_network: network,
      payout_wallet_updated_at: new Date().toISOString(),
      payout_wallet_pending_network: null,
    })
    .eq("id", partner.id)
    .select("*")
    .single();

  if (error) throw error;

  await sendMessage(
    chatId,
    `✅ <b>КОШЕЛЁК СОХРАНЁН</b>\n\n` +
      `Сеть: <b>${getWalletNetworkName(data.payout_wallet_network)}</b>\n\n` +
      `Адрес:\n<code>${escapeHtml(data.payout_wallet_address)}</code>\n\n` +
      `<i>Перед будущей выплатой реквизиты можно будет проверить и изменить.</i>`,
    [
      [{ text: "Открыть кошелёк", callback_data: "wallet" }],
      [{ text: "В кабинет", callback_data: "dashboard" }],
    ]
  );

  return true;
}

async function cancelWalletSetup(chatId, partner) {
  const { error } = await supabase
    .from("partners")
    .update({
      payout_wallet_pending_network: null,
    })
    .eq("id", partner.id);

  if (error) throw error;

  const { data: refreshedPartner, error: partnerError } = await supabase
    .from("partners")
    .select("*")
    .eq("id", partner.id)
    .single();

  if (partnerError) throw partnerError;

  await showWallet(chatId, refreshedPartner);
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
      .eq("status", "paid")
      .eq("is_test", false),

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

  await sendMessage(
    chatId,
    `👤 <b>МОЙ КАБИНЕТ SPEKTOR</b>\n\n` +
      `💰 <b>БАЛАНС</b>\n` +
      `К выплате: <b>${money(balance)}</b>\n\n` +
      `📊 <b>ПАРТНЁРСКАЯ СТАТИСТИКА</b>\n` +
      `Оплаченных прямых продаж: <b>${directSales}</b>\n` +
      `Текущая ставка: <b>${level.label}</b>\n` +
      `${getProgressText(directSales, level)}\n` +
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
      [{ text: "👛 Кошелёк для выплат", callback_data: "wallet" }],
      [{ text: "Условия сотрудничества", callback_data: "terms_dashboard" }],
      [{ text: "Поддержка", url: SUPPORT_URL }],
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
      `Покупатели переходят в магазин по первой ссылке\n` +
      `Новые партнёры регистрируются по второй`,
    [[{ text: "Назад", callback_data: "dashboard" }]]
  );
}

async function getTeamMemberStats(ownerPartner, memberPartner) {
  const { data: purchases, error: purchasesError } = await supabase
    .from("purchases")
    .select("id, amount, direct_partner_id")
    .eq("direct_partner_id", memberPartner.id)
    .eq("status", "paid")
    .eq("is_test", false);

  if (purchasesError) throw purchasesError;

  const purchaseIds = (purchases || []).map((item) => item.id);

  let commissions = [];

  if (purchaseIds.length) {
    const { data, error } = await supabase
      .from("partner_commissions")
      .select(
        "purchase_id, direct_partner_id, subpartner_id, direct_commission, subpartner_commission, status"
      )
      .in("purchase_id", purchaseIds);

    if (error) throw error;

    commissions = data || [];
  }

  const { count: invitedCount, error: invitedError } = await supabase
    .from("partners")
    .select("id", { count: "exact", head: true })
    .eq("referrer_partner_id", memberPartner.id);

  if (invitedError) throw invitedError;

  const directSales = purchases?.length || 0;

  const turnover = (purchases || []).reduce(
    (sum, item) => sum + Number(item.amount || 0),
    0
  );

  const ownDirectRows = commissions.filter(
    (item) => item.direct_partner_id === memberPartner.id
  );

  const ownerSubRows = commissions.filter(
    (item) =>
      item.direct_partner_id === memberPartner.id &&
      item.subpartner_id === ownerPartner.id
  );

  const sumByStatus = (rows, field, status) =>
    rows
      .filter((item) => item.status === status)
      .reduce(
        (sum, item) => sum + Number(item[field] || 0),
        0
      );

  const ownAccrued = sumByStatus(
    ownDirectRows,
    "direct_commission",
    "accrued"
  );

  const ownPaid = sumByStatus(
    ownDirectRows,
    "direct_commission",
    "paid"
  );

  const ownerAccrued = sumByStatus(
    ownerSubRows,
    "subpartner_commission",
    "accrued"
  );

  const ownerPaid = sumByStatus(
    ownerSubRows,
    "subpartner_commission",
    "paid"
  );

  return {
    directSales,
    invitedCount: invitedCount || 0,
    turnover,
    level: getCommissionLevel(directSales),
    ownAccrued,
    ownPaid,
    ownerAccrued,
    ownerPaid,
  };
}

async function showTeam(chatId, targetPartner, backPartnerId = null) {
  const { data: team, error: teamError } = await supabase
    .from("partners")
    .select("id, user_id, created_at")
    .eq("referrer_partner_id", targetPartner.id)
    .order("created_at", { ascending: false });

  if (teamError) throw teamError;

  const backAction = backPartnerId
    ? `team_back_${backPartnerId}`
    : "dashboard";

  if (!team?.length) {
    await sendMessage(
      chatId,
      `👥 <b>КОМАНДА SPEKTOR</b>\n\n` +
        `У этого партнёра пока нет приглашённых участников`,
      [[{ text: "Назад", callback_data: backAction }]]
    );
    return;
  }

  const userIds = team.map((item) => item.user_id);

  const { data: users, error: usersError } = await supabase
    .from("users")
    .select("id, first_name, username")
    .in("id", userIds);

  if (usersError) throw usersError;

  const buttons = team.map((item) => {
    const user = (users || []).find(
      (u) => u.id === item.user_id
    );

    const name = getPersonName(user);

    return [{
      text: `👤 ${name}`.slice(0, 60),
      callback_data: `team_member_${targetPartner.id}_${item.id}`,
    }];
  });

  await sendMessage(
    chatId,
    `👥 <b>МОЯ КОМАНДА SPEKTOR</b>\n\n` +
      `Партнёров в этом списке: <b>${team.length}</b>\n\n` +
      `Выбери партнёра, чтобы открыть его статистику:`,
    [
      ...buttons,
      [{ text: "Назад", callback_data: backAction }],
    ]
  );
}

async function showTeamMember(
  chatId,
  ownerPartner,
  parentPartner,
  memberPartner
) {
  const { data: user, error: userError } = await supabase
    .from("users")
    .select("id, first_name, username")
    .eq("id", memberPartner.user_id)
    .maybeSingle();

  if (userError) throw userError;

  const stats = await getTeamMemberStats(
    ownerPartner,
    memberPartner
  );

  const name = escapeHtml(getPersonName(user));

  const username = user?.username
    ? `@${escapeHtml(user.username)}`
    : "Не указан";

  const ownerTotal = stats.ownerAccrued + stats.ownerPaid;
  const ownTotal = stats.ownAccrued + stats.ownPaid;

  const keyboard = [
    [{
      text: "👥 Команда этого партнёра",
      callback_data: `team_children_${memberPartner.id}`,
    }],
    [{
      text: "Назад к команде",
      callback_data: `team_back_${parentPartner.id}`,
    }],
  ];

  await sendMessage(
    chatId,
    `👤 <b>КАРТОЧКА ПАРТНЁРА</b>\n\n` +
      `<b>${name}</b>\n` +
      `Username: ${username}\n` +
      `ID партнёра: <code>${memberPartner.id}</code>\n\n` +
      `📊 <b>ЕГО СТАТИСТИКА</b>\n` +
      `Оплаченных прямых продаж: <b>${stats.directSales}</b>\n` +
      `Приглашённых партнёров: <b>${stats.invitedCount}</b>\n` +
      `Оборот прямых продаж: <b>${money(stats.turnover)}</b>\n` +
      `Текущая ставка: <b>${stats.level.label}</b>\n` +
      `${getProgressText(stats.directSales, stats.level)}\n\n` +
      `💵 <b>ЕГО НАЧИСЛЕНИЯ</b>\n` +
      `Всего начислено: <b>${money(ownTotal)}</b>\n` +
      `Ожидает выплаты: <b>${money(stats.ownAccrued)}</b>\n` +
      `Выплачено: <b>${money(stats.ownPaid)}</b>\n\n` +
      `🤝 <b>ТВОИ НАЧИСЛЕНИЯ ОТ НЕГО</b>\n` +
      `Всего: <b>${money(ownerTotal)}</b>\n` +
      `Ожидает выплаты: <b>${money(stats.ownerAccrued)}</b>\n` +
      `Выплачено: <b>${money(stats.ownerPaid)}</b>`,
    keyboard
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
    [
      [{ text: "📜 История начислений", callback_data: "commission_history" }],
      [{ text: "Назад", callback_data: "dashboard" }],
    ]
  );
}

// -------------------- ИСТОРИЯ НАЧИСЛЕНИЙ ПАРТНЁРА --------------------

async function showCommissionHistory(chatId, partner) {
  const [directResult, subResult] = await Promise.all([
    supabase
      .from("partner_commissions")
      .select("purchase_id, direct_commission, status, direct_partner_id")
      .eq("direct_partner_id", partner.id),

    supabase
      .from("partner_commissions")
      .select("purchase_id, subpartner_commission, status, direct_partner_id")
      .eq("subpartner_id", partner.id),
  ]);

  if (directResult.error) throw directResult.error;
  if (subResult.error) throw subResult.error;

  const entries = [
    ...(directResult.data || [])
      .filter((item) => Number(item.direct_commission || 0) > 0)
      .map((item) => ({
        purchaseId: item.purchase_id,
        amount: Number(item.direct_commission || 0),
        status: item.status,
        type: "direct",
        sellerPartnerId: item.direct_partner_id,
      })),

    ...(subResult.data || [])
      .filter((item) => Number(item.subpartner_commission || 0) > 0)
      .map((item) => ({
        purchaseId: item.purchase_id,
        amount: Number(item.subpartner_commission || 0),
        status: item.status,
        type: "sub",
        sellerPartnerId: item.direct_partner_id,
      })),
  ];

  if (!entries.length) {
    await sendMessage(
      chatId,
      `📜 <b>ИСТОРИЯ НАЧИСЛЕНИЙ</b>\n\n` +
        `Пока начислений нет. Здесь будут отображаться твои доходы от личных продаж и команды.`,
      [
        [{ text: "Назад к балансу", callback_data: "balance" }],
        [{ text: "В кабинет", callback_data: "dashboard" }],
      ]
    );
    return;
  }

  const purchaseIds = [
    ...new Set(entries.map((item) => item.purchaseId).filter(Boolean)),
  ];

  const sellerPartnerIds = [
    ...new Set(
      entries
        .filter((item) => item.type === "sub")
        .map((item) => item.sellerPartnerId)
        .filter(Boolean)
    ),
  ];

  const [purchasesResult, partnersResult] = await Promise.all([
    supabase
      .from("purchases")
      .select("id, course_id, amount, created_at, status, is_test")
      .in("id", purchaseIds),

    sellerPartnerIds.length
      ? supabase
          .from("partners")
          .select("id, user_id")
          .in("id", sellerPartnerIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (purchasesResult.error) throw purchasesResult.error;
  if (partnersResult.error) throw partnersResult.error;

  const purchases = (purchasesResult.data || []).filter(
    (purchase) =>
      purchase.status === "paid" && purchase.is_test === false
  );

  const validPurchaseIds = new Set(
    purchases.map((purchase) => String(purchase.id))
  );

  const visibleEntries = entries
    .filter((item) => validPurchaseIds.has(String(item.purchaseId)))
    .sort((a, b) => {
      const purchaseA = purchases.find(
        (item) => String(item.id) === String(a.purchaseId)
      );
      const purchaseB = purchases.find(
        (item) => String(item.id) === String(b.purchaseId)
      );

      return (
        new Date(purchaseB?.created_at || 0).getTime() -
        new Date(purchaseA?.created_at || 0).getTime()
      );
    })
    .slice(0, 10);

  if (!visibleEntries.length) {
    await sendMessage(
      chatId,
      `📜 <b>ИСТОРИЯ НАЧИСЛЕНИЙ</b>\n\n` +
        `Подходящих реальных оплаченных продаж пока нет.`,
      [
        [{ text: "Назад к балансу", callback_data: "balance" }],
        [{ text: "В кабинет", callback_data: "dashboard" }],
      ]
    );
    return;
  }

  const courseIds = [
    ...new Set(
      purchases
        .filter((purchase) =>
          visibleEntries.some(
            (entry) => String(entry.purchaseId) === String(purchase.id)
          )
        )
        .map((purchase) => purchase.course_id)
        .filter(Boolean)
    ),
  ];

  const { data: courses, error: coursesError } = courseIds.length
    ? await supabase
        .from("courses")
        .select("id, title")
        .in("id", courseIds)
    : { data: [], error: null };

  if (coursesError) throw coursesError;

  const sellerUserIds = [
    ...new Set((partnersResult.data || []).map((item) => item.user_id)),
  ];

  const { data: sellerUsers, error: sellerUsersError } = sellerUserIds.length
    ? await supabase
        .from("users")
        .select("id, first_name, username")
        .in("id", sellerUserIds)
    : { data: [], error: null };

  if (sellerUsersError) throw sellerUsersError;

  const lines = visibleEntries.map((entry) => {
    const purchase = purchases.find(
      (item) => String(item.id) === String(entry.purchaseId)
    );

    const course = (courses || []).find(
      (item) => item.id === purchase?.course_id
    );

    let source = "Личная продажа";

    if (entry.type === "sub") {
      const sellerPartner = (partnersResult.data || []).find(
        (item) => item.id === entry.sellerPartnerId
      );

      const sellerUser = (sellerUsers || []).find(
        (item) => item.id === sellerPartner?.user_id
      );

      source = `Партнёр команды: ${escapeHtml(getPersonName(sellerUser))}`;
    }

    return (
      `📦 <b>Заказ #${escapeHtml(entry.purchaseId)}</b>\n` +
      `Источник: ${source}\n` +
      `Курс: ${escapeHtml(course?.title || "Не найден")}\n` +
      `Стоимость покупки: <b>${money(purchase?.amount)}</b>\n` +
      `Твоё начисление: <b>${money(entry.amount)}</b>\n` +
      `Статус: ${commissionStatusName(entry.status)}\n` +
      `Дата: ${escapeHtml(formatDate(purchase?.created_at))}`
    );
  });

  await sendMessage(
    chatId,
    `📜 <b>ИСТОРИЯ НАЧИСЛЕНИЙ</b>\n\n` +
      `Показаны последние ${visibleEntries.length} начислений.\n\n` +
      lines.join("\n\n"),
    [
      [{ text: "Назад к балансу", callback_data: "balance" }],
      [{ text: "В кабинет", callback_data: "dashboard" }],
    ]
  );
}

// -------------------- ДАННЫЕ ДЛЯ АНАЛИТИКИ --------------------

async function getRealPaidPurchases() {
  const { data, error } = await supabase
    .from("purchases")
    .select("id, user_id, course_id, amount, status, created_at, direct_partner_id, subpartner_id")
    .eq("status", "paid")
    .eq("is_test", false)
    .order("created_at", { ascending: false });

  if (error) throw error;

  return data || [];
}

async function getRealCommissions(purchases) {
  if (!purchases.length) return [];

  const purchaseIds = purchases.map((item) => item.id);

  const { data, error } = await supabase
    .from("partner_commissions")
    .select("*")
    .in("purchase_id", purchaseIds);

  if (error) throw error;

  return data || [];
}

async function getPartnerDirectory() {
  const { data: partners, error } = await supabase
    .from("partners")
    .select("id, user_id, referrer_partner_id, created_at, is_active")
    .order("created_at", { ascending: true });

  if (error) throw error;

  if (!partners?.length) return [];

  const userIds = partners.map((p) => p.user_id);

  const { data: users, error: usersError } = await supabase
    .from("users")
    .select("id, telegram_id, first_name, username")
    .in("id", userIds);

  if (usersError) throw usersError;

  return partners
    .filter((partner) => {
      const user = (users || []).find((u) => u.id === partner.user_id);
      return String(user?.telegram_id) !== ADMIN_ID;
    })
    .map((partner) => ({
      ...partner,
      user: (users || []).find((u) => u.id === partner.user_id) || null,
    }));
}

function calculatePartnerStats(partner, purchases, commissions) {
  const directPurchases = purchases.filter(
    (p) => p.direct_partner_id === partner.id
  );

  const subPurchases = purchases.filter(
    (p) => p.subpartner_id === partner.id
  );

  const directCommissionRows = commissions.filter(
    (c) => c.direct_partner_id === partner.id
  );

  const subCommissionRows = commissions.filter(
    (c) => c.subpartner_id === partner.id
  );

  const directAccrued = directCommissionRows
    .filter((c) => c.status === "accrued")
    .reduce((sum, c) => sum + Number(c.direct_commission || 0), 0);

  const directPaid = directCommissionRows
    .filter((c) => c.status === "paid")
    .reduce((sum, c) => sum + Number(c.direct_commission || 0), 0);

  const subAccrued = subCommissionRows
    .filter((c) => c.status === "accrued")
    .reduce((sum, c) => sum + Number(c.subpartner_commission || 0), 0);

  const subPaid = subCommissionRows
    .filter((c) => c.status === "paid")
    .reduce((sum, c) => sum + Number(c.subpartner_commission || 0), 0);

  const directTotal = directAccrued + directPaid;
  const subTotal = subAccrued + subPaid;

  const directRevenue = directPurchases.reduce(
    (sum, p) => sum + Number(p.amount || 0),
    0
  );

  const level = getCommissionLevel(directPurchases.length);

  return {
    directPurchases,
    subPurchases,
    directSales: directPurchases.length,
    subSales: subPurchases.length,
    directRevenue,
    directAccrued,
    directPaid,
    subAccrued,
    subPaid,
    directTotal,
    subTotal,
    totalAccrued: directAccrued + subAccrued,
    totalPaid: directPaid + subPaid,
    totalCommission: directTotal + subTotal,
    level,
  };
}

// -------------------- АДМИН-АНАЛИТИКА --------------------

async function showAdminStats(chatId) {
  const [purchases, partners] = await Promise.all([
    getRealPaidPurchases(),
    getPartnerDirectory(),
  ]);

  const realCommissions = await getRealCommissions(purchases);

  const turnover = purchases.reduce(
    (sum, p) => sum + Number(p.amount || 0),
    0
  );

  const profit = purchases.reduce(
    (sum, p) => sum + Number(p.amount || 0) * 0.9,
    0
  );

  const accrued = realCommissions
    .filter((c) => c.status === "accrued")
    .reduce(
      (sum, c) =>
        sum +
        Number(c.direct_commission || 0) +
        Number(c.subpartner_commission || 0),
      0
    );

  const paid = realCommissions
    .filter((c) => c.status === "paid")
    .reduce(
      (sum, c) =>
        sum +
        Number(c.direct_commission || 0) +
        Number(c.subpartner_commission || 0),
      0
    );

  const activePartners = partners.filter((p) => p.is_active).length;

  await sendMessage(
    chatId,
    `📊 <b>ОБЩАЯ СТАТИСТИКА SPEKTOR</b>\n\n` +
      `👥 Зарегистрировано партнёров: <b>${partners.length}</b>\n` +
      `🟢 Активных партнёров: <b>${activePartners}</b>\n\n` +
      `🛒 Реальных оплаченных продаж: <b>${purchases.length}</b>\n` +
      `💵 Оборот: <b>${money(turnover)}</b>\n` +
      `📈 Прибыль SPEKTOR (90%): <b>${money(profit)}</b>\n\n` +
      `🤝 Начислено партнёрам: <b>${money(accrued + paid)}</b>\n` +
      `⏳ Ожидает выплаты: <b>${money(accrued)}</b>\n` +
      `✅ Уже выплачено: <b>${money(paid)}</b>\n\n` +
      `<i>Тестовые покупки исключены из статистики.</i>`,
    [
      [{ text: "👥 Список партнёров", callback_data: "admin_partners" }],
      [{ text: "Назад в админ-панель", callback_data: "admin_menu" }],
    ]
  );
}

async function showAdminPartners(chatId) {
  const [partners, purchases] = await Promise.all([
    getPartnerDirectory(),
    getRealPaidPurchases(),
  ]);

  const realCommissions = await getRealCommissions(purchases);

  if (!partners.length) {
    await sendMessage(
      chatId,
      "Партнёров пока нет.",
      [[{ text: "Назад", callback_data: "admin_menu" }]]
    );
    return;
  }

  const sorted = partners
    .map((partner) => ({
      partner,
      stats: calculatePartnerStats(partner, purchases, realCommissions),
    }))
    .sort((a, b) => b.stats.directSales - a.stats.directSales);

  const buttons = sorted.slice(0, 40).map(({ partner, stats }) => {
    const name = getPersonName(partner.user);
    const status = partner.is_active ? "" : " ⛔";

    return [{
      text: `${name} · ${stats.directSales} продаж · ${stats.level.label}${status}`.slice(0, 60),
      callback_data: `admin_partner_${partner.id}`,
    }];
  });

  await sendMessage(
    chatId,
    `👥 <b>ПАРТНЁРЫ SPEKTOR</b>\n\n` +
      `Всего партнёров: <b>${partners.length}</b>\n` +
      `Показаны первые ${Math.min(sorted.length, 40)} по количеству продаж\n\n` +
      `Выбери партнёра для подробной статистики:`,
    [
      ...buttons,
      [{ text: "📊 Общая статистика", callback_data: "admin_stats" }],
      [{ text: "Назад в админ-панель", callback_data: "admin_menu" }],
    ]
  );
}

async function showAdminPartner(chatId, partnerId) {
  const [partners, purchases] = await Promise.all([
    getPartnerDirectory(),
    getRealPaidPurchases(),
  ]);

  const partner = partners.find((p) => p.id === partnerId);

  if (!partner) {
    await sendMessage(chatId, "Партнёр не найден.");
    return;
  }

  const commissions = await getRealCommissions(purchases);
  const stats = calculatePartnerStats(partner, purchases, commissions);

  const { count: teamCount, error: teamError } = await supabase
    .from("partners")
    .select("id", { count: "exact", head: true })
    .eq("referrer_partner_id", partner.id);

  if (teamError) throw teamError;

  const lines = [
    `👤 <b>${escapeHtml(getPersonName(partner.user))}</b>`,
    `ID партнёра: <code>${partner.id}</code>`,
    `Статус: <b>${partner.is_active ? "Активен" : "Отключён"}</b>`,
    "",
    `📊 <b>ПРОДАЖИ</b>`,
    `Прямых продаж: <b>${stats.directSales}</b>`,
    `Продаж команды (субпартнёрских): <b>${stats.subSales}</b>`,
    `Оборот прямых продаж: <b>${money(stats.directRevenue)}</b>`,
    `Приглашённых партнёров: <b>${teamCount || 0}</b>`,
    "",
    `📈 <b>КОМИССИЯ</b>`,
    `Текущая ставка: <b>${stats.level.label}</b>`,
    getProgressText(stats.directSales, stats.level),
    "",
    `💵 <b>НАЧИСЛЕНИЯ</b>`,
    `Прямые продажи: <b>${money(stats.directTotal)}</b>`,
    `Субпартнёры: <b>${money(stats.subTotal)}</b>`,
    `Всего начислено: <b>${money(stats.totalCommission)}</b>`,
    `Ожидает выплаты: <b>${money(stats.totalAccrued)}</b>`,
    `Выплачено: <b>${money(stats.totalPaid)}</b>`,
    "",
    `📅 Регистрация: ${escapeHtml(formatDate(partner.created_at))}`,
  ];

  await sendMessage(
    chatId,
    lines.join("\n"),
    [
      [{ text: "📜 История продаж", callback_data: `admin_history_${partner.id}` }],
      [{ text: "👥 К списку партнёров", callback_data: "admin_partners" }],
      [{ text: "Назад в админ-панель", callback_data: "admin_menu" }],
    ]
  );
}

async function showAdminPartnerHistory(chatId, partnerId) {
  const [partners, purchases] = await Promise.all([
    getPartnerDirectory(),
    getRealPaidPurchases(),
  ]);

  const partner = partners.find((p) => p.id === partnerId);

  if (!partner) {
    await sendMessage(chatId, "Партнёр не найден.");
    return;
  }

  const directPurchases = purchases
    .filter((p) => p.direct_partner_id === partnerId)
    .slice(0, 10);

  if (!directPurchases.length) {
    await sendMessage(
      chatId,
      `📜 <b>ИСТОРИЯ ПРОДАЖ</b>\n\nУ партнёра пока нет реальных оплаченных прямых продаж`,
      [[{ text: "Назад к партнёру", callback_data: `admin_partner_${partnerId}` }]]
    );
    return;
  }

  const commissions = await getRealCommissions(directPurchases);
  const courseIds = [...new Set(directPurchases.map((p) => p.course_id))];

  const { data: courses, error } = await supabase
    .from("courses")
    .select("id, title")
    .in("id", courseIds);

  if (error) throw error;

  const lines = directPurchases.map((purchase) => {
    const course = (courses || []).find((c) => c.id === purchase.course_id);
    const commission = commissions.find(
      (c) => c.purchase_id === purchase.id
    );

    return (
      `📦 <b>Заказ #${purchase.id}</b>\n` +
      `Курс: ${escapeHtml(course?.title || "Не найден")}\n` +
      `Сумма: <b>${money(purchase.amount)}</b>\n` +
      `Комиссия: <b>${money(commission?.direct_commission || 0)}</b>\n` +
      `Дата: ${escapeHtml(formatDate(purchase.created_at))}`
    );
  });

  await sendMessage(
    chatId,
    `📜 <b>ИСТОРИЯ ПРОДАЖ</b>\n` +
      `${escapeHtml(getPersonName(partner.user))}\n\n` +
      lines.join("\n\n"),
    [[{ text: "Назад к партнёру", callback_data: `admin_partner_${partnerId}` }]]
  );
}

// -------------------- АДМИН-ПАНЕЛЬ --------------------

async function showAdminMenu(chatId) {
  await sendMessage(
    chatId,
    `🛠 <b>АДМИНИСТРАТОР SPEKTOR</b>\n\n` +
      `Управление магазином и партнёрской системой`,
    [
      [{ text: "📊 Общая статистика", callback_data: "admin_stats" }],
      [{ text: "👥 Статистика партнёров", callback_data: "admin_partners" }],
      [{ text: "📦 Все заказы", callback_data: "admin_orders_all" }],
      [
        { text: "🕒 Ожидают оплаты", callback_data: "admin_orders_pending" },
        { text: "✅ Оплаченные", callback_data: "admin_orders_paid" },
      ],
      [{ text: "❌ Отменённые", callback_data: "admin_orders_cancelled" }],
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

async function showAdminOrders(chatId, status = "all") {
  let query = supabase
    .from("purchases")
    .select("id, user_id, course_id, amount, status, created_at, direct_partner_id, subpartner_id, is_test")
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
      `📦 <b>${titles[status]}</b>\n\nЗаказов в этой категории пока нет`,
      [[{ text: "Назад в админ-панель", callback_data: "admin_menu" }]]
    );
    return;
  }

  const people = await getOrderPeople(orders);

  const buttons = orders.map((order) => {
    const course = people.courses.find((c) => c.id === order.course_id);
    const testLabel = order.is_test ? " [ТЕСТ]" : "";
    const label =
      `#${order.id}${testLabel} · ${course?.title || "Курс"} · ${money(order.amount)}`;

    return [{
      text: label.slice(0, 60),
      callback_data: `admin_order_${order.id}`,
    }];
  });

  await sendMessage(
    chatId,
    `📦 <b>${titles[status]}</b>\n\n` +
      `Показаны последние ${orders.length} заказов\n` +
      `Тестовые заказы помечены отдельно\n` +
      `Нажми на заказ, чтобы открыть подробности`,
    [
      ...buttons,
      [{ text: "Назад в админ-панель", callback_data: "admin_menu" }],
    ]
  );
}

async function showAdminOrder(chatId, orderId) {
  const { data: order, error } = await supabase
    .from("purchases")
    .select("id, user_id, course_id, amount, status, created_at, direct_partner_id, subpartner_id, is_test")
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

  const buyerName = getPersonName(buyer);
  const sellerName = getPersonName(sellerUser);
  const inviterName = getPersonName(inviterUser);

  await sendMessage(
    chatId,
    `📄 <b>ЗАКАЗ #${order.id}</b>\n\n` +
      `${order.is_test ? "🧪 <b>ТЕСТОВЫЙ ЗАКАЗ</b>\n" : ""}` +
      `📚 Курс: <b>${escapeHtml(course?.title || "Не найден")}</b>\n` +
      `💵 Сумма: <b>${money(order.amount)}</b>\n` +
      `📌 Статус: <b>${escapeHtml(statusName(order.status))}</b>\n` +
      `📅 Дата: <b>${escapeHtml(formatDate(order.created_at))}</b>\n\n` +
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

  await showWelcome(chatId, true);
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

  // Проверяем, ожидает ли партнёр адрес кошелька.
  const { data: user, error: userError } = await supabase
    .from("users")
    .select("id")
    .eq("telegram_id", message.from.id)
    .maybeSingle();

  if (userError) throw userError;

  if (user) {
    const partner = await getPartner(user.id);

    if (
      partner &&
      partner.is_active &&
      partner.payout_wallet_pending_network
    ) {
      const handled = await handleWalletAddress(message, partner);

      if (handled) return;
    }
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

  // Все административные функции доступны только владельцу.
  if (String(telegramId) === ADMIN_ID) {
    if (action === "admin_menu") {
      await showAdminMenu(chatId);
      return;
    }

    if (action === "admin_stats") {
      await showAdminStats(chatId);
      return;
    }

    if (action === "admin_partners") {
      await showAdminPartners(chatId);
      return;
    }

    if (action.startsWith("admin_history_")) {
      const partnerId = Number(action.replace("admin_history_", ""));

      if (Number.isInteger(partnerId) && partnerId > 0) {
        await showAdminPartnerHistory(chatId, partnerId);
      }

      return;
    }

    if (action.startsWith("admin_partner_")) {
      const partnerId = Number(action.replace("admin_partner_", ""));

      if (Number.isInteger(partnerId) && partnerId > 0) {
        await showAdminPartner(chatId, partnerId);
      }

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

  if (action === "terms_dashboard") {
    await showTerms(chatId, "dashboard");
    return;
  }

  if (action === "terms_welcome") {
    await showTerms(chatId, "welcome_new");
    return;
  }

  // Совместимость со старыми кнопками условий.
  if (action === "terms") {
    await showTerms(chatId, "welcome_new");
    return;
  }

  // Возврат к новому приветствию с фотографией.
  if (action === "welcome_new") {
    await showWelcome(chatId, true);
    return;
  }

  // Старое действие оставлено для совместимости со старыми кнопками.
  if (action === "welcome") {
    await showWelcome(chatId, false);
    return;
  }

  // Раздел кошелька.
  if (action === "wallet") {
    await showWallet(chatId, partner);
    return;
  }

  if (action === "wallet_set") {
    await showWalletNetworks(chatId);
    return;
  }

  if (action === "wallet_network_trc20") {
    await startWalletAddressInput(chatId, partner, "TRC20");
    return;
  }

  if (action === "wallet_network_ton") {
    await startWalletAddressInput(chatId, partner, "TON");
    return;
  }

  if (action === "wallet_cancel") {
    await cancelWalletSetup(chatId, partner);
    return;
  }

  if (action === "team") {
    await showTeam(chatId, partner);
    return;
  }

  if (action.startsWith("team_back_")) {
    const parentId = Number(action.replace("team_back_", ""));

    if (!Number.isInteger(parentId) || parentId <= 0) {
      await showTeam(chatId, partner);
      return;
    }

    if (parentId === partner.id) {
      await showTeam(chatId, partner);
      return;
    }

    const { data: parent, error: parentError } = await supabase
      .from("partners")
      .select("id, user_id, referrer_partner_id, is_active")
      .eq("id", parentId)
      .eq("referrer_partner_id", partner.id)
      .maybeSingle();

    if (parentError) throw parentError;

    if (!parent || !parent.is_active) {
      await sendMessage(chatId, "Партнёр не найден в твоей команде.");
      return;
    }

    await showTeam(chatId, parent, partner.id);
    return;
  }

  if (action.startsWith("team_children_")) {
    const memberId = Number(action.replace("team_children_", ""));

    if (!Number.isInteger(memberId) || memberId <= 0) {
      await sendMessage(chatId, "Некорректный партнёр.");
      return;
    }

    const { data: member, error: memberError } = await supabase
      .from("partners")
      .select("id, user_id, referrer_partner_id, is_active")
      .eq("id", memberId)
      .eq("referrer_partner_id", partner.id)
      .maybeSingle();

    if (memberError) throw memberError;

    if (!member || !member.is_active) {
      await sendMessage(chatId, "Нет доступа к этой команде.");
      return;
    }

    await showTeam(chatId, member, partner.id);
    return;
  }

  if (action.startsWith("team_member_")) {
    const ids = action.replace("team_member_", "").split("_");
    const parentId = Number(ids[0]);
    const memberId = Number(ids[1]);

    if (
      !Number.isInteger(parentId) ||
      !Number.isInteger(memberId) ||
      parentId <= 0 ||
      memberId <= 0
    ) {
      await sendMessage(chatId, "Некорректные данные партнёра.");
      return;
    }

    let parentPartner = null;

    if (parentId === partner.id) {
      parentPartner = partner;
    } else {
      const { data: parent, error: parentError } = await supabase
        .from("partners")
        .select("id, user_id, referrer_partner_id, is_active")
        .eq("id", parentId)
        .eq("referrer_partner_id", partner.id)
        .maybeSingle();

      if (parentError) throw parentError;

      if (!parent || !parent.is_active) {
        await sendMessage(chatId, "Нет доступа к этой карточке.");
        return;
      }

      parentPartner = parent;
    }

    const { data: member, error: memberError } = await supabase
      .from("partners")
      .select("id, user_id, referrer_partner_id, is_active, created_at")
      .eq("id", memberId)
      .eq("referrer_partner_id", parentPartner.id)
      .maybeSingle();

    if (memberError) throw memberError;

    if (!member || !member.is_active) {
      await sendMessage(chatId, "Партнёр не найден в этой команде.");
      return;
    }

    await showTeamMember(
      chatId,
      partner,
      parentPartner,
      member
    );
    return;
  }

  switch (action) {
    case "dashboard":
      await showDashboard(chatId, partner);
      break;

    case "links":
      await showLinks(chatId, partner);
      break;

    case "balance":
      await showBalance(chatId, partner);
      break;

    case "commission_history":
      await showCommissionHistory(chatId, partner);
      break;
  }
}

// -------------------- WEBHOOK --------------------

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
