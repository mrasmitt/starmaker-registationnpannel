require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const Razorpay = require('razorpay');
const { createClient } = require('@supabase/supabase-js');

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY;
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

const app = express();
const PORT = process.env.PORT || 3000;
const EXAM_FEE_INR = Number(process.env.EXAM_FEE_INR) || 30;
const ADMIN_WHATSAPP = process.env.ADMIN_WHATSAPP || '917091108749';

const DATA_DIR = process.env.VERCEL ? path.join('/tmp', 'data') : path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'registrations.json');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(DATA_FILE)) {
  fs.writeFileSync(DATA_FILE, JSON.stringify([], null, 2), 'utf8');
}

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function readRegistrations() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

function writeRegistrations(list) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(list, null, 2), 'utf8');
}

function mapRowToReg(row) {
  return {
    regId: row.reg_id,
    studentName: row.student_name,
    studentClass: row.student_class,
    schoolName: row.school_name,
    fatherName: row.father_name,
    mobile: row.mobile,
    amount: row.amount,
    paymentStatus: row.payment_status,
    paymentId: row.payment_id,
    receiptNo: row.receipt_no,
    createdAt: row.created_at,
    paidAt: row.paid_at,
  };
}

function getRazorpayInstance() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (keyId && keySecret) {
    return new Razorpay({ key_id: keyId, key_secret: keySecret });
  }
  return null;
}

async function sendWhatsAppCloudMessage(toPhone, text) {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneNumberId) {
    return { sent: false, reason: 'WhatsApp Cloud API not configured' };
  }

  try {
    const cleanPhone = toPhone.replace(/\D/g, '');
    const formattedPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;

    const response = await fetch(
      `https://graph.facebook.com/v20.0/${phoneNumberId}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: formattedPhone,
          type: 'text',
          text: { body: text },
        }),
      }
    );

    const data = await response.json();
    if (!response.ok) {
      return { sent: false, reason: data?.error?.message || 'API error' };
    }
    return { sent: true, messageId: data?.messages?.[0]?.id };
  } catch (err) {
    return { sent: false, reason: err.message };
  }
}

function buildAdminWhatsAppText(reg) {
  return [
    `*New Scholarship Test Registration*`,
    `Reg ID: ${reg.regId}`,
    `Student: ${reg.studentName}`,
    `Class: ${reg.studentClass}`,
    `School: ${reg.schoolName}`,
    `Father: ${reg.fatherName}`,
    `Mobile: ${reg.mobile}`,
    `Status: ${reg.paymentStatus}`,
  ].join('\n');
}

function buildAdminPaidWhatsAppText(reg) {
  return [
    `*Payment Received - Star Maker Coaching Centre*`,
    `Status: PAID`,
    `Reg ID: ${reg.regId}`,
    `Receipt No: ${reg.receiptNo}`,
    `Payment ID: ${reg.paymentId}`,
    `Amount Paid: Rs. ${reg.amount}`,
    ``,
    `Student: ${reg.studentName}`,
    `Class: ${reg.studentClass}`,
    `School: ${reg.schoolName}`,
    `Father: ${reg.fatherName}`,
    `Mobile: ${reg.mobile}`,
  ].join('\n');
}

function buildStudentPaymentWhatsAppText(reg) {
  return [
    `*Payment Successful - Star Maker Coaching Centre*`,
    `Dear ${reg.studentName},`,
    `Your registration for *STAR MAKER TALENT SCHOLARSHIP AND AWARD TEST* is confirmed!`,
    ``,
    `Reg ID: ${reg.regId}`,
    `Receipt No: ${reg.receiptNo}`,
    `Payment ID: ${reg.paymentId}`,
    `Amount Paid: Rs. ${reg.amount}`,
    `Class: ${reg.studentClass}`,
    ``,
    `Exam Date: 27 DECEMBER 2026`,
    `Time: 11 A.M`,
    `Centre: STAR MAKER COACHING CENTRE, NEAR KRISHNA MAHILA COLLEGE NICHLI ROAD JAHANABAD`,
  ].join('\n');
}

app.get('/api/config', (_req, res) => {
  res.json({
    examFee: EXAM_FEE_INR,
    razorpayEnabled: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
    razorpayKeyId: process.env.RAZORPAY_KEY_ID || null,
    whatsappAutoEnabled: Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID),
  });
});

app.post('/api/register', async (req, res) => {
  const { studentName, studentClass, schoolName, fatherName, mobile } = req.body || {};

  if (!studentName || !studentClass || !schoolName || !fatherName || !mobile) {
    return res.status(400).json({ error: 'All fields are required.' });
  }

  const cleanMobile = String(mobile).replace(/\D/g, '');
  if (!/^\d{10}$/.test(cleanMobile)) {
    return res.status(400).json({ error: 'Please enter a valid 10-digit mobile number.' });
  }

  const regId = `SM-2026-${String(Date.now()).slice(-6)}`;

  const registration = {
    regId,
    studentName: String(studentName).trim(),
    studentClass: String(studentClass).trim(),
    schoolName: String(schoolName).trim(),
    fatherName: String(fatherName).trim(),
    mobile: cleanMobile,
    amount: EXAM_FEE_INR,
    paymentStatus: 'PENDING',
    paymentId: null,
    receiptNo: null,
    createdAt: new Date().toISOString(),
    paidAt: null,
  };

  if (supabase) {
    const { data, error } = await supabase
      .from('registrations')
      .insert([
        {
          reg_id: registration.regId,
          student_name: registration.studentName,
          student_class: registration.studentClass,
          school_name: registration.schoolName,
          father_name: registration.fatherName,
          mobile: registration.mobile,
          amount: registration.amount,
          payment_status: registration.paymentStatus,
        },
      ])
      .select()
      .single();

    if (error) {
      return res.status(500).json({ error: 'Database error: ' + error.message });
    }
    Object.assign(registration, mapRowToReg(data));
  } else {
    const list = readRegistrations();
    list.push(registration);
    writeRegistrations(list);
  }

  const adminMsg = buildAdminWhatsAppText(registration);
  const adminWaResult = await sendWhatsAppCloudMessage(ADMIN_WHATSAPP, adminMsg);
  const adminWaLink = `https://wa.me/${ADMIN_WHATSAPP}?text=${encodeURIComponent(adminMsg)}`;

  res.status(201).json({
    registration,
    adminNotification: {
      autoSent: adminWaResult.sent,
      waLink: adminWaLink,
    },
  });
});

