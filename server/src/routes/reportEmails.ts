import { Router } from 'express';
import { pool } from '../db.js';
import {
  buildBalanceSheet,
  buildMonthlyReportHtml,
  buildProfitLoss,
  buildProfitLossDetail,
  buildTrialBalance,
  parseGroupBy,
} from '../services/reportBuilder.js';
import {
  generateBalanceSheetPdf,
  generateProfitLossDetailPdf,
  generateProfitLossPdf,
  generateTrialBalancePdf,
} from '../services/pdfReports.js';
import { sendReportEmail } from '../services/email.js';
import { logAudit } from '../services/audit.js';

const router = Router();

function monthBoundsFromDate(isoDate: string): { start: string; end: string } {
  const m = isoDate.match(/^(\d{4})-(\d{2})-\d{2}$/);
  if (!m) return { start: '', end: '' };
  const year = Number(m[1]);
  const month = Number(m[2]);
  const lastDay = new Date(year, month, 0).getDate();
  return {
    start: `${year}-${String(month).padStart(2, '0')}-01`,
    end: `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
  };
}

function parseRecipientList(raw: string): string[] {
  return raw
    .split(/[,;\n]+/)
    .map((e) => e.trim())
    .filter((e) => e.includes('@'));
}

// GET /api/report-emails/clients - List clients with saved monthly email settings
router.get('/clients', async (req, res, next) => {
  try {
    const isAdmin = req.user?.role === 'Administrator';
    const userId = req.user?.user_id ? Number(req.user.user_id) : 0;

    const query = isAdmin
      ? `SELECT
           c.client_id,
           c.company_name,
           c.email AS client_email,
           COALESCE(s.is_enabled, FALSE) AS is_enabled,
           COALESCE(
             NULLIF(s.recipient_emails, ''),
             NULLIF(c.email, ''),
             (
               SELECT STRING_AGG(u.email, ', ' ORDER BY u.email)
               FROM user_client_access uca
               JOIN users u ON u.user_id = uca.user_id AND u.is_active = TRUE
               WHERE uca.client_id = c.client_id AND u.role IN ('Client', 'Reviewer')
             ),
             ''
           ) AS recipient_emails,
           COALESCE(s.include_pl, TRUE) AS include_pl,
           COALESCE(s.include_bs, TRUE) AS include_bs,
           COALESCE(s.include_pl_detail, TRUE) AS include_pl_detail,
           COALESCE(s.include_tb, TRUE) AS include_tb,
           COALESCE(s.group_by, 'month') AS group_by,
           s.last_sent_at
         FROM clients c
         LEFT JOIN client_report_email_settings s ON s.client_id = c.client_id
         WHERE c.is_active = TRUE
         ORDER BY c.company_name ASC`
      : `SELECT
           c.client_id,
           c.company_name,
           c.email AS client_email,
           COALESCE(s.is_enabled, FALSE) AS is_enabled,
           COALESCE(
             NULLIF(s.recipient_emails, ''),
             NULLIF(c.email, ''),
             (
               SELECT STRING_AGG(u.email, ', ' ORDER BY u.email)
               FROM user_client_access uca2
               JOIN users u ON u.user_id = uca2.user_id AND u.is_active = TRUE
               WHERE uca2.client_id = c.client_id AND u.role IN ('Client', 'Reviewer')
             ),
             ''
           ) AS recipient_emails,
           COALESCE(s.include_pl, TRUE) AS include_pl,
           COALESCE(s.include_bs, TRUE) AS include_bs,
           COALESCE(s.include_pl_detail, TRUE) AS include_pl_detail,
           COALESCE(s.include_tb, TRUE) AS include_tb,
           COALESCE(s.group_by, 'month') AS group_by,
           s.last_sent_at
         FROM clients c
         JOIN user_client_access uca ON uca.client_id = c.client_id AND uca.user_id = $1
         LEFT JOIN client_report_email_settings s ON s.client_id = c.client_id
         WHERE c.is_active = TRUE
         ORDER BY c.company_name ASC`;

    const { rows } = isAdmin ? await pool.query(query) : await pool.query(query, [userId]);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

// PUT /api/report-emails/settings - Save selected clients, recipients, and report preferences
router.put('/settings', async (req, res, next) => {
  const {
    clients = [],
    include_pl = true,
    include_bs = true,
    include_pl_detail = true,
    include_tb = true,
    group_by = 'month',
  } = req.body;

  if (!Array.isArray(clients)) {
    return res.status(400).json({ error: 'clients array is required' });
  }

  const cleanGroupBy = parseGroupBy(group_by);
  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');

    for (const item of clients) {
      const clientId = Number(item.client_id);
      if (!clientId) continue;
      await dbClient.query(
        `INSERT INTO client_report_email_settings (
           client_id, is_enabled, recipient_emails,
           include_pl, include_bs, include_pl_detail, include_tb, group_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (client_id)
         DO UPDATE SET
           is_enabled = EXCLUDED.is_enabled,
           recipient_emails = EXCLUDED.recipient_emails,
           include_pl = EXCLUDED.include_pl,
           include_bs = EXCLUDED.include_bs,
           include_pl_detail = EXCLUDED.include_pl_detail,
           include_tb = EXCLUDED.include_tb,
           group_by = EXCLUDED.group_by,
           updated_at = CURRENT_TIMESTAMP`,
        [
          clientId,
          Boolean(item.is_enabled),
          String(item.recipient_emails || '').trim(),
          Boolean(include_pl),
          Boolean(include_bs),
          Boolean(include_pl_detail),
          Boolean(include_tb),
          cleanGroupBy,
        ]
      );
    }

    await dbClient.query('COMMIT');
    res.json({ saved: clients.length });
  } catch (err) {
    await dbClient.query('ROLLBACK');
    next(err);
  } finally {
    dbClient.release();
  }
});

// POST /api/report-emails/send - Generate reports and email to selected clients
router.post('/send', async (req, res, next) => {
  try {
    const {
      clients = [],
      include_pl = true,
      include_bs = true,
      group_by = 'month',
      pl_from = '',
      pl_to = '',
      include_pl_detail = true,
      include_tb = true,
      other_from = '',
      other_to = '',
      subject = '',
      note = '',
    } = req.body;

    if (!include_pl && !include_bs && !include_pl_detail && !include_tb) {
      return res.status(400).json({ error: 'Select at least one report to email' });
    }

    const targets = (Array.isArray(clients) ? clients : []).filter((c) => c && c.is_enabled);
    if (targets.length === 0) {
      return res.status(400).json({ error: 'Select at least one client to email' });
    }

    const cleanGroupBy = parseGroupBy(group_by);
    const defaultOther = pl_to ? monthBoundsFromDate(String(pl_to)) : { start: '', end: '' };
    const effectiveOtherFrom = String(other_from || defaultOther.start || '').trim();
    const effectiveOtherTo = String(other_to || defaultOther.end || '').trim();

    const plRangeLabel = pl_from || pl_to ? `${pl_from || 'Start'} to ${pl_to || 'Present'}` : 'All Dates';
    const otherRangeLabel =
      effectiveOtherFrom || effectiveOtherTo
        ? `${effectiveOtherFrom || 'Start'} to ${effectiveOtherTo || 'Present'}`
        : 'All Dates';
    const groupByLabels: Record<string, string> = {
      total: 'Total Only',
      month: 'By Month',
      quarter: 'By Quarter',
      week: 'By Week',
    };

    const results: Array<{
      client_id: string;
      company_name: string;
      recipients: string[];
      status: 'sent' | 'error';
      attachments: string[];
      error?: string;
    }> = [];

    for (const target of targets) {
      const clientId = Number(target.client_id);
      const { rows: [clientRow] } = await pool.query(
        'SELECT client_id, company_name FROM clients WHERE client_id = $1',
        [clientId]
      );
      if (!clientRow) continue;

      const recipients = parseRecipientList(String(target.recipient_emails || ''));
      if (recipients.length === 0) {
        results.push({
          client_id: String(clientId),
          company_name: clientRow.company_name,
          recipients: [],
          status: 'error',
          attachments: [],
          error: 'No valid recipient email address entered',
        });
        continue;
      }

      try {
        const safeSlug = clientRow.company_name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
        const attachments: Array<{ filename: string; content: Buffer }> = [];

        const plData = include_pl
          ? await buildProfitLoss(clientId, String(pl_from || ''), String(pl_to || ''), cleanGroupBy)
          : null;
        if (plData) {
          attachments.push({
            filename: `${safeSlug}_profit_and_loss_${cleanGroupBy}.pdf`,
            content: await generateProfitLossPdf(clientRow.company_name, plRangeLabel, plData),
          });
        }

        const bsData = include_bs
          ? await buildBalanceSheet(clientId, String(pl_from || ''), String(pl_to || ''), cleanGroupBy)
          : null;
        if (bsData) {
          attachments.push({
            filename: `${safeSlug}_balance_sheet_${cleanGroupBy}.pdf`,
            content: await generateBalanceSheetPdf(clientRow.company_name, plRangeLabel, bsData),
          });
        }

        if (include_pl_detail) {
          const pldData = await buildProfitLossDetail(clientId, effectiveOtherFrom, effectiveOtherTo);
          attachments.push({
            filename: `${safeSlug}_pl_detail.pdf`,
            content: await generateProfitLossDetailPdf(clientRow.company_name, otherRangeLabel, pldData),
          });
        }

        if (include_tb) {
          const tbData = await buildTrialBalance(clientId, effectiveOtherFrom, effectiveOtherTo);
          attachments.push({
            filename: `${safeSlug}_trial_balance.pdf`,
            content: await generateTrialBalancePdf(clientRow.company_name, otherRangeLabel, tbData),
          });
        }

        const emailSubject =
          String(subject || '').trim() ||
          `Monthly Financial Reports — ${clientRow.company_name} (${pl_to || new Date().toISOString().slice(0, 10)})`;

        const html = buildMonthlyReportHtml({
          companyName: clientRow.company_name,
          customNote: String(note || '').trim() || undefined,
          plRangeLabel,
          otherRangeLabel,
          groupByLabel: groupByLabels[cleanGroupBy] || 'Total Only',
          plData,
          bsData,
          attachedFiles: attachments.map((a) => a.filename),
        });

        const text = `Monthly Financial Reports for ${clientRow.company_name}\nP&L / Balance Sheet: ${plRangeLabel} (${groupByLabels[cleanGroupBy]})\nDetail / Trial Balance: ${otherRangeLabel}\nAttached: ${attachments.map((a) => a.filename).join(', ')}`;

        await sendReportEmail({
          to: recipients,
          subject: emailSubject,
          html,
          text,
          attachments,
        });

        // Update saved settings & last_sent_at
        await pool.query(
          `INSERT INTO client_report_email_settings (
             client_id, is_enabled, recipient_emails,
             include_pl, include_bs, include_pl_detail, include_tb, group_by, last_sent_at
           )
           VALUES ($1, TRUE, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP)
           ON CONFLICT (client_id)
           DO UPDATE SET
             recipient_emails = EXCLUDED.recipient_emails,
             last_sent_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP`,
          [
            clientId,
            recipients.join(', '),
            Boolean(include_pl),
            Boolean(include_bs),
            Boolean(include_pl_detail),
            Boolean(include_tb),
            cleanGroupBy,
          ]
        );

        await logAudit(req, {
          clientId,
          tableName: 'client_report_email_settings',
          action: 'EXPORT',
          newValues: {
            recipients,
            reports: attachments.map((a) => a.filename),
            pl_range: plRangeLabel,
            other_range: otherRangeLabel,
            group_by: cleanGroupBy,
          },
        });

        results.push({
          client_id: String(clientId),
          company_name: clientRow.company_name,
          recipients,
          status: 'sent',
          attachments: attachments.map((a) => a.filename),
        });
      } catch (err) {
        results.push({
          client_id: String(clientId),
          company_name: clientRow.company_name,
          recipients,
          status: 'error',
          attachments: [],
          error: err instanceof Error ? err.message : 'Failed to send email',
        });
      }
    }

    res.json({ results });
  } catch (err) {
    next(err);
  }
});

export default router;

