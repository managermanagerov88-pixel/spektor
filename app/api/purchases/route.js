
import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";

const getSupabase = () =>
  createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SECRET_KEY
  );

const verifyTelegramUser = (initData, botToken) => {
  if (typeof initData !== "string" || !initData || !botToken) {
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
    .select("id, referred_by_partner_id")
    .eq("telegram_id", String(telegramUser.id))
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  return data;
};

const getVerifiedUser = async (request, body = null) => {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseSecret = process.env.SUPABASE_SECRET_KEY;

  if (!botToken || !supabaseUrl || !supabaseSecret) {
    return {
      error: "Server configuration error",
      status: 500
    };
  }

  const initData = body
    ? body.initData
    : new URL(request.url).searchParams.get("initData");

  const telegramUser = verifyTelegramUser(initData, botToken);

  if (!telegramUser) {
    return {
      error: "Telegram verification failed",
      status: 401
    };
  }

  const supabase = getSupabase();
  const user = await getDatabaseUser(supabase, telegramUser);

  if (!user) {
    return {
      error: "User not found",
      status: 404
    };
  }

  return { supabase, user };
};

export async function GET(request) {
  try {
    const result = await getVerifiedUser(request);

    if (result.error) {
      return Response.json(
        { error: result.error },
        { status: result.status }
      );
    }

    const { supabase, user } = result;

    const { data: purchases, error } = await supabase
      .from("purchases")
      .select(`
        id,
        amount,
        status,
        course_id,
        created_at,
        courses!purchases_course_id_fkey (
          id,
          slug,
          title,
          description
        )
      `)
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("User purchases loading error:", error);

      return Response.json(
        { error: "Could not load purchases" },
        { status: 500 }
      );
    }

    const allPurchases = (purchases || [])
      .filter((purchase) => purchase.courses)
      .map((purchase) => ({
        id: purchase.id,
        amount: purchase.amount,
        status: purchase.status,
        course_id: purchase.course_id,
        created_at: purchase.created_at,
        course: purchase.courses
      }));

    const paidCourses = allPurchases
      .filter((purchase) => purchase.status === "paid")
      .map((purchase) => ({
        purchase_id: purchase.id,
        amount: purchase.amount,
        ...purchase.course
      }));

    const pendingPurchases = allPurchases.filter(
      (purchase) => purchase.status === "pending"
    );

    return Response.json(
      {
        success: true,
        courses: paidCourses,
        purchases: pendingPurchases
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
    const body = await request.json();
    const { courseSlug } = body;

    if (typeof courseSlug !== "string" || !courseSlug.trim()) {
      return Response.json(
        { error: "Invalid course" },
        { status: 400 }
      );
    }

    const result = await getVerifiedUser(request, body);

    if (result.error) {
      return Response.json(
        { error: result.error },
        { status: result.status }
      );
    }

    const { supabase, user } = result;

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
        .order("created_at", { ascending: false })
        .limit(1)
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

    // Получаем партнёра, по чьей ссылке пришёл пользователь
    let directPartnerId = null;
    let subpartnerId = null;

    if (user.referred_by_partner_id) {
      const { data: directPartner, error: partnerError } =
        await supabase
          .from("partners")
          .select("id, referrer_partner_id, is_active")
          .eq("id", user.referred_by_partner_id)
          .maybeSingle();

      if (partnerError) {
        console.error("Partner lookup error:", partnerError);

        return Response.json(
          { error: "Could not verify referral partner" },
          { status: 500 }
        );
      }

      if (!directPartner || !directPartner.is_active) {
        return Response.json(
          { error: "Referral partner is not active or not found" },
          { status: 409 }
        );
      }

      directPartnerId = directPartner.id;
      subpartnerId = directPartner.referrer_partner_id || null;
    }

    // Создаём покупку вместе с партнёрской атрибуцией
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
      .select(`
        id,
        amount,
        status,
        direct_partner_id,
        subpartner_id
      `)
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