app.post('/api/create-order', async (req, res) => {
  const { regId } = req.body || {};
  if (!regId) {
    return res.status(400).json({ error: 'Registration ID is required.' });
  }

  let reg = null;
  if (supabase) {
    const { data, error } = await supabase
      .from('registrations')
      .select('*')
      .eq('reg_id', regId)
      .single();
    if (!error && data) reg = mapRowToReg(data);
  } else {
    const list = readRegistrations();
    reg = list.find((r) => r.regId === regId);
  }

  if (!reg) {
    return res.status(404).json({ error: 'Registration not found.' });
  }

  const razorpay = getRazorpayInstance();
  if (!razorpay) {
    return res.status(500).json({
      error: 'Razorpay is not configured. Please add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in environment variables.',
    });
  }

  try {
    const order = await razorpay.orders.create({
      amount: EXAM_FEE_INR * 100,
      currency: 'INR',
      receipt: reg.regId,
      notes: {
        studentName: reg.studentName,
        studentClass: reg.studentClass,
        mobile: reg.mobile,
      },
    });
    res.json({
      demo: false,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId: process.env.RAZORPAY_KEY_ID,
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to create Razorpay order: ' + err.message });
  }
});

app.post('/api/verify-payment', async (req, res) => {
  const { regId, razorpay_order_id, razorpay_payment_id, razorpay_signature, demo } = req.body || {};

  let reg = null;
  let list = [];
  let idx = -1;

  if (supabase) {
    const { data, error } = await supabase
      .from('registrations')
      .select('*')
      .eq('reg_id', regId)
      .single();
    if (!error && data) reg = mapRowToReg(data);
  } else {
    list = readRegistrations();
    idx = list.findIndex((r) => r.regId === regId);
    if (idx !== -1) reg = list[idx];
  }

  if (!reg) {
    return res.status(404).json({ error: 'Registration not found.' });
  }

  let verified = false;
  let paymentId = razorpay_payment_id;

  if (demo) {
    verified = true;
    paymentId = `DEMO_PAY_${Date.now()}`;
  } else {
    const secret = process.env.RAZORPAY_KEY_SECRET;
    if (!secret) {
      return res.status(400).json({ error: 'Razorpay secret not configured.' });
    }
    const generatedSignature = crypto
      .createHmac('sha256', secret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');

    verified = generatedSignature === razorpay_signature;
  }

  if (!verified) {
    return res.status(400).json({ error: 'Payment verification failed.' });
  }

  reg.paymentStatus = 'PAID';
  reg.paymentId = paymentId;
  reg.receiptNo = `REC-${reg.regId}`;
  reg.paidAt = new Date().toISOString();

  if (supabase) {
    const { error } = await supabase
      .from('registrations')
      .update({
        payment_status: reg.paymentStatus,
        payment_id: reg.paymentId,
        receipt_no: reg.receiptNo,
        paid_at: reg.paidAt,
      })
      .eq('reg_id', reg.regId);
    if (error) {
      return res.status(500).json({ error: 'Failed to update payment in database: ' + error.message });
    }
  } else {
    list[idx] = reg;
    writeRegistrations(list);
  }

  const studentMsg = buildStudentPaymentWhatsAppText(reg);
  const studentWaResult = await sendWhatsAppCloudMessage(reg.mobile, studentMsg);
  const studentWaLink = `https://wa.me/91${reg.mobile}?text=${encodeURIComponent(studentMsg)}`;

  const adminPaidMsg = buildAdminPaidWhatsAppText(reg);
  const adminPaidWaResult = await sendWhatsAppCloudMessage(ADMIN_WHATSAPP, adminPaidMsg);
  const adminPaidWaLink = `https://wa.me/${ADMIN_WHATSAPP}?text=${encodeURIComponent(adminPaidMsg)}`;

  res.json({
    success: true,
    registration: reg,
    studentNotification: {
      autoSent: studentWaResult.sent,
      waLink: studentWaLink,
    },
    adminNotification: {
      autoSent: adminPaidWaResult.sent,
      waLink: adminPaidWaLink,
    },
  });
});

app.get('/api/registrations', async (_req, res) => {
  if (supabase) {
    const { data, error } = await supabase
      .from('registrations')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) {
      return res.status(500).json({ error: error.message });
    }
    return res.json(data.map(mapRowToReg));
  }
  res.json(readRegistrations());
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Star Maker Registration Server running at http://localhost:${PORT}`);
  });
}

module.exports = app;
