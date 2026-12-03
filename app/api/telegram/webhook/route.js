
async function confirmPurchase(purchaseId) {
  const id = Number(purchaseId);

  if (!Number.isSafeInteger(id) || id <= 0) {
    return "❌ Некорректный номер покупки.";
  }

  const { data: purchase, error: purchaseError } = await supabase
    .from("purchases")
    .select("id, user_id, course_id, amount, status")
    .eq("id", id)
    .maybeSingle();

  if (purchaseError) {
    console.error("Purchase lookup error:", purchaseError);
    return "❌ Ошибка при поиске покупки.";
  }

  if (!purchase) {
    return "❌ Покупка не найдена.";
  }

  const { data: user, error: userError } = await supabase
    .from("users")
    .select("telegram_id, first_name")
    .eq("id", purchase.user_id)
    .maybeSingle();

  if (userError) {
    console.error("User lookup error:", userError);
    return "❌ Ошибка при получении данных покупателя.";
  }

  const { data: course, error: courseError } = await supabase
    .from("courses")
    .select("title, slug")
    .eq("id", purchase.course_id)
    .maybeSingle();

  if (courseError) {
    console.error("Course lookup error:", courseError);
    return "❌ Ошибка при получении данных курса.";
  }

  const { data: result, error: rpcError } = await supabase.rpc(
    "confirm_purchase_with_commissions",
    {
      p_purchase_id: id
    }
  );

  if (rpcError) {
    console.error("Commission RPC error:", rpcError);
    return "❌ Не удалось подтвердить оплату и начислить комиссии. Покупка не должна быть выдана автоматически. Проверьте ошибку в логах Render.";
  }

  if (result?.result === "not_found") {
    return "❌ Покупка не найдена.";
  }

  if (result?.result === "already_paid") {
    return "⚠️ Эта покупка уже отмечена как оплаченная.";
  }

  if (result?.result === "invalid_status") {
    return `❌ Нельзя подтвердить покупку. Текущий статус: ${result.status}`;
  }

  if (
    result?.result !== "paid_without_partner" &&
    result?.result !== "paid_with_commissions"
  ) {
    console.error("Unexpected commission result:", result);
    return "❌ Получен неизвестный результат подтверждения оплаты.";
  }

  if (user?.telegram_id) {
    await approvePendingJoinRequests(user.telegram_id, course?.slug);
  }

  let message =
    `✅ ПОКУПКА №${id} ПОДТВЕРЖДЕНА\n\n` +
    `Курс: ${course?.title || course?.slug || "Неизвестный курс"}\n` +
    `Сумма: ${purchase.amount}\n`;

  if (result.result === "paid_without_partner") {
    message +=
      "\nПартнёрских начислений нет: покупка оформлена без реферального партнёра.";
  } else {
    message +=
      `\nПрибыль SPEKTOR (90%): ${result.profit}$` +
      `\n\nПРЯМОЙ ПАРТНЁР` +
      `\nСтавка: ${result.direct_rate}%` +
      `\nНачисление: ${result.direct_commission}$` +
      `\n\nСУБПАРТНЁР` +
      `\nНачисление: ${result.subpartner_commission}$`;
  }

  if (user?.telegram_id) {
    message += `\n\nTelegram ID покупателя: ${user.telegram_id}`;
  }

  return message;
}
