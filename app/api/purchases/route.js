
import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";

const getSupabase = () =>
  createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SECRET_KEY
  );

const verifyTelegramUser = (initData, botToken) => {
  if (typeof initData !== "string" || !initData) {
    return null;
  }

  const params = new URLSearchParams(initData);
  const receivedHash = params.get("hash");

  if (!receivedHash || !/^[a-f0-9]{64}$/i.test(receivedHash)) {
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

  const receivedBuffer = Buffer.from(receivedHash, "hex");
  const calculatedBuffer = Buffer.from(calculatedHash, "hex");

  if (
    receivedBuffer.length !== calculatedBuffer.length ||
    !crypto.timingSafeEqual(receivedBuffer, calculatedBuffer)
  ) {
    return null;
  }

  const authDate = Number(params.get("auth_date"));
  const now = Math.floor(Date.now() / 1000);

  if (
    !Number.isFinite(authDate) ||
    authDate > now + 60 ||
    now - authDate > 86400
  ) {
    return null;
  }

  try {
    const userData = params.get("user");

    if (!userData) return null;

    const user = JSON.parse(userData);

    if (!user.id) return null;

    return user;
  } catch {
    return null;
  }
};

const getDatabaseUser = async (supabase, telegramUser) => {
  const { data, error } = await supabase
    .from("users")
    .select("id")
    .eq("telegram_id", String(telegramUser.id))
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  return data;
};

export async function GET(request) {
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

    const initData = new URL(request.url).searchParams.get("initData");
    const telegramUser = verifyTelegramUser(initData, botToken);

    if (!telegramUser) {
      return Response.json(
        { error: "Telegram verification failed" },
        { status: 401 }
      );
    }

    const supabase = createClient(supabaseUrl, supabaseSecret);
    const user = await getDatabaseUser(supabase, telegramUser);

    if (!user) {
      return Response.json(
        { error: "User not found" },
        { status: 404 }
      );
    }

    const { data: purchases, error } = await supabase
      .from("purchases")
      .select(`
        id,
        amount,
        status,
        course_id,
        courses!purchases_course_id_fkey (
          id,
          slug,
          title,
          subtitle,
          description
        )
      `)
      .eq("user_id", user.id)
      .eq("status", "paid");

    if (error) {
      console.error("User courses loading error:", error);

      return Response.json(
        { error: "Could not load purchased courses" },
        { status: 500 }
      );
    }

    return Response.json(
      {
        success: true,
        courses: (purchases || [])
          .filter((purchase) => purchase.courses)
          .map((purchase) => ({
            purchase_id: purchase.id,
            amount: purchase.amount,
            ...purchase.courses
          }))
      },
      {
        headers: {
          "Cache-Control": "no-store"
        }
      }
    );
  } catch (error) {
    console.error("Purchases GET error:", error);

    return Response.json(
      { error: "Internal server error" },
      { status: 500 }
    );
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
    const { initData, courseSlug } = body;

    if (typeof courseSlug !== "string" || !courseSlug.trim()) {
      return Response.json(
        { error: "Invalid course" },
        { status: 400 }
      );
    }

    const telegramUser = verifyTelegramUser(initData, botToken);

    if (!telegramUser) {
      return Response.json(
        { error: "Telegram verification failed" },
        { status: 401 }
      );
    }

    const supabase = createClient(supabaseUrl, supabaseSecret);
    const user = await getDatabaseUser(supabase, telegramUser);

    if (!user) {
      return Response.json(
        { error: "User not found" },
        { status: 404 }
      );
    }

    const { data: course, error: courseError } = await supabase
      .from("courses")
      .select("id, price, is_active")
      .eq("slug", courseSlug)
      .maybeSingle();

    if (courseError || !course) {
      return Response.json(
        { error: "Course not found" },
        { status: 404 }
      );
    }

    if (!course.is_active) {
      return Response.json(
        { error: "Course is not available" },
        { status: 400 }
      );
    }

    const { data: existingPurchase, error: existingError } =
      await supabase
        .from("purchases")
        .select("id, status")
        .eq("user_id", user.id)
        .eq("course_id", course.id)
        .in("status", ["pending", "paid"])
        .maybeSingle();

    if (existingError) {
      console.error("Existing purchase check error:", existingError);

      return Response.json(
        { error: "Could not check existing purchase" },
        { status: 500 }
      );
    }

    if (existingPurchase) {
      return Response.json({
        success: true,
        alreadyExists: true,
        purchase: existingPurchase
      });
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

      return Response.json(
        { error: "Could not create purchase" },
        { status: 500 }
      );
    }

    return Response.json({
      success: true,
      purchase
    });
  } catch (error) {
    console.error("Purchases POST error:", error);

    return Response.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
