import { Router } from 'express';
import multer from 'multer';
import { pool } from '../db.js';
import { logAudit } from '../services/audit.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

const CRM_UPLOAD_URL = process.env.CRM_UPLOAD_URL || 'https://vrtservices12.com/api/portal/upload';

// POST /api/documents/upload - Proxy document upload to VRT CRM Portal using client's cust_id
router.post('/upload', upload.single('file'), async (req, res, next) => {
  try {
    const clientId = Number(req.body.clientId);
    if (!clientId) {
      return res.status(400).json({ error: 'clientId is required' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'File is required' });
    }

    // Verify access: Administrators have full access; other users must be assigned to this client
    if (req.user?.role !== 'Administrator') {
      const accessRes = await pool.query(
        'SELECT 1 FROM user_client_access WHERE user_id = $1 AND client_id = $2 LIMIT 1',
        [Number(req.user?.user_id), clientId]
      );
      if (accessRes.rows.length === 0) {
        return res.status(403).json({ error: 'You do not have access to upload documents for this client' });
      }
    }

    const { rows: [clientRow] } = await pool.query(
      'SELECT client_id, company_name, cust_id, email FROM clients WHERE client_id = $1',
      [clientId]
    );
    if (!clientRow) {
      return res.status(404).json({ error: 'Client not found' });
    }
    if (!clientRow.cust_id) {
      return res.status(400).json({
        error: `Customer ID (cust_id) is not configured for ${clientRow.company_name}. Ask an Administrator to set it first.`,
      });
    }

    // Prefer the client's CRM-registered email so Administrators can upload on behalf of any client
    const uploaderEmail = clientRow.email || req.user?.email || '';

    const crmFormData = new FormData();
    const blob = new Blob([new Uint8Array(req.file.buffer)], {
      type: req.file.mimetype || 'application/octet-stream',
    });
    crmFormData.append('file', blob, req.file.originalname);
    crmFormData.append('customer_id', clientRow.cust_id);
    crmFormData.append('subfolder', 'Inbox');
    if (uploaderEmail) {
      crmFormData.append('email', uploaderEmail);
    }

    const crmRes = await fetch(CRM_UPLOAD_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'VRT-Services-Bookkeeping/1.0',
      },
      body: crmFormData,
      signal: AbortSignal.timeout(120_000),
    });

    if (!crmRes.ok) {
      const errText = await crmRes.text().catch(() => '');
      console.error('CRM upload rejected:', crmRes.status, errText.slice(0, 500));
      const cleanErr = errText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240);
      return res.status(422).json({
        error: `CRM Upload Rejected (${crmRes.status}): ${cleanErr || 'Upload failed'}`,
      });
    }

    await logAudit(req, {
      clientId,
      tableName: 'documents',
      action: 'IMPORT',
      newValues: {
        file_name: req.file.originalname,
        file_size: req.file.size,
        customer_id: clientRow.cust_id,
        subfolder: 'Inbox',
      },
    });

    res.json({
      ok: true,
      file_name: req.file.originalname,
      customer_id: clientRow.cust_id,
    });
  } catch (err) {
    next(err);
  }
});

export default router;

