import { Router } from 'express';
import { pool } from '../db.js';
import {
  buildBalanceSheet,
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

const router = Router();

router.get('/trial-balance', async (req, res, next) => {
  try {
    const clientId = Number(req.query.clientId);
    if (!clientId) return res.status(400).json({ error: 'clientId query parameter is required' });
    const from = req.query.from ? String(req.query.from).trim() : '';
    const to = req.query.to ? String(req.query.to).trim() : '';
    res.json(await buildTrialBalance(clientId, from, to));
  } catch (err) {
    next(err);
  }
});

router.get('/profit-loss', async (req, res, next) => {
  try {
    const clientId = Number(req.query.clientId);
    if (!clientId) return res.status(400).json({ error: 'clientId query parameter is required' });
    const from = req.query.from ? String(req.query.from).trim() : '';
    const to = req.query.to ? String(req.query.to).trim() : '';
    const groupBy = parseGroupBy(req.query.groupBy);
    res.json(await buildProfitLoss(clientId, from, to, groupBy));
  } catch (err) {
    next(err);
  }
});

router.get('/profit-loss-detail', async (req, res, next) => {
  try {
    const clientId = Number(req.query.clientId);
    if (!clientId) return res.status(400).json({ error: 'clientId query parameter is required' });
    const from = req.query.from ? String(req.query.from).trim() : '';
    const to = req.query.to ? String(req.query.to).trim() : '';
    res.json(await buildProfitLossDetail(clientId, from, to));
  } catch (err) {
    next(err);
  }
});

router.get('/balance-sheet', async (req, res, next) => {
  try {
    const clientId = Number(req.query.clientId);
    if (!clientId) return res.status(400).json({ error: 'clientId query parameter is required' });
    const from = req.query.from ? String(req.query.from).trim() : '';
    const to = req.query.to ? String(req.query.to).trim() : '';
    const groupBy = parseGroupBy(req.query.groupBy);
    res.json(await buildBalanceSheet(clientId, from, to, groupBy));
  } catch (err) {
    next(err);
  }
});

// GET /api/reports/pdf?clientId=1&report=profit-loss&from=&to=&groupBy=total
router.get('/pdf', async (req, res, next) => {
  try {
    const clientId = Number(req.query.clientId);
    if (!clientId) return res.status(400).json({ error: 'clientId query parameter is required' });
    const report = String(req.query.report || 'profit-loss');
    const from = req.query.from ? String(req.query.from).trim() : '';
    const to = req.query.to ? String(req.query.to).trim() : '';
    const groupBy = parseGroupBy(req.query.groupBy);
    const rangeLabel = from || to ? `${from || 'Start'} to ${to || 'Present'}` : 'All Dates';

    const { rows: [clientRow] } = await pool.query(
      'SELECT company_name FROM clients WHERE client_id = $1',
      [clientId]
    );
    const companyName = clientRow?.company_name || `Client ${clientId}`;
    const safeSlug = companyName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

    let pdfBuf: Buffer;
    let filename: string;

    if (report === 'trial-balance') {
      const data = await buildTrialBalance(clientId, from, to);
      pdfBuf = await generateTrialBalancePdf(companyName, rangeLabel, data);
      filename = `${safeSlug}_trial_balance.pdf`;
    } else if (report === 'profit-loss-detail') {
      const data = await buildProfitLossDetail(clientId, from, to);
      pdfBuf = await generateProfitLossDetailPdf(companyName, rangeLabel, data);
      filename = `${safeSlug}_pl_detail.pdf`;
    } else if (report === 'balance-sheet') {
      const data = await buildBalanceSheet(clientId, from, to, groupBy);
      pdfBuf = await generateBalanceSheetPdf(companyName, rangeLabel, data);
      filename = `${safeSlug}_balance_sheet_${groupBy}.pdf`;
    } else {
      const data = await buildProfitLoss(clientId, from, to, groupBy);
      pdfBuf = await generateProfitLossPdf(companyName, rangeLabel, data);
      filename = `${safeSlug}_profit_and_loss_${groupBy}.pdf`;
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(pdfBuf);
  } catch (err) {
    next(err);
  }
});

export default router;
