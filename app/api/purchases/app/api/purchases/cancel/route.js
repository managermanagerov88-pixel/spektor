
import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";

function verifyTelegramUser(initData, botToken) {
  if (!initData || !botToken) return null;

  const params = new URLSearchParams(initData);
  const hash = params.get("hash");

  if (!hash) return null;

  const authDate = Number(params.get("auth_date"));

  if (!authDate) return null;

  // Не принимаем устаревшие данные авторизации
  const now = Math.floor(Date.now() / 1000);

  if (now - authDate > 86400 || authDate > now + 60) {
    return null;
  }

  const dataCheckString = [...params.entries()]
    .filter(([key]) => key !== "hash")
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const secretKey = crypto
    .createHmac("sha256", "WebAppData")
    .update(botToken)
    .digest();

  const calculatedHash = crypto
    .createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");

  const received = Buffer.from(hash, "hex");
  const calculated = Buffer.from(calculatedHash, "hex");

  if (
    received.length !== calculated.length ||
    !crypto.timingSafeEqual(received, calculated)
  ) {
    return null;
  }

  try {
    const userData = params.get("user");

    if (!userData) return null;

    return JSON.parse(userData);
  } catch {
    return null;
  }
}

export async function POST(request) {
  try {
    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseSecret = process.env.SUPABASE_SECRET_KEY;

    if (!botToken || !supabaseUrl || !supabaseSecret) {
      return Response.json(
        { error: "Server configuration error" },
        { status: 500 }
      );
    }

    const body = await request.json();

    const { initData, purchaseId } = body;

    if (!initData || !purchaseId) {
      return Response.json(
        { error: "Missing initData or purchaseId" },
        { status: 400 }
      );
    }

    const telegramUser = verifyTelegramUser(initData, botToken);

    if (!telegramUser?.id) {
      return Response.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const supabase = createClient(
      supabaseUrl,
      supabaseSecret
    );

    // Находим пользователя по Telegram ID
    const { data: user, error: userError } = await supabase
      .from("users")
      .select("id")
      .eq("telegram_id", telegramUser.id)
      .maybeSingle();

    if (userError || !user) {
      return Response.json(
        { error: "User not found" },
        { status: 404 }
      );
    }

    // Отменяем только собственную неоплаченную заявку
    const { data: purchase, error: purchaseError } = await supabase
      .from("purchases")
      .update({ status: "cancelled" })
      .eq("id", purchaseId)
      .eq("user_id", user.id)
      .eq("status", "pending")
      .select("id, status")
      .maybeSingle();

    if (purchaseError) {
      console.error("Cancel purchase error:", purchaseError);

      return Response.json(
        { error: "Failed to cancel purchase" },
        { status: 500 }
      );
    }

    if (!purchase) {
      return Response.json(
        {
          error: "Purchase cannot be cancelled",
          message: "Заявка не найдена, уже отменена или оплачена."
        },
        { status: 409 }
      );
    }

    return Response.json({
      success: true,
      message: "Заявка отменена",
      purchase
    });
  } catch (error) {
    console.error("Cancel API error:", error);

    return Response.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
