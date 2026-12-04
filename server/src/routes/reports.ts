import { Router } from 'express';
import {
  buildBalanceSheet,
  buildProfitLoss,
  buildProfitLossDetail,
  buildTrialBalance,
  parseGroupBy,
} from '../services/reportBuilder.js';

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

export default router;
