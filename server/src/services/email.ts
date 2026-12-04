export async function sendVerificationEmail(params: {
  to: string;
  fullName: string;
  code: string;
  purpose: 'login_2fa' | 'password_reset';
  expiresMinutes: number;
}): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM || 'VRT Services Bookkeeping <no-reply@datalazo.net>';

  const isReset = params.purpose === 'password_reset';
  const subject = isReset
    ? `Your VRT Services Bookkeeping password reset code: ${params.code}`
    : `Your VRT Services Bookkeeping login verification code: ${params.code}`;

  const heading = isReset ? 'Password Reset Request' : 'Two-Factor Login Verification';
  const intro = isReset
    ? 'We received a request to reset your VRT Services Bookkeeping password. Use the 6-digit code below to set a new password:'
    : 'Enter the 6-digit verification code below to complete your sign-in to VRT Services Bookkeeping:';

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; color: #1e293b;">
      <div style="margin-bottom: 20px;">
        <span style="display: inline-block; background: #2563eb; color: #ffffff; font-weight: 700; padding: 6px 10px; border-radius: 8px; font-size: 13px;">VRT</span>
        <span style="margin-left: 8px; font-weight: 600; font-size: 16px; color: #0f172a;">VRT Services Bookkeeping</span>
      </div>
      <h2 style="margin: 0 0 12px; font-size: 18px; color: #0f172a;">${heading}</h2>
      <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.5; color: #475569;">
        Hi ${params.fullName || 'there'},<br/><br/>${intro}
      </p>
      <div style="background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 10px; padding: 18px; text-align: center; margin: 20px 0;">
        <span style="font-family: 'Courier New', monospace; font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #0f172a;">
          ${params.code}
        </span>
      </div>
      <p style="margin: 0; font-size: 12px; color: #64748b;">
        This code expires in <strong>${params.expiresMinutes} minutes</strong>. If you did not request this, you can safely ignore this email.
      </p>
    </div>
  `;

  const text = `${heading}\n\nHi ${params.fullName || 'there'},\n\n${intro}\n\nCode: ${params.code}\n\nThis code expires in ${params.expiresMinutes} minutes.`;

  if (!apiKey) {
    console.log(`[DEV EMAIL - RESEND_API_KEY not set] To: ${params.to} | Subject: ${subject} | Code: ${params.code}`);
    return;
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [params.to],
      subject,
      html,
      text,
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    console.error('Resend API error:', res.status, body);
    throw new Error(`Failed to send verification email (${res.status}). Check RESEND_API_KEY and RESEND_FROM.`);
  }
}

export async function sendReportEmail(params: {
  to: string[];
  subject: string;
  html: string;
  text: string;
  attachments?: Array<{ filename: string; content: Buffer | string }>;
}): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM || 'VRT Services Bookkeeping <no-reply@datalazo.net>';

  if (!apiKey) {
    console.log(
      `[DEV REPORT EMAIL - RESEND_API_KEY not set] To: ${params.to.join(', ')} | Subject: ${params.subject} | Attachments: ${(params.attachments || []).map((a) => a.filename).join(', ')}`
    );
    return;
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: params.to,
      subject: params.subject,
      html: params.html,
      text: params.text,
      attachments: (params.attachments || []).map((a) => ({
        filename: a.filename,
        content: Buffer.isBuffer(a.content)
          ? a.content.toString('base64')
          : Buffer.from(a.content, 'utf8').toString('base64'),
      })),
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    console.error('Resend report email error:', res.status, body);
    throw new Error(`Resend error (${res.status}): ${body || 'Failed to send report email'}`);
  }
}

