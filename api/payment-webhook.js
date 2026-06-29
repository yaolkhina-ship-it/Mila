// api/payment-webhook.js
// Vercel Function
// Получает уведомление от ЮКассы → отправляет email со ссылкой на гайд

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const eventBody = req.body || {};

    // Проверяем что это успешная оплата
    if (eventBody.event !== 'payment.succeeded') {
      return res.status(200).json({ status: 'ignored' });
    }

    const payment = eventBody.object;

    // Проверяем подлинность платежа через ЮКасса API
    const isValid = await verifyPayment(payment.id);
    if (!isValid) {
      return res.status(400).json({ error: 'Invalid payment' });
    }

    // Получаем email покупателя
    const buyerEmail =
      payment.metadata?.email ||
      payment.receipt?.customer?.email ||
      null;

    if (!buyerEmail) {
      console.error('No email found in payment:', payment.id);
      return res.status(200).json({ status: 'no_email' });
    }

    // Отправляем письмо через Resend
    await sendGuideEmail(buyerEmail, payment.id);

    return res.status(200).json({ status: 'ok' });

  } catch (error) {
    console.error('Webhook error:', error);
    return res.status(500).json({ error: 'Internal error' });
  }
}

// Проверка платежа через ЮКасса API
async function verifyPayment(paymentId) {
  const shopId = process.env.YOOKASSA_SHOP_ID;
  const secretKey = process.env.YOOKASSA_SECRET_KEY;

  const response = await fetch(
    `https://api.yookassa.ru/v3/payments/${paymentId}`,
    {
      headers: {
        'Authorization': 'Basic ' + Buffer.from(`${shopId}:${secretKey}`).toString('base64'),
        'Content-Type': 'application/json',
      },
    }
  );

  const data = await response.json();
  return data.status === 'succeeded';
}

// Отправка письма через Brevo (Sendinblue)
async function sendGuideEmail(email, paymentId) {
  const brevoKey = process.env.BREVO_API_KEY;
  const guideUrl = process.env.GUIDE_DOWNLOAD_URL; // ссылка на Google Drive

  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': brevoKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      sender: {
        name: process.env.FROM_NAME || 'Mila Ushakova',
        email: process.env.FROM_EMAIL,
      },
      to: [{ email }],
      subject: 'Ваш гайд — система цветовых сочетаний',
      htmlContent: `
        <div style="font-family: Georgia, serif; max-width: 600px; margin: 0 auto; padding: 40px 20px; color: #2a1535;">
          <h1 style="font-size: 24px; font-weight: normal; margin-bottom: 24px;">
            Спасибо за покупку!
          </h1>
          <p style="font-size: 16px; line-height: 1.7; margin-bottom: 24px;">
            Ваш гайд готов к скачиванию. Нажмите кнопку ниже чтобы получить файл.
          </p>
          <a href="${guideUrl}"
             style="display: inline-block; background: #2a1535; color: #f2edf0;
                    padding: 14px 32px; text-decoration: none; font-size: 15px;
                    letter-spacing: 0.05em; margin-bottom: 32px;">
            Скачать гайд
          </a>
          <p style="font-size: 13px; color: #888; line-height: 1.6;">
            Если кнопка не работает, скопируйте ссылку:<br>
            <a href="${guideUrl}" style="color: #888;">${guideUrl}</a>
          </p>
          <p style="font-size: 13px; color: #aaa; margin-top: 32px;">
            Номер платежа: ${paymentId}
          </p>
        </div>
      `,
    }),
  });

  if (!response.ok) {
    const err = await response.json();
    throw new Error(`Brevo error: ${JSON.stringify(err)}`);
  }

  return response.json();
}
